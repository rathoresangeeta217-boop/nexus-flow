import JSZip from 'jszip';
import { compressDataUrl } from './fileStorage';

function normalizeZipPath(baseDir: string, target: string): string {
  if (!target) return '';
  const cleanedTarget = target.replace(/^\/+/, '');
  if (target.startsWith('/')) {
    return cleanedTarget;
  }
  const baseParts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  const targetParts = cleanedTarget.split('/').filter(Boolean);
  const resolved: string[] = [...baseParts];
  for (const part of targetParts) {
    if (part === '..') {
      resolved.pop();
    } else if (part !== '.') {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function getDirName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(0, idx) : '';
}

function getFileName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function getRelsPath(xmlPath: string): string {
  const dir = getDirName(xmlPath);
  const file = getFileName(xmlPath);
  return dir ? `${dir}/_rels/${file}.rels` : `_rels/${file}.rels`;
}

function detectImageMime(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function parseXml(xmlText: string): Document | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      return null;
    }
    return doc;
  } catch {
    return null;
  }
}

/**
 * Case-insensitive lookup for files inside an .xlsx ZIP archive
 * (Excel 365, Google Sheets, WPS, and Python openpyxl vary in casing, e.g. rdRichValue.xml vs rdrichvalue.xml).
 */
function buildCaseInsensitiveFileMap(zip: JSZip): Map<string, JSZip.JSZipObject> {
  const map = new Map<string, JSZip.JSZipObject>();
  zip.forEach((relativePath, file) => {
    if (!file.dir) {
      map.set(relativePath.replace(/^\/+/, '').toLowerCase(), file);
    }
  });
  return map;
}

function findZipFile(
  zip: JSZip,
  lowerMap: Map<string, JSZip.JSZipObject>,
  path: string
): JSZip.JSZipObject | null {
  const clean = path.replace(/^\/+/, '');
  return zip.file(clean) || lowerMap.get(clean.toLowerCase()) || null;
}

async function readRelsMap(
  zip: JSZip,
  lowerMap: Map<string, JSZip.JSZipObject>,
  relsPath: string
): Promise<Map<string, { target: string; type: string }>> {
  const map = new Map<string, { target: string; type: string }>();
  const file = findZipFile(zip, lowerMap, relsPath);
  if (!file) return map;
  try {
    const text = await file.async('text');
    const doc = parseXml(text);
    if (!doc) return map;
    const rels = doc.getElementsByTagNameNS('*', 'Relationship');
    for (let i = 0; i < rels.length; i++) {
      const el = rels[i];
      const id = el.getAttribute('Id') || '';
      const target = el.getAttribute('Target') || '';
      const type = el.getAttribute('Type') || '';
      if (id && target) {
        map.set(id, { target, type });
      }
    }
  } catch (err) {
    console.warn('Could not read rels:', relsPath, err);
  }
  return map;
}

function getAttrLocal(el: Element, localName: string): string {
  const direct = el.getAttribute(localName);
  if (direct) return direct;
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    if (attr.localName === localName || attr.name.endsWith(`:${localName}`)) {
      return attr.value;
    }
  }
  return '';
}

function getFirstChildNumber(parent: Element | null, tagLocalName: string): number | null {
  if (!parent) return null;
  const list = parent.getElementsByTagNameNS('*', tagLocalName);
  if (list.length === 0) return null;
  const raw = (list[0].textContent || '').trim();
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractRowFromCellRef(ref: string): number | null {
  const m = String(ref || '').match(/\d+/);
  if (!m) return null;
  const row = parseInt(m[0], 10);
  return Number.isFinite(row) ? row : null;
}

function extractColFromCellRef(ref: string): number {
  const m = String(ref || '').match(/^[A-Za-z]+/);
  if (!m) return 0;
  let col = 0;
  const letters = m[0].toUpperCase();
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

/**
 * Normalizes a single image cell value (direct https:// URL, Google Drive share URL,
 * =IMAGE("...") formula, or data:image/... base64 string) into an array of usable URLs.
 */
export function extractImageUrlsFromCellValue(rawVal: string, formulaStr?: string): string[] {
  const candidates: string[] = [];

  if (formulaStr) {
    const formulaMatches = formulaStr.matchAll(/["'](https?:\/\/[^"']+)["']/gi);
    for (const m of formulaMatches) {
      if (m[1]) candidates.push(m[1].trim());
    }
  }

  if (rawVal && rawVal.trim()) {
    const trimmed = rawVal.trim();
    if (trimmed.startsWith('data:image/')) {
      candidates.push(trimmed);
    } else {
      // Check for =IMAGE("...") passed as text
      const imgFormulaMatch = trimmed.match(/IMAGE\s*\(\s*["'](https?:\/\/[^"']+)["']/i);
      if (imgFormulaMatch?.[1]) {
        candidates.push(imgFormulaMatch[1].trim());
      } else {
        const parts = trimmed.split(/[|;\n\r,]+/).map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
          if (/^https?:\/\//i.test(p)) {
            candidates.push(p);
          }
        }
      }
    }
  }

  const normalized: string[] = [];
  for (const url of candidates) {
    if (url.startsWith('data:image/')) {
      normalized.push(url);
      continue;
    }

    // Convert Google Drive sharing links to direct viewable thumbnail URL
    const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
    if (driveFileMatch?.[1]) {
      normalized.push(`https://drive.google.com/thumbnail?id=${driveFileMatch[1]}&sz=w1000`);
      continue;
    }
    const driveOpenMatch = url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([a-zA-Z0-9_-]+)/i);
    if (driveOpenMatch?.[1]) {
      normalized.push(`https://drive.google.com/thumbnail?id=${driveOpenMatch[1]}&sz=w1000`);
      continue;
    }

    normalized.push(url);
  }

  return Array.from(new Set(normalized));
}

/**
 * Extracts embedded images from ALL worksheets in an .xlsx workbook (supporting
 * floating drawings, Excel 365 / Google Sheets "Place in Cell" richData images,
 * and WPS/Excel DISPIMG cell images).
 *
 * Returns a Map keyed by 0-based sheet index -> Map of 1-based Excel row number -> array of data URLs.
 */
export async function extractAllSheetsExcelImages(
  buffer: ArrayBuffer
): Promise<Map<number, Map<number, string[]>>> {
  const resultBySheet = new Map<number, Map<number, string[]>>();

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    // Not a ZIP/.xlsx archive (e.g. .csv or legacy binary .xls)
    return resultBySheet;
  }

  const lowerMap = buildCaseInsensitiveFileMap(zip);

  // Shared media cache across all worksheets
  const mediaDataUrlCache = new Map<string, string>();
  const loadMediaDataUrl = async (mediaPath: string): Promise<string | null> => {
    const cleanKey = mediaPath.replace(/^\/+/, '').toLowerCase();
    if (mediaDataUrlCache.has(cleanKey)) {
      return mediaDataUrlCache.get(cleanKey)!;
    }
    const mediaFile = findZipFile(zip, lowerMap, mediaPath);
    if (!mediaFile) return null;
    try {
      const base64 = await mediaFile.async('base64');
      const mime = detectImageMime(mediaFile.name);
      const rawDataUrl = `data:${mime};base64,${base64}`;
      const finalDataUrl = mime === 'image/svg+xml'
        ? rawDataUrl
        : await compressDataUrl(rawDataUrl, 1400, 0.92);
      mediaDataUrlCache.set(cleanKey, finalDataUrl);
      return finalDataUrl;
    } catch (err) {
      console.warn('Could not decode embedded Excel image:', mediaPath, err);
      return null;
    }
  };

  // Resolve ALL worksheet XML paths in workbook order
  const sheetPaths: string[] = [];
  try {
    const wbFile = findZipFile(zip, lowerMap, 'xl/workbook.xml');
    if (wbFile) {
      const wbDoc = parseXml(await wbFile.async('text'));
      const wbRels = await readRelsMap(zip, lowerMap, 'xl/_rels/workbook.xml.rels');
      const sheets = wbDoc?.getElementsByTagNameNS('*', 'sheet');
      if (sheets && sheets.length > 0) {
        for (let s = 0; s < sheets.length; s++) {
          const rId = getAttrLocal(sheets[s], 'id');
          const target = wbRels.get(rId)?.target;
          if (target) {
            sheetPaths.push(normalizeZipPath('xl', target));
          } else {
            sheetPaths.push(`xl/worksheets/sheet${s + 1}.xml`);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Could not resolve worksheet paths, falling back to sheet1.xml:', err);
  }

  if (sheetPaths.length === 0) {
    sheetPaths.push('xl/worksheets/sheet1.xml');
  }

  // Pre-parse workbook-level richData (Place-in-Cell) lookup tables once
  const vmToMediaPath = new Map<number, string>();
  try {
    const metadataFile = findZipFile(zip, lowerMap, 'xl/metadata.xml');
    const richValueFile = findZipFile(zip, lowerMap, 'xl/richData/rdrichvalue.xml');
    const richValueRelFile = findZipFile(zip, lowerMap, 'xl/richData/richValueRel.xml');

    if (metadataFile && richValueFile && richValueRelFile) {
      const metadataDoc = parseXml(await metadataFile.async('text'));
      const richValueDoc = parseXml(await richValueFile.async('text'));
      const richValueRelDoc = parseXml(await richValueRelFile.async('text'));
      const richValueRels = await readRelsMap(zip, lowerMap, 'xl/richData/_rels/richValueRel.xml.rels');

      const structureImageFieldIdx = new Map<number, number>();
      const structFile = findZipFile(zip, lowerMap, 'xl/richData/rdrichvaluestructure.xml');
      if (structFile) {
        const structDoc = parseXml(await structFile.async('text'));
        const structs = structDoc?.getElementsByTagNameNS('*', 's');
        if (structs) {
          for (let sIdx = 0; sIdx < structs.length; sIdx++) {
            const keys = structs[sIdx].getElementsByTagNameNS('*', 'k');
            for (let kIdx = 0; kIdx < keys.length; kIdx++) {
              const n = keys[kIdx].getAttribute('n') || '';
              if (n.includes('LocalImageIdentifier')) {
                structureImageFieldIdx.set(sIdx, kIdx);
              }
            }
          }
        }
      }

      const relIndexToMedia: string[] = [];
      const relEls = richValueRelDoc?.getElementsByTagNameNS('*', 'rel') || [];
      for (let i = 0; i < relEls.length; i++) {
        const rId = getAttrLocal(relEls[i], 'id');
        const target = richValueRels.get(rId)?.target;
        relIndexToMedia.push(target ? normalizeZipPath('xl/richData', target) : '');
      }

      const rvIndexToMedia: string[] = [];
      const rvEls = richValueDoc?.getElementsByTagNameNS('*', 'rv') || [];
      for (let i = 0; i < rvEls.length; i++) {
        const sAttr = parseInt(rvEls[i].getAttribute('s') || '0', 10) || 0;
        const vEls = rvEls[i].getElementsByTagNameNS('*', 'v');
        const preferredIdx = structureImageFieldIdx.get(sAttr) ?? 0;
        const vText = vEls[preferredIdx]?.textContent?.trim() ?? vEls[0]?.textContent?.trim() ?? '';
        const relIdx = parseInt(vText, 10);
        rvIndexToMedia.push(Number.isFinite(relIdx) && relIndexToMedia[relIdx] ? relIndexToMedia[relIdx] : '');
      }

      const valMetaEl = metadataDoc?.getElementsByTagNameNS('*', 'valueMetadata')[0];
      if (valMetaEl) {
        const bks = valMetaEl.getElementsByTagNameNS('*', 'bk');
        for (let i = 0; i < bks.length; i++) {
          const rc = bks[i].getElementsByTagNameNS('*', 'rc')[0];
          if (rc) {
            const vVal = parseInt(rc.getAttribute('v') || '', 10);
            if (Number.isFinite(vVal) && rvIndexToMedia[vVal]) {
              vmToMediaPath.set(i + 1, rvIndexToMedia[vVal]);
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('Place-in-cell Excel richData notice:', err);
  }

  // Pre-parse workbook-level WPS / Excel DISPIMG lookup table once
  const dispIdToMedia = new Map<string, string>();
  try {
    const cellImagesFile = findZipFile(zip, lowerMap, 'xl/cellimages.xml');
    if (cellImagesFile) {
      const cellImagesDoc = parseXml(await cellImagesFile.async('text'));
      const cellImagesRels = await readRelsMap(zip, lowerMap, 'xl/_rels/cellimages.xml.rels');
      const cellImgNodes = cellImagesDoc?.getElementsByTagNameNS('*', 'cellImage') || [];
      for (let i = 0; i < cellImgNodes.length; i++) {
        const node = cellImgNodes[i];
        const cNvPr = node.getElementsByTagNameNS('*', 'cNvPr')[0];
        const blip = node.getElementsByTagNameNS('*', 'blip')[0];
        const imgName = cNvPr?.getAttribute('name') || '';
        const embedId = blip ? getAttrLocal(blip, 'embed') : '';
        const target = embedId ? cellImagesRels.get(embedId)?.target : '';
        if (imgName && target) {
          dispIdToMedia.set(imgName, normalizeZipPath('xl', target));
        }
      }
    }
  } catch (err) {
    console.warn('DISPIMG Excel cell image notice:', err);
  }

  // Extract images for each worksheet
  for (let sheetIdx = 0; sheetIdx < sheetPaths.length; sheetIdx++) {
    const sheetPath = sheetPaths[sheetIdx];
    const imagesByRow = new Map<number, string[]>();
    const rowEntries: { row: number; col: number; mediaPath: string }[] = [];

    // 1. Floating / Over-Cell Images (xl/drawings/drawing*.xml)
    try {
      const sheetRels = await readRelsMap(zip, lowerMap, getRelsPath(sheetPath));
      const sheetDir = getDirName(sheetPath);

      for (const rel of sheetRels.values()) {
        if (!rel.type.toLowerCase().includes('drawing') && !rel.target.toLowerCase().includes('drawing')) {
          continue;
        }
        const drawingPath = normalizeZipPath(sheetDir, rel.target);
        const drawingFile = findZipFile(zip, lowerMap, drawingPath);
        if (!drawingFile) continue;

        const drawingDoc = parseXml(await drawingFile.async('text'));
        if (!drawingDoc) continue;

        const drawingRels = await readRelsMap(zip, lowerMap, getRelsPath(drawingPath));
        const drawingDir = getDirName(drawingPath);

        const anchorTags = ['twoCellAnchor', 'oneCellAnchor'];
        for (const tag of anchorTags) {
          const anchors = drawingDoc.getElementsByTagNameNS('*', tag);
          for (let i = 0; i < anchors.length; i++) {
            const anchor = anchors[i];
            const fromEl = anchor.getElementsByTagNameNS('*', 'from')[0] || null;
            const toEl = anchor.getElementsByTagNameNS('*', 'to')[0] || null;

            const fromRow = getFirstChildNumber(fromEl, 'row');
            const fromCol = getFirstChildNumber(fromEl, 'col') ?? 0;
            const fromRowOff = getFirstChildNumber(fromEl, 'rowOff') ?? 0;
            const toRow = getFirstChildNumber(toEl, 'row');
            const toRowOff = getFirstChildNumber(toEl, 'rowOff') ?? 0;

            if (fromRow === null) continue;

            // Determine visual 0-based row when image slightly crosses row boundary
            let visualZeroBasedRow = fromRow;
            if (toRow !== null && toRow === fromRow + 1) {
              if (fromRowOff > 180000 && toRowOff > fromRowOff * 1.5) {
                visualZeroBasedRow = toRow;
              }
            } else if (toRow !== null && toRow > fromRow + 1) {
              visualZeroBasedRow = fromRow === 0 ? 1 : fromRow;
            }

            const blips = anchor.getElementsByTagNameNS('*', 'blip');
            for (let b = 0; b < blips.length; b++) {
              const embedId = getAttrLocal(blips[b], 'embed') || getAttrLocal(blips[b], 'link');
              if (!embedId) continue;
              const mediaTarget = drawingRels.get(embedId)?.target;
              if (!mediaTarget) continue;
              const mediaPath = normalizeZipPath(drawingDir, mediaTarget);
              rowEntries.push({
                row: visualZeroBasedRow + 1,
                col: fromCol,
                mediaPath
              });
            }
          }
        }
      }
    } catch (err) {
      console.warn(`Floating drawing extraction notice (sheet ${sheetIdx + 1}):`, err);
    }

    // 2 & 3. Worksheet cell scan for Place-in-Cell (richData) and DISPIMG
    const sheetFile = findZipFile(zip, lowerMap, sheetPath);
    const sheetDoc = sheetFile ? parseXml(await sheetFile.async('text')) : null;
    if (sheetDoc && (vmToMediaPath.size > 0 || dispIdToMedia.size > 0)) {
      const cells = sheetDoc.getElementsByTagNameNS('*', 'c');
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const cellRef = cell.getAttribute('r') || '';
        const rowNum = extractRowFromCellRef(cellRef);
        if (rowNum === null) continue;
        const colNum = extractColFromCellRef(cellRef);

        if (vmToMediaPath.size > 0) {
          const vmAttr = cell.getAttribute('vm');
          if (vmAttr) {
            const mediaPath = vmToMediaPath.get(parseInt(vmAttr, 10));
            if (mediaPath) {
              rowEntries.push({ row: rowNum, col: colNum, mediaPath });
            }
          }
        }

        if (dispIdToMedia.size > 0) {
          const fEl = cell.getElementsByTagNameNS('*', 'f')[0];
          const formula = fEl?.textContent || '';
          const match = formula.match(/DISPIMG\s*\(\s*["']([^"']+)["']/i);
          if (match?.[1]) {
            const mediaPath = dispIdToMedia.get(match[1]);
            if (mediaPath) {
              rowEntries.push({ row: rowNum, col: colNum, mediaPath });
            }
          }
        }
      }
    }

    rowEntries.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));

    for (const entry of rowEntries) {
      const dataUrl = await loadMediaDataUrl(entry.mediaPath);
      if (!dataUrl) continue;
      const list = imagesByRow.get(entry.row) || [];
      if (!list.includes(dataUrl)) {
        list.push(dataUrl);
        imagesByRow.set(entry.row, list);
      }
    }

    resultBySheet.set(sheetIdx, imagesByRow);
  }

  return resultBySheet;
}

/**
 * Extracts embedded images for a single worksheet (defaults to first worksheet).
 */
export async function extractExcelImagesByRow(
  buffer: ArrayBuffer,
  sheetIndex = 0
): Promise<Map<number, string[]>> {
  const all = await extractAllSheetsExcelImages(buffer);
  return all.get(sheetIndex) || new Map<number, string[]>();
}
