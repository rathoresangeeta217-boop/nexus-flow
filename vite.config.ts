import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Rewrites named imports from `lucide-react` directly to their individual icon modules
 * during production builds so Rollup does not parse all 1,644 icon files in the barrel entry.
 */
function lucideDirectImportsPlugin(): Plugin {
  let exportMap: Map<string, string> | null = null;

  const getExportMap = () => {
    if (exportMap) return exportMap;
    exportMap = new Map<string, string>();
    const entryPath = path.resolve(
      __dirname,
      'node_modules/lucide-react/dist/esm/lucide-react.js'
    );
    if (!fs.existsSync(entryPath)) return exportMap;

    const content = fs.readFileSync(entryPath, 'utf8');
    const exportBlockRe = /export\s*\{([^}]+)\}\s*from\s*['"](\.\/[^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = exportBlockRe.exec(content)) !== null) {
      const specifiers = match[1].split(',');
      const relPath = match[2].slice(2); // strip leading "./"
      const target = `lucide-react/dist/esm/${relPath}`;
      for (const rawSpec of specifiers) {
        const m = rawSpec.trim().match(/^default\s+as\s+([A-Za-z0-9_$]+)$/);
        if (m) {
          exportMap.set(m[1], target);
        }
      }
    }
    return exportMap;
  };

  return {
    name: 'lucide-direct-imports',
    apply: 'build',
    transform(code, id) {
      if (id.includes('node_modules') || !code.includes('lucide-react')) {
        return null;
      }
      if (!/\.(?:[cm]?[jt]sx?)$/.test(id.split('?')[0])) {
        return null;
      }

      const map = getExportMap();
      if (map.size === 0) return null;

      let changed = false;
      const importRe = /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]\s*;?/g;
      const rewritten = code.replace(importRe, (fullMatch, specBlock: string) => {
        const directLines: string[] = [];
        const remaining: string[] = [];

        for (const rawSpec of specBlock.split(',')) {
          const spec = rawSpec.trim();
          if (!spec) continue;
          if (spec.startsWith('type ')) {
            remaining.push(spec);
            continue;
          }
          const m = spec.match(/^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/);
          if (!m) {
            remaining.push(spec);
            continue;
          }
          const importedName = m[1];
          const localName = m[2] || importedName;
          const target = map.get(importedName);
          if (target) {
            directLines.push(`import ${localName} from '${target}';`);
          } else {
            remaining.push(spec);
          }
        }

        if (directLines.length === 0) return fullMatch;
        changed = true;
        if (remaining.length > 0) {
          directLines.push(`import { ${remaining.join(', ')} } from 'lucide-react';`);
        }
        return directLines.join('\n');
      });

      return changed ? { code: rewritten, map: null } : null;
    },
  };
}

/**
 * Copies required public assets into `dist/` while excluding unreferenced chat screenshot uploads
 * in `public/assets/aistudio/` so deployment artifacts remain compact and fast to upload.
 */
function selectivePublicCopyPlugin(): Plugin {
  const REFERENCED_AISTUDIO_ASSETS = new Set([
    'Modern_Oak_and_Charcoal_Storage_Cabinet_a1e2a369.png',
    'Modern_Charcoal_Credenza_with_Open_Shelving_7f6f29ff.png',
    'Modern_Gray_and_Wood_Office_Credenza_0742926b.png',
  ]);

  const copyRecursive = (srcDir: string, destDir: string, relBase = '') => {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);

      if (entry.isDirectory()) {
        copyRecursive(srcPath, destPath, relPath);
      } else {
        if (
          relPath.startsWith('assets/aistudio/') &&
          !REFERENCED_AISTUDIO_ASSETS.has(entry.name)
        ) {
          continue;
        }
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  return {
    name: 'selective-public-copy',
    apply: 'build',
    closeBundle() {
      const publicDir = path.resolve(__dirname, 'public');
      const distDir = path.resolve(__dirname, 'dist');
      copyRecursive(publicDir, distDir);
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      lucideDirectImportsPlugin(),
      selectivePublicCopyPlugin(),
    ],
    build: {
      copyPublicDir: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/three')) {
              return 'vendor-three';
            }
            if (id.includes('node_modules/xlsx') || id.includes('node_modules/jszip')) {
              return 'vendor-spreadsheet';
            }
            if (
              id.includes('node_modules/jspdf') ||
              id.includes('node_modules/html2canvas') ||
              id.includes('node_modules/dompurify')
            ) {
              return 'vendor-pdf-export';
            }
            if (id.includes('node_modules/react-pdf') || id.includes('node_modules/pdfjs-dist')) {
              return 'vendor-pdf-viewer';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
