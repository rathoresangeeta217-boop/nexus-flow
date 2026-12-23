import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  FileText,
  Upload,
  Download,
  Eye,
  Trash2,
  Edit3,
  X,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ImagePlus,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Link2,
  ExternalLink,
  Plus,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
} from 'lucide-react';
import {
  CatalogueItem,
  CATALOGUE_CATEGORIES,
  MAX_CATALOGUE_PDF_BYTES,
  subscribeToCatalogues,
  uploadCataloguePdf,
  createDriveCatalogue,
  updateCatalogueItem,
  reorderCatalogues,
  deleteCatalogueItem,
  loadCataloguePdfBytes,
  downloadCataloguePdf,
  extractPdfMetaAndCover,
  formatFileSize,
  deriveTitleFromFilename,
  normalizeCatalogueUrl,
  extractGoogleDriveFileId,
  getCatalogueDriveViewUrl,
  getCatalogueDriveDownloadUrl,
} from '../lib/catalogues';
import { compressImageFile } from '../lib/fileStorage';

if (typeof window !== 'undefined' && pdfjsLib) {
  try {
    const version = pdfjsLib.version || '4.10.38';
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${version}/pdf.worker.min.mjs`;
  } catch {
    // Ignore worker setup warning
  }
}

function WhatsAppIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.86 11.86 0 0 0 5.73 1.46h.01c6.56 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.45-8.42ZM12.07 21.8h-.01a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.76.99 1-3.66-.24-.38a9.86 9.86 0 0 1-1.51-5.26c0-5.46 4.44-9.9 9.91-9.9 2.65 0 5.14 1.03 7.01 2.91a9.85 9.85 0 0 1 2.9 7c0 5.46-4.44 9.89-9.9 9.89Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.15.2 2.1 3.21 5.09 4.5.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35Z" />
    </svg>
  );
}

function buildCatalogueShareText(cat: CatalogueItem): string {
  const driveViewUrl = cat.driveUrl ? getCatalogueDriveViewUrl(cat.driveUrl) : '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const shareCardUrl =
    origin && cat.docId
      ? `${origin}/api/catalogue-share?id=${encodeURIComponent(cat.docId)}`
      : driveViewUrl || (origin ? `${origin}/catalogues` : '');
  const categoryLine =
    cat.category && cat.category !== 'General'
      ? `${cat.category} · SRK Modular Furniture Co.`
      : 'SRK Modular Furniture Co.';

  const lines: string[] = [
    `*${cat.title}*`,
    categoryLine,
    '',
    `View & Download Catalogue:`,
    shareCardUrl,
  ];
  return lines.join('\n');
}

function buildCatalogueWhatsAppUrl(cat: CatalogueItem): string {
  return `https://wa.me/?text=${encodeURIComponent(buildCatalogueShareText(cat))}`;
}

function dataUrlToImageFile(dataUrl: string, baseTitle: string): File | null {
  try {
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return null;
    const mime = match[1];
    const b64 = match[2];
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
    const safeName = (baseTitle || 'SRK-Catalogue')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    return new File([bytes], `${safeName || 'SRK-Catalogue'}.${ext}`, { type: mime });
  } catch {
    return null;
  }
}

async function shareCatalogueOnWhatsApp(cat: CatalogueItem): Promise<void> {
  const shareText = buildCatalogueShareText(cat);

  // On mobile/tablet browsers supporting Web Share with files, attach the actual cover image
  // so WhatsApp receives the cover photo directly with the catalogue name & link as caption.
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    cat.coverImageData
  ) {
    const coverFile = dataUrlToImageFile(cat.coverImageData, cat.title);
    if (coverFile) {
      const shareData: ShareData = {
        files: [coverFile],
        title: cat.title,
        text: shareText,
      };
      if (navigator.canShare(shareData)) {
        try {
          await navigator.share(shareData);
          return;
        } catch (err: any) {
          if (err?.name === 'AbortError') return;
        }
      }
    }
  }

  // Fallback (PC / desktop / browsers without file share): open WhatsApp with the rich OG share link
  // so WhatsApp displays the cover image + catalogue name preview card.
  window.open(buildCatalogueWhatsAppUrl(cat), '_blank', 'noopener,noreferrer');
}

interface CataloguesSectionProps {
  searchQuery: string;
  canManage: boolean;
  uploadedByName?: string;
}

export function CataloguesSection({
  searchQuery,
  canManage,
  uploadedByName = '',
}: CataloguesSectionProps) {
  const [catalogues, setCatalogues] = useState<CatalogueItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('All');

  // Upload / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCatalogue, setEditingCatalogue] = useState<CatalogueItem | null>(null);
  const [sourceMode, setSourceMode] = useState<'drive' | 'pdf'>('drive');
  const [driveUrl, setDriveUrl] = useState('');
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('General');
  const [description, setDescription] = useState('');
  const [orderInput, setOrderInput] = useState<string>('');
  const [coverPreview, setCoverPreview] = useState<string | undefined>(undefined);
  const [detectedPageCount, setDetectedPageCount] = useState<number>(0);
  const [isExtractingMeta, setIsExtractingMeta] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  // Download, Reorder & Delete feedback state
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // In-app PDF viewer state
  const [viewingCatalogue, setViewingCatalogue] = useState<CatalogueItem | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setIsLoading(true);
    const unsub = subscribeToCatalogues(
      (items) => {
        setCatalogues(items);
        setIsLoading(false);
        setLoadError(null);
      },
      (err) => {
        console.error('Failed to load catalogues:', err);
        setLoadError('Could not load catalogues right now. Please refresh and try again.');
        setIsLoading(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!actionNotice) return;
    const timer = setTimeout(() => setActionNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [actionNotice]);

  const availableCategories = useMemo(() => {
    const present = Array.from(new Set(catalogues.map((c) => c.category || 'General')))
      .filter((c) => c !== 'Other Catalogues')
      .sort();
    return ['All', ...present, 'Other Catalogues'];
  }, [catalogues]);

  const filteredCatalogues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogues.filter((cat) => {
      if (activeCategoryFilter !== 'All' && (cat.category || 'General') !== activeCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        cat.title.toLowerCase().includes(q) ||
        (cat.category || '').toLowerCase().includes(q) ||
        (cat.description || '').toLowerCase().includes(q) ||
        (cat.fileName || '').toLowerCase().includes(q)
      );
    });
  }, [catalogues, activeCategoryFilter, searchQuery]);

  const catalogueIndexById = useMemo(() => {
    const map = new Map<string, number>();
    catalogues.forEach((c, idx) => map.set(c.docId, idx));
    return map;
  }, [catalogues]);

  const resetModal = () => {
    setEditingCatalogue(null);
    setSourceMode('drive');
    setDriveUrl('');
    setSelectedPdfFile(null);
    setTitle('');
    setCategory('General');
    setDescription('');
    setOrderInput('');
    setCoverPreview(undefined);
    setDetectedPageCount(0);
    setIsExtractingMeta(false);
    setIsDraggingFile(false);
    setIsSubmitting(false);
    setUploadProgress(0);
    setFormError(null);
    if (pdfInputRef.current) pdfInputRef.current.value = '';
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const openUploadModal = (defaultCategory?: string) => {
    resetModal();
    if (defaultCategory && defaultCategory !== 'All') {
      setCategory(defaultCategory);
    } else if (activeCategoryFilter !== 'All') {
      setCategory(activeCategoryFilter);
    }
    setIsModalOpen(true);
  };

  const openEditModal = (item: CatalogueItem) => {
    resetModal();
    setEditingCatalogue(item);
    const isDrive = item.sourceType === 'drive' || (Boolean(item.driveUrl) && !(item.chunkCount > 0));
    setSourceMode(isDrive ? 'drive' : 'pdf');
    setDriveUrl(item.driveUrl || '');
    setTitle(item.title);
    setCategory(item.category || 'General');
    setDescription(item.description || '');
    const currentPos = (catalogueIndexById.get(item.docId) ?? -1) + 1;
    setOrderInput(currentPos > 0 ? String(currentPos) : '');
    setCoverPreview(item.coverImageData);
    setDetectedPageCount(item.pageCount || 0);
    setIsModalOpen(true);
  };

  const applyCataloguePosition = async (docId: string, targetPosition1Based: number, label?: string) => {
    if (reorderingId) return;
    const currentIds = catalogues.map((c) => c.docId);
    const fromIdx = currentIds.indexOf(docId);
    if (fromIdx === -1) return;

    const clampedIdx = Math.max(0, Math.min(currentIds.length - 1, targetPosition1Based - 1));
    if (clampedIdx === fromIdx && catalogues.every((c, i) => c.displayOrder === i + 1)) return;

    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(clampedIdx, 0, moved);

    setReorderingId(docId);
    try {
      await reorderCatalogues(nextIds);
      setActionNotice({
        type: 'success',
        text:
          clampedIdx === 0
            ? `Moved "${label || 'catalogue'}" to #1 (Top).`
            : `Moved "${label || 'catalogue'}" to position #${clampedIdx + 1}.`,
      });
    } catch (err) {
      console.error('Failed to reorder catalogues:', err);
      setActionNotice({ type: 'error', text: 'Could not update catalogue order. Please try again.' });
    } finally {
      setReorderingId(null);
    }
  };

  const closeModal = () => {
    if (isSubmitting) return;
    setIsModalOpen(false);
    resetModal();
  };

  const handleSelectPdfFile = async (file: File | null) => {
    if (!file) return;
    setFormError(null);

    const isPdf =
      file.type === 'application/pdf' ||
      file.type.includes('pdf') ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setFormError('Only PDF files (.pdf) can be uploaded as catalogues.');
      return;
    }
    if (file.size > MAX_CATALOGUE_PDF_BYTES) {
      setFormError(
        `File is ${formatFileSize(file.size)}. Maximum allowed size is ${formatFileSize(MAX_CATALOGUE_PDF_BYTES)}.`
      );
      return;
    }

    setSelectedPdfFile(file);
    if (!title.trim()) {
      setTitle(deriveTitleFromFilename(file.name));
    }

    setIsExtractingMeta(true);
    try {
      const meta = await extractPdfMetaAndCover(file);
      setDetectedPageCount(meta.pageCount || 0);
      if (meta.coverImageData) {
        setCoverPreview(meta.coverImageData);
      }
    } finally {
      setIsExtractingMeta(false);
    }
  };

  const handleCustomCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 640, 0.78);
      setCoverPreview(compressed);
    } catch {
      setFormError('Could not read the selected cover image.');
    }
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Please enter a catalogue title.');
      return;
    }

    if (sourceMode === 'drive') {
      const normalized = normalizeCatalogueUrl(driveUrl);
      if (!normalized) {
        setFormError('Please paste a valid Google Drive link (e.g. https://drive.google.com/file/d/.../view).');
        return;
      }
    } else if (!editingCatalogue && !selectedPdfFile) {
      setFormError('Please select a Catalogue PDF file to upload.');
      return;
    }

    setIsSubmitting(true);
    setUploadProgress(5);
    const parsedOrder = parseInt(orderInput.trim(), 10);
    const desiredOrder =
      Number.isFinite(parsedOrder) && parsedOrder >= 1 ? Math.floor(parsedOrder) : undefined;

    try {
      let savedDocId = editingCatalogue?.docId || '';
      if (editingCatalogue) {
        await updateCatalogueItem({
          catalogueId: editingCatalogue.docId,
          previousChunkCount: editingCatalogue.chunkCount || 0,
          title: cleanTitle,
          category,
          description,
          coverImageData: coverPreview,
          sourceType: sourceMode,
          driveUrl: sourceMode === 'drive' ? driveUrl : editingCatalogue.driveUrl || '',
          displayOrder: desiredOrder,
          newFile: sourceMode === 'pdf' ? selectedPdfFile : null,
          pageCount: detectedPageCount || editingCatalogue.pageCount || 0,
          onProgress: setUploadProgress,
        });
        setActionNotice({ type: 'success', text: `Updated "${cleanTitle}".` });
      } else if (sourceMode === 'drive') {
        const created = await createDriveCatalogue({
          driveUrl,
          title: cleanTitle,
          category,
          description,
          coverImageData: coverPreview,
          displayOrder: desiredOrder,
          uploadedBy: uploadedByName,
          onProgress: setUploadProgress,
        });
        savedDocId = created.docId;
        setActionNotice({ type: 'success', text: `Added "${cleanTitle}" with Google Drive link.` });
      } else if (selectedPdfFile) {
        const created = await uploadCataloguePdf({
          file: selectedPdfFile,
          title: cleanTitle,
          category,
          description,
          coverImageData: coverPreview,
          pageCount: detectedPageCount,
          displayOrder: desiredOrder,
          uploadedBy: uploadedByName,
          onProgress: setUploadProgress,
        });
        savedDocId = created.docId;
        setActionNotice({ type: 'success', text: `Uploaded "${cleanTitle}" PDF successfully.` });
      }

      // Normalize 1..N ordering whenever a specific position number was requested
      if (savedDocId && desiredOrder !== undefined) {
        const remainingIds = catalogues.map((c) => c.docId).filter((id) => id !== savedDocId);
        const insertIdx = Math.max(0, Math.min(remainingIds.length, desiredOrder - 1));
        remainingIds.splice(insertIdx, 0, savedDocId);
        await reorderCatalogues(remainingIds);
      }

      setIsModalOpen(false);
      resetModal();
    } catch (err: any) {
      console.error('Catalogue save error:', err);
      setFormError(err?.message || 'Failed to save catalogue. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownload = async (item: CatalogueItem) => {
    if (downloadingId) return;
    setDownloadingId(item.docId);
    try {
      await downloadCataloguePdf(item);
      setActionNotice({ type: 'success', text: `Downloading "${item.title}.pdf"...` });
    } catch (err: any) {
      console.error('Catalogue download failed:', err);
      setActionNotice({ type: 'error', text: 'Could not download this PDF. Please try again.' });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (item: CatalogueItem) => {
    if (deletingId) return;
    setDeletingId(item.docId);
    try {
      await deleteCatalogueItem(item.docId);
      setConfirmDeleteId(null);
      setActionNotice({ type: 'success', text: `Deleted "${item.title}".` });
    } catch (err) {
      console.error('Failed to delete catalogue:', err);
      setActionNotice({ type: 'error', text: 'Failed to delete catalogue. Please try again.' });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="w-full">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Catalogues
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Official SRK Modular furniture catalogues ready to preview and download as PDF.
          </p>
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          {!isLoading && catalogues.length > 0 && (
            <span className="text-sm text-slate-500 tabular-nums whitespace-nowrap shrink-0">
              {filteredCatalogues.length} {filteredCatalogues.length === 1 ? 'catalogue' : 'catalogues'}
            </span>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => openUploadModal()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Catalogue</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {actionNotice && (
        <div
          className={`mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
            actionNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {actionNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="truncate font-medium">{actionNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Category Filter Bar */}
      {!isLoading && (catalogues.length > 0 || canManage) && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-8">
          {availableCategories.map((cat) => {
            const isActive = activeCategoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategoryFilter(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {/* Content Area */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden animate-pulse"
            >
              <div className="aspect-[3/4] bg-slate-100" />
              <div className="p-5 space-y-3">
                <div className="h-3 bg-slate-100 rounded w-1/2" />
                <div className="h-5 bg-slate-200 rounded w-3/4" />
                <div className="h-9 bg-slate-100 rounded-lg w-full mt-4" />
              </div>
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200 px-6">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-slate-900 mb-1">Unable to load catalogues</h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">{loadError}</p>
        </div>
      ) : filteredCatalogues.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-xl border border-slate-200 p-8">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-indigo-50 rounded-full mb-6">
            <FileText className="w-9 h-9 text-indigo-600" />
          </div>
          {catalogues.length > 0 && (searchQuery || activeCategoryFilter !== 'All') ? (
            <>
              <h3 className="text-xl font-bold text-slate-900 mb-2">
                {activeCategoryFilter === 'Other Catalogues' && !searchQuery
                  ? 'No Other Catalogues added yet'
                  : 'No matching catalogues found'}
              </h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
                {activeCategoryFilter === 'Other Catalogues' && !searchQuery
                  ? canManage
                    ? 'Add catalogues under the "Other Catalogues" category to display them in this section.'
                    : 'Additional catalogues will be published in this section shortly.'
                  : 'Try clearing your search or switching back to all catalogue categories.'}
              </p>
              <div className="flex items-center justify-center gap-3 flex-wrap">
                {canManage && activeCategoryFilter !== 'All' && !searchQuery && (
                  <button
                    type="button"
                    onClick={() => openUploadModal(activeCategoryFilter)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>Add to {activeCategoryFilter}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveCategoryFilter('All')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition-colors cursor-pointer"
                >
                  Show All Catalogues
                </button>
              </div>
            </>
          ) : canManage ? (
            <>
              <h3 className="text-2xl font-bold text-slate-900 mb-2">No catalogues added yet</h3>
              <p className="text-slate-500 max-w-md mx-auto mb-6">
                Add a Google Drive catalogue link with a custom cover image, or upload a PDF directly for customers to view and download.
              </p>
              <button
                type="button"
                onClick={() => openUploadModal()}
                className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add Catalogue</span>
              </button>
            </>
          ) : (
            <>
              <h3 className="text-xl font-bold text-slate-900 mb-2">No catalogues available yet</h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Digital product catalogues will be published here shortly.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredCatalogues.map((cat, filteredIdx) => {
            const isDownloading = downloadingId === cat.docId;
            const isDeleting = deletingId === cat.docId;
            const isConfirmingDelete = confirmDeleteId === cat.docId;
            const globalIdx = catalogueIndexById.get(cat.docId) ?? filteredIdx;
            const displayNumber = globalIdx + 1;
            const totalCount = catalogues.length;
            const isTopItem = displayNumber === 1;
            const isReorderingAny = Boolean(reorderingId);
            const driveViewUrl = cat.driveUrl ? getCatalogueDriveViewUrl(cat.driveUrl) : '';
            const driveDownloadUrl = cat.driveUrl ? getCatalogueDriveDownloadUrl(cat.driveUrl) : '';
            const isDriveCatalogue = Boolean(driveViewUrl) && (cat.sourceType === 'drive' || !(cat.chunkCount > 0));

            const numberBadge = (
              <span
                className={`absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums shadow-sm backdrop-blur-xs ${
                  isTopItem
                    ? 'bg-amber-500 text-white ring-1 ring-amber-300/80'
                    : 'bg-slate-900/80 text-white'
                }`}
              >
                <span>#{displayNumber}</span>
                {isTopItem && totalCount > 1 && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide opacity-95">
                    · Top
                  </span>
                )}
              </span>
            );

            const coverInner = (
              <>
                {numberBadge}
                {cat.coverImageData ? (
                  <img
                    src={cat.coverImageData}
                    alt={`${cat.title} catalogue cover`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-50 via-slate-100 to-slate-200/80 p-6 pt-12 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                      <span>SRK Modular</span>
                      <span>{isDriveCatalogue ? 'Google Drive' : 'PDF'}</span>
                    </div>
                    <div className="my-auto py-4">
                      <BookOpen className="w-10 h-10 text-slate-400 mb-4" />
                      <div className="text-lg font-bold text-slate-900 leading-snug line-clamp-3">
                        {cat.title}
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {isDriveCatalogue
                        ? 'Click to open in Drive'
                        : cat.pageCount
                        ? `${cat.pageCount} pages`
                        : formatFileSize(cat.fileSize)}
                    </div>
                  </div>
                )}
              </>
            );

            return (
              <article
                key={cat.docId}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md group"
              >
                {/* Cover Thumbnail (3:4 editorial book/catalogue aspect) */}
                {isDriveCatalogue ? (
                  <a
                    href={driveViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="aspect-[3/4] w-full bg-slate-100 relative overflow-hidden flex items-center justify-center text-left cursor-pointer border-b border-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    aria-label={`Open ${cat.title} on Google Drive`}
                  >
                    {coverInner}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setViewingCatalogue(cat)}
                    className="aspect-[3/4] w-full bg-slate-100 relative overflow-hidden flex items-center justify-center text-left cursor-pointer border-b border-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    aria-label={`Preview ${cat.title} PDF`}
                  >
                    {coverInner}
                  </button>
                )}

                {/* Metadata & Actions */}
                <div className="p-5 flex flex-col flex-1">
                  {/* Quiet unboxed metadata line */}
                  <div className="flex items-center flex-wrap gap-1.5 text-xs text-slate-500 mb-2 tabular-nums">
                    <span className="font-medium text-slate-600">{cat.category || 'General'}</span>
                    {isDriveCatalogue ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-indigo-600 font-medium">
                          <Link2 className="w-3 h-3" />
                          <span>Google Drive</span>
                        </span>
                      </>
                    ) : (
                      <>
                        {cat.pageCount ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{cat.pageCount} {cat.pageCount === 1 ? 'page' : 'pages'}</span>
                          </>
                        ) : null}
                        <span aria-hidden="true">·</span>
                        <span>{formatFileSize(cat.fileSize)}</span>
                      </>
                    )}
                  </div>

                  <h3 className="text-base font-semibold text-slate-900 leading-snug line-clamp-2 mb-1.5">
                    {driveViewUrl ? (
                      <a
                        href={driveViewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-indigo-600 transition-colors inline-flex items-start gap-1 group/title"
                        title="Open catalogue in Google Drive to view or download"
                      >
                        <span>{cat.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400 group-hover/title:text-indigo-600 transition-colors" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setViewingCatalogue(cat)}
                        className="text-left hover:text-indigo-600 transition-colors cursor-pointer"
                      >
                        {cat.title}
                      </button>
                    )}
                  </h3>

                  {cat.description ? (
                    <p className="text-xs text-slate-500 leading-relaxed line-clamp-2 mb-4">
                      {cat.description}
                    </p>
                  ) : (
                    <div className="mb-4" />
                  )}

                  {/* Actions */}
                  <div className="mt-auto pt-3 border-t border-slate-100 space-y-2.5">
                    {isDriveCatalogue ? (
                      <div className="grid grid-cols-2 gap-2">
                        <a
                          href={driveViewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>View</span>
                        </a>
                        <a
                          href={driveDownloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>Download</span>
                        </a>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setViewingCatalogue(cat)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>View PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownload(cat)}
                          disabled={isDownloading}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          {isDownloading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Download className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{isDownloading ? 'Saving...' : 'Download'}</span>
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void shareCatalogueOnWhatsApp(cat)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#25D366]/12 hover:bg-[#25D366]/20 border border-[#25D366]/35 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      title={`Share "${cat.title}" with cover image & link on WhatsApp`}
                    >
                      <WhatsAppIcon className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                      <span>Share on WhatsApp</span>
                    </button>

                    {canManage && (
                      <div className="space-y-2 pt-1.5 border-t border-slate-100">
                        {/* Order & Pin-to-Top Controls */}
                        {totalCount > 1 && (
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="inline-flex items-center gap-1.5">
                              <label
                                htmlFor={`cat-order-${cat.docId}`}
                                className="text-[11px] font-medium text-slate-500"
                              >
                                Order
                              </label>
                              <select
                                id={`cat-order-${cat.docId}`}
                                value={displayNumber}
                                disabled={isReorderingAny}
                                onChange={(e) =>
                                  applyCataloguePosition(cat.docId, Number(e.target.value), cat.title)
                                }
                                className="px-2 py-1 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-50 tabular-nums"
                                title="Set exact display position"
                              >
                                {Array.from({ length: totalCount }, (_, i) => i + 1).map((pos) => (
                                  <option key={pos} value={pos}>
                                    #{pos}
                                    {pos === 1 ? ' (Top)' : ''}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="inline-flex items-center gap-1">
                              {!isTopItem && (
                                <button
                                  type="button"
                                  disabled={isReorderingAny}
                                  onClick={() => applyCataloguePosition(cat.docId, 1, cat.title)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors cursor-pointer disabled:opacity-50"
                                  title="Move this catalogue to #1 (Top)"
                                >
                                  <ArrowUpToLine className="w-3 h-3 shrink-0" />
                                  <span>Top</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isReorderingAny || displayNumber <= 1}
                                onClick={() =>
                                  applyCataloguePosition(cat.docId, displayNumber - 1, cat.title)
                                }
                                className="p-1 rounded-md text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer disabled:opacity-35"
                                title="Move up"
                                aria-label={`Move ${cat.title} up`}
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isReorderingAny || displayNumber >= totalCount}
                                onClick={() =>
                                  applyCataloguePosition(cat.docId, displayNumber + 1, cat.title)
                                }
                                className="p-1 rounded-md text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer disabled:opacity-35"
                                title="Move down"
                                aria-label={`Move ${cat.title} down`}
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between">
                          {isConfirmingDelete ? (
                            <div className="flex items-center justify-between w-full gap-2">
                              <span className="text-xs font-medium text-red-700">Delete catalogue?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  disabled={isDeleting}
                                  className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(cat)}
                                  disabled={isDeleting}
                                  className="px-2.5 py-1 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded cursor-pointer disabled:opacity-60"
                                >
                                  {isDeleting ? 'Deleting...' : 'Confirm'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(cat)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(cat.docId)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Upload / Edit Catalogue PDF Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="catalogue-modal-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 id="catalogue-modal-title" className="text-lg font-bold text-slate-900">
                  {editingCatalogue ? 'Edit Catalogue' : 'Add Catalogue'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {sourceMode === 'drive'
                    ? 'Paste a Google Drive share link and upload a cover image. Clicking the name or cover opens Drive to view or download.'
                    : 'Upload a PDF up to 25 MB. Page 1 is automatically captured as the catalogue cover.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={isSubmitting}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSubmitForm} className="overflow-y-auto p-6 space-y-5">
              {/* Source Mode Toggle: Google Drive Link vs Upload PDF */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('drive');
                    setFormError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    sourceMode === 'drive'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Google Drive Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('pdf');
                    setFormError(null);
                  }}
                  className={`inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    sourceMode === 'pdf'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Upload PDF File</span>
                </button>
              </div>

              {sourceMode === 'drive' ? (
                <div>
                  <label htmlFor="catalogue-drive-url" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Google Drive Link *
                  </label>
                  <div className="relative">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      id="catalogue-drive-url"
                      type="url"
                      value={driveUrl}
                      onChange={(e) => {
                        setDriveUrl(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                      required
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                  {driveUrl.trim() && extractGoogleDriveFileId(driveUrl) ? (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Google Drive file detected — direct View &amp; Download links will be enabled automatically.</span>
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Tip: Set sharing to <strong>Anyone with the link → Viewer</strong> in Google Drive so customers can view and download without requesting access.
                    </p>
                  )}
                </div>
              ) : (
                /* PDF Dropzone */
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Catalogue PDF File {editingCatalogue ? '(Optional — leave empty to keep existing PDF)' : '*'}
                  </label>
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => handleSelectPdfFile(e.target.files?.[0] || null)}
                  />
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      const file = e.dataTransfer.files?.[0] || null;
                      handleSelectPdfFile(file);
                    }}
                    onClick={() => pdfInputRef.current?.click()}
                    className={`rounded-xl border-2 border-dashed p-5 transition-colors cursor-pointer ${
                      isDraggingFile
                        ? 'border-indigo-500 bg-indigo-50/70'
                        : selectedPdfFile
                        ? 'border-emerald-300 bg-emerald-50/40'
                        : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-slate-50'
                    }`}
                  >
                    {selectedPdfFile ? (
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {selectedPdfFile.name}
                            </div>
                            <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                              {formatFileSize(selectedPdfFile.size)}
                              {isExtractingMeta
                                ? ' · Extracting cover & page count...'
                                : detectedPageCount > 0
                                ? ` · ${detectedPageCount} ${detectedPageCount === 1 ? 'page' : 'pages'}`
                                : ''}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-indigo-600 whitespace-nowrap shrink-0">
                          Change PDF
                        </span>
                      </div>
                    ) : (
                      <div className="text-center py-2">
                        <Upload className="w-7 h-7 text-indigo-600 mx-auto mb-2" />
                        <div className="text-sm font-semibold text-slate-800">
                          Click to choose a PDF file or drag and drop here
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          PDF format (.pdf) · Maximum size 25 MB
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Cover Preview & Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-5 items-start">
                {/* Cover Thumbnail Column */}
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-2">Cover Image</span>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="aspect-[3/4] w-full rounded-lg border border-slate-200 hover:border-indigo-400 bg-slate-100 overflow-hidden flex items-center justify-center relative cursor-pointer transition-colors"
                    title="Click to upload cover image"
                  >
                    {isExtractingMeta ? (
                      <div className="flex flex-col items-center gap-1.5 text-slate-500">
                        <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                        <span className="text-[11px]">Rendering...</span>
                      </div>
                    ) : coverPreview ? (
                      <img
                        src={coverPreview}
                        alt="Catalogue cover preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div className="text-center p-3 text-slate-400">
                        <ImagePlus className="w-7 h-7 mx-auto mb-1" />
                        <span className="text-[11px] block">
                          {sourceMode === 'drive' ? 'Upload cover image' : 'Page 1 auto-cover'}
                        </span>
                      </div>
                    )}
                  </button>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleCustomCoverChange}
                  />
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{coverPreview ? 'Change Cover' : 'Upload Cover'}</span>
                  </button>
                </div>

                {/* Form Fields Column */}
                <div className="space-y-4">
                  <div>
                    <label htmlFor="catalogue-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Catalogue Title *
                    </label>
                    <input
                      id="catalogue-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Executive Office Furniture Catalogue 2026"
                      maxLength={200}
                      required
                      className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="catalogue-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Category
                      </label>
                      <select
                        id="catalogue-category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                      >
                        {CATALOGUE_CATEGORIES.map((catOpt) => (
                          <option key={catOpt} value={catOpt}>
                            {catOpt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="catalogue-order" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Display Position (#)
                      </label>
                      <input
                        id="catalogue-order"
                        type="number"
                        min={1}
                        max={Math.max(1, catalogues.length + (editingCatalogue ? 0 : 1))}
                        value={orderInput}
                        onChange={(e) => setOrderInput(e.target.value)}
                        placeholder="1 = Top (leave blank for auto)"
                        className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="catalogue-description" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Description (Optional)
                    </label>
                    <textarea
                      id="catalogue-description"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      maxLength={1000}
                      placeholder="Brief summary of products, series, or finishes included in this catalogue..."
                      className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Upload Progress */}
              {isSubmitting && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 tabular-nums">
                    <span>
                      {sourceMode === 'drive' ? 'Saving catalogue link...' : 'Uploading catalogue PDF to cloud...'}
                    </span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-200"
                      style={{ width: `${Math.max(6, uploadProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Validation Error */}
              {formError && (
                <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Footer Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmitting ||
                    (sourceMode === 'drive'
                      ? !driveUrl.trim()
                      : !editingCatalogue && !selectedPdfFile)
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{sourceMode === 'drive' ? 'Saving...' : 'Uploading...'}</span>
                    </>
                  ) : (
                    <>
                      {sourceMode === 'drive' ? (
                        <Link2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Upload className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {editingCatalogue
                          ? 'Save Changes'
                          : sourceMode === 'drive'
                          ? 'Add Catalogue'
                          : 'Upload Catalogue PDF'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen In-App PDF Reader Modal */}
      {viewingCatalogue && (
        <CataloguePdfViewerModal
          catalogue={viewingCatalogue}
          onClose={() => setViewingCatalogue(null)}
          onDownload={() => handleDownload(viewingCatalogue)}
          isDownloading={downloadingId === viewingCatalogue.docId}
        />
      )}
    </div>
  );
}

interface CataloguePdfViewerModalProps {
  catalogue: CatalogueItem;
  onClose: () => void;
  onDownload: () => void;
  isDownloading: boolean;
}

function CataloguePdfViewerModal({
  catalogue,
  onClose,
  onDownload,
  isDownloading,
}: CataloguePdfViewerModalProps) {
  const [isLoadingBytes, setIsLoadingBytes] = useState(true);
  const [loadProgress, setLoadProgress] = useState(15);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [fallbackBlobUrl, setFallbackBlobUrl] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(catalogue.pageCount || 1);
  const [zoom, setZoom] = useState(1);
  const [isRenderingPage, setIsRenderingPage] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    let createdBlobUrl: string | null = null;

    async function loadDocument() {
      setIsLoadingBytes(true);
      setViewerError(null);
      setLoadProgress(15);

      try {
        const bytes = await loadCataloguePdfBytes(catalogue.docId || catalogue.id, (pct) => {
          if (!cancelled) setLoadProgress(pct);
        });
        if (cancelled) return;

        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
        createdBlobUrl = URL.createObjectURL(blob);
        setFallbackBlobUrl(createdBlobUrl);

        try {
          const loadingTask = pdfjsLib.getDocument({
            data: bytes.slice(0),
            useSystemFonts: true,
            isEvalSupported: false,
          });
          const loadedPdf = await loadingTask.promise;
          if (cancelled) return;
          setPdfDoc(loadedPdf);
          setNumPages(loadedPdf.numPages || 1);
          setCurrentPage(1);
        } catch (pdfErr) {
          console.warn('PDF.js render fallback to native object viewer:', pdfErr);
          setPdfDoc(null);
        }
      } catch (err: any) {
        if (!cancelled) {
          console.error('Failed to load catalogue PDF:', err);
          setViewerError('Could not load this catalogue PDF. Try downloading it directly.');
        }
      } finally {
        if (!cancelled) setIsLoadingBytes(false);
      }
    }

    loadDocument();

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [catalogue.docId, catalogue.id]);

  // Render active page onto canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    async function renderPage() {
      setIsRenderingPage(true);
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore cancellation errors
          }
        }
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerMaxWidth = Math.min(window.innerWidth - 48, 960);
        const fitScale = containerMaxWidth / Math.max(1, baseViewport.width);
        const displayScale = Math.max(0.5, fitScale * zoom);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const viewport = page.getViewport({ scale: displayScale * dpr });
        const canvas = canvasRef.current;
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.round(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvasContext: ctx, viewport } as any);
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          console.warn('Page render warning:', err);
        }
      } finally {
        if (!cancelled) setIsRenderingPage(false);
      }
    }

    renderPage();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, zoom]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setCurrentPage((p) => Math.min(numPages, p + 1));
      if (e.key === 'ArrowLeft') setCurrentPage((p) => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [numPages, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/90 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`${catalogue.title} PDF Viewer`}
    >
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3 bg-slate-900 border-b border-slate-800 text-white shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-semibold truncate">{catalogue.title}</h3>
          <div className="text-xs text-slate-400 tabular-nums truncate">
            {catalogue.category || 'General'} · {formatFileSize(catalogue.fileSize)}
          </div>
        </div>

        {/* Center Page & Zoom Controls (desktop) */}
        {pdfDoc && (
          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-slate-200 px-2 tabular-nums whitespace-nowrap">
              Page {currentPage} / {numPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              disabled={currentPage >= numPages}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="w-px h-5 bg-slate-700 mx-1" />

            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-slate-300 w-11 text-center tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(1)))}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer"
                aria-label="Reset zoom"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void shareCatalogueOnWhatsApp(catalogue)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title={`Share "${catalogue.title}" with cover image on WhatsApp`}
          >
            <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={onDownload}
            disabled={isDownloading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            {isDownloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Download className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            aria-label="Close viewer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* PDF Viewport */}
      <div className="flex-1 overflow-auto flex items-start justify-center p-4 sm:p-8">
        {isLoadingBytes ? (
          <div className="my-auto text-center text-slate-300 space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-400 mx-auto" />
            <div className="text-sm font-medium">Loading catalogue PDF...</div>
            <div className="w-56 h-1.5 bg-slate-800 rounded-full overflow-hidden mx-auto">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${loadProgress}%` }}
              />
            </div>
          </div>
        ) : viewerError ? (
          <div className="my-auto text-center bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-md">
            <AlertCircle className="w-8 h-8 text-red-400 mx-auto mb-3" />
            <div className="text-sm font-semibold text-white mb-2">{viewerError}</div>
            <button
              type="button"
              onClick={onDownload}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </div>
        ) : pdfDoc ? (
          <div className="relative flex flex-col items-center">
            {isRenderingPage && (
              <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-xs flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Rendering...</span>
              </div>
            )}
            <canvas
              ref={canvasRef}
              className="bg-white rounded-lg shadow-2xl max-w-none"
            />
          </div>
        ) : fallbackBlobUrl ? (
          <object
            data={fallbackBlobUrl}
            type="application/pdf"
            className="w-full max-w-5xl h-[80vh] rounded-lg bg-white shadow-2xl"
          >
            <div className="p-8 text-center text-slate-700">
              <p className="text-sm mb-4">Inline preview is unavailable in this browser.</p>
              <button
                type="button"
                onClick={onDownload}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
            </div>
          </object>
        ) : null}
      </div>

      {/* Mobile Bottom Page Controls */}
      {pdfDoc && (
        <div className="md:hidden flex items-center justify-between px-4 py-2.5 bg-slate-900 border-t border-slate-800 text-white shrink-0">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 disabled:opacity-40 text-xs font-semibold cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>
          <span className="text-xs font-medium text-slate-200 tabular-nums">
            Page {currentPage} / {numPages}
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
            disabled={currentPage >= numPages}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 disabled:opacity-40 text-xs font-semibold cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
