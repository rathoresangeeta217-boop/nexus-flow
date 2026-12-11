import React, { useState, useRef, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  RefreshCw,
  Check,
  ImagePlus
} from 'lucide-react';
import {
  Product,
  ProductSpecification,
  saveProduct,
  updateProductData
} from '../lib/products';
import { Vendor } from '../lib/vendors';
import { CATALOG_CATEGORIES } from './NewProductModal';
import { extractAllSheetsExcelImages, extractImageUrlsFromCellValue } from '../lib/excelImageExtractor';
import { compressImageFile, getProductFile } from '../lib/fileStorage';
import {
  ImageFingerprint,
  computeImageFingerprint,
  areImageFingerprintsDuplicate,
  normalizeImageExactKey
} from '../lib/imageHash';

interface BulkProductUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  vendors: Vendor[];
  existingProducts: Product[];
  defaultCategory?: string;
  customizedProjectId?: string;
  projectContextName?: string;
  onUploaded?: () => void;
}

type DuplicateMode = 'skip' | 'update' | 'add_new';
type DuplicateMatchBy = 'image' | 'image_or_name' | 'name';
type DuplicateReason = 'existing_image' | 'existing_name' | 'sheet_image' | 'sheet_name';

interface ExistingImageEntry {
  docId: string;
  name: string;
  fingerprint: ImageFingerprint;
}

interface ParsedProductRow {
  rowKey: string;
  sheetName: string;
  rowNumber: number;
  selected: boolean;
  item: string;
  description: string;
  qty: string;
  images: string[];
  imageFileHint?: string;
  imageFingerprint?: ImageFingerprint | null;
  matchedExistingDocId?: string;
  matchedExistingName?: string;
  duplicateReason?: DuplicateReason;
  duplicateOfRowNumber?: number;
  error?: string;
}

interface ParsedSheetBundle {
  sheetName: string;
  sheetIndex: number;
  rows: ParsedProductRow[];
  validCount: number;
  imageCount: number;
  looksLikeSummary: boolean;
}

interface UploadSummary {
  added: number;
  updated: number;
  skipped: number;
  withImages: number;
  failed: { rowNumber: number; name: string; reason: string }[];
}

const ALL_CATEGORY_OPTIONS: string[] = [
  ...Object.keys(CATALOG_CATEGORIES),
  ...Object.values(CATALOG_CATEGORIES).flat()
].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

function normalizeHeader(header: string): string {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeMatchToken(str: string): string {
  return String(str || '')
    .replace(/\.[^.]+$/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

type FieldRole = 'image' | 'item' | 'description' | 'item_description' | 'qty' | 'srno' | 'category' | null;

function classifyHeader(rawHeader: string): FieldRole {
  const norm = normalizeHeader(rawHeader);
  if (!norm) return null;

  // Exact / strong matches for Image
  if (
    [
      'image', 'images', 'img', 'imgs', 'photo', 'photos', 'picture', 'pictures',
      'pic', 'pics', 'imageurl', 'imageurls', 'photourl', 'productimage', 'itemimage',
      'thumbnail', 'visual', 'refimage', 'referenceimage', 'imagefile', 'imagename'
    ].includes(norm) ||
    norm.includes('image') ||
    norm.includes('photo') ||
    norm.includes('picture')
  ) {
    return 'image';
  }

  // Combined "Item Description" column
  if (
    ['itemdescription', 'itemdesc', 'productdescription', 'productdesc', 'itemdetails', 'itemdetail'].includes(norm)
  ) {
    return 'item_description';
  }

  // Item / Product Name
  if (
    [
      'item', 'items', 'itemname', 'itemtitle', 'product', 'products', 'productname',
      'producttitle', 'name', 'title', 'particular', 'particulars', 'furniture',
      'furnitureitem', 'model', 'modelname', 'article', 'goods', 'material', 'materialname'
    ].includes(norm)
  ) {
    return 'item';
  }

  // Description
  if (
    [
      'description', 'desc', 'descr', 'desciption', 'discription', 'sedcreption',
      'details', 'detail', 'specification', 'specifications', 'spec', 'specs',
      'about', 'notes', 'remarks', 'features', 'summary', 'size', 'dimensions'
    ].includes(norm) ||
    norm.includes('desc') ||
    norm.includes('spec')
  ) {
    return 'description';
  }

  // Qty / Quantity
  if (
    [
      'qty', 'quantity', 'qnty', 'qyt', 'qtynos', 'stock', 'stockqty', 'count',
      'nos', 'noofunits', 'units', 'pcs', 'pieces', 'available', 'availableqty',
      'availablestock', 'totalqty', 'balance', 'inhand', 'inventory'
    ].includes(norm) ||
    norm.includes('qty') ||
    norm.includes('quantity')
  ) {
    return 'qty';
  }

  // Serial number column (recognize so we don't mistake it for Item)
  if (['sr', 'srno', 'sno', 'slno', 'serial', 'serialno', 'no', 'id', 'srl'].includes(norm)) {
    return 'srno';
  }

  if (['category', 'categories', 'productcategory', 'type', 'group'].includes(norm)) {
    return 'category';
  }

  return null;
}

function deriveItemFromDescription(text: string): { item: string; description: string } {
  const cleaned = text.trim();
  if (!cleaned) return { item: '', description: '' };

  const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length > 1) {
    return {
      item: lines[0].slice(0, 120),
      description: lines.slice(1).join(' ').trim() || cleaned
    };
  }

  // Split on common title-description separators like " - " or " – " or ": "
  const sepMatch = cleaned.match(/^([^–—:\-|]{3,70})\s*(?:[-–—:|])\s+(.+)$/);
  if (sepMatch) {
    return {
      item: sepMatch[1].trim(),
      description: sepMatch[2].trim()
    };
  }

  if (cleaned.length <= 75) {
    return { item: cleaned, description: cleaned };
  }

  return {
    item: `${cleaned.slice(0, 68).trim()}...`,
    description: cleaned
  };
}

function isSummaryFooterRow(textValues: string[]): boolean {
  const joined = textValues.join(' ').trim().toLowerCase();
  if (!joined) return false;
  return /^(grand\s*total|sub\s*total|total|total\s*items|total\s*qty|summary)\b/.test(joined);
}

export function BulkProductUploadModal({
  isOpen,
  onClose,
  existingProducts,
  defaultCategory = 'Ready to Ship',
  customizedProjectId,
  projectContextName,
  onUploaded
}: BulkProductUploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bulkImagesInputRef = useRef<HTMLInputElement | null>(null);
  const rowImageInputRef = useRef<HTMLInputElement | null>(null);
  const activeRowKeyForImageRef = useRef<string | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [attachNotice, setAttachNotice] = useState<string | null>(null);
  const [sheetBundles, setSheetBundles] = useState<ParsedSheetBundle[]>([]);
  const [selectedSheetKey, setSelectedSheetKey] = useState<string>('__ALL__');
  const [rows, setRows] = useState<ParsedProductRow[]>([]);
  const [targetCategory, setTargetCategory] = useState<string>(defaultCategory || 'Ready to Ship');
  const [customCategoryInput, setCustomCategoryInput] = useState<string>('');
  const [duplicateMode, setDuplicateMode] = useState<DuplicateMode>('skip');
  const [duplicateMatchBy, setDuplicateMatchBy] = useState<DuplicateMatchBy>('image');
  const [existingImageIndex, setExistingImageIndex] = useState<ExistingImageEntry[]>([]);
  const [isIndexingImages, setIsIndexingImages] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0 });
  const [summary, setSummary] = useState<UploadSummary | null>(null);

  const existingByName = useMemo(() => {
    const map = new Map<string, Product>();
    existingProducts.forEach(p => {
      const key = (p.name || p.productName || '').trim().toLowerCase();
      if (key && !map.has(key)) {
        map.set(key, p);
      }
    });
    return map;
  }, [existingProducts]);

  // Build perceptual fingerprint index of all existing catalog product images when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const buildIndex = async () => {
      setIsIndexingImages(true);
      const entries: ExistingImageEntry[] = [];
      const CHUNK = 12;

      for (let i = 0; i < existingProducts.length; i += CHUNK) {
        if (cancelled) return;
        const slice = existingProducts.slice(i, i + CHUNK);
        const batchResults = await Promise.all(
          slice.map(async (p): Promise<ExistingImageEntry | null> => {
            const docId = p.docId || p.id;
            if (!docId) return null;
            const name = (p.name || p.productName || 'Existing Product').trim();
            const inlineImg =
              p.thumbnailData ||
              p.productImageData ||
              p.details?.productImageData ||
              p.images?.[0] ||
              p.details?.images?.[0] ||
              '';

            if (p.imageHash && p.imageHash.length === 16) {
              return {
                docId,
                name,
                fingerprint: {
                  dHash: p.imageHash,
                  exactKey: inlineImg ? normalizeImageExactKey(inlineImg) : ''
                }
              };
            }

            let srcToHash = inlineImg;
            if (!srcToHash && p.docId) {
              try {
                srcToHash = (await getProductFile(p.docId)) || '';
              } catch {
                srcToHash = '';
              }
            }
            if (!srcToHash) return null;

            const fp = await computeImageFingerprint(srcToHash);
            if (!fp.dHash && !fp.exactKey) return null;
            return { docId, name, fingerprint: fp };
          })
        );

        batchResults.forEach((entry) => {
          if (entry) entries.push(entry);
        });
      }

      if (!cancelled) {
        setExistingImageIndex(entries);
        setIsIndexingImages(false);
      }
    };

    buildIndex();
    return () => {
      cancelled = true;
    };
  }, [isOpen, existingProducts]);

  const annotateRowsWithDuplicates = async (
    targetRows: ParsedProductRow[],
    imgIndex: ExistingImageEntry[],
    matchBy: DuplicateMatchBy
  ): Promise<ParsedProductRow[]> => {
    // 1. Ensure each row with an image has a computed perceptual fingerprint
    const withFingerprints = await Promise.all(
      targetRows.map(async (row) => {
        const primaryImg = row.images[0];
        if (!primaryImg) {
          return { ...row, imageFingerprint: null };
        }
        const expectedExact = normalizeImageExactKey(primaryImg);
        if (row.imageFingerprint && row.imageFingerprint.exactKey === expectedExact) {
          return row;
        }
        const fp = await computeImageFingerprint(primaryImg);
        return { ...row, imageFingerprint: fp };
      })
    );

    // 2. Match each valid row against existing catalog products & earlier rows in the same Excel
    const seenSheetImages: { rowNumber: number; item: string; fp: ImageFingerprint }[] = [];
    const seenSheetNames = new Map<string, number>();

    return withFingerprints.map((row) => {
      if (row.error) {
        return {
          ...row,
          matchedExistingDocId: undefined,
          matchedExistingName: undefined,
          duplicateReason: undefined,
          duplicateOfRowNumber: undefined
        };
      }

      let matchedExistingDocId: string | undefined;
      let matchedExistingName: string | undefined;
      let duplicateReason: DuplicateReason | undefined;
      let duplicateOfRowNumber: number | undefined;

      const checkImage = matchBy === 'image' || matchBy === 'image_or_name';
      const checkName = matchBy === 'name' || matchBy === 'image_or_name';

      // Priority A: Match against existing catalog by image
      if (checkImage && row.imageFingerprint && (row.imageFingerprint.dHash || row.imageFingerprint.exactKey)) {
        const matchedExistingImg = imgIndex.find((entry) =>
          areImageFingerprintsDuplicate(row.imageFingerprint, entry.fingerprint)
        );
        if (matchedExistingImg) {
          matchedExistingDocId = matchedExistingImg.docId;
          matchedExistingName = matchedExistingImg.name;
          duplicateReason = 'existing_image';
        } else {
          // Priority B: Match against an earlier row in this Excel upload by image
          const earlierImgMatch = seenSheetImages.find((prev) =>
            areImageFingerprintsDuplicate(row.imageFingerprint, prev.fp)
          );
          if (earlierImgMatch) {
            duplicateReason = 'sheet_image';
            duplicateOfRowNumber = earlierImgMatch.rowNumber;
            matchedExistingName = earlierImgMatch.item || `Row ${earlierImgMatch.rowNumber}`;
          }
        }
      }

      // Priority C: Name matching (only when matchBy includes name and not already matched by image)
      const cleanNameKey = row.item.trim().toLowerCase();
      if (!duplicateReason && checkName && cleanNameKey) {
        const matchedByName = existingByName.get(cleanNameKey);
        if (matchedByName) {
          matchedExistingDocId = matchedByName.docId || matchedByName.id;
          matchedExistingName = matchedByName.name || matchedByName.productName;
          duplicateReason = 'existing_name';
        } else if (seenSheetNames.has(cleanNameKey)) {
          duplicateReason = 'sheet_name';
          duplicateOfRowNumber = seenSheetNames.get(cleanNameKey);
        }
      }

      // Record this row's image/name as seen for subsequent rows if it wasn't a duplicate itself
      if (!duplicateReason) {
        if (row.imageFingerprint && (row.imageFingerprint.dHash || row.imageFingerprint.exactKey)) {
          seenSheetImages.push({
            rowNumber: row.rowNumber,
            item: row.item,
            fp: row.imageFingerprint
          });
        }
        if (cleanNameKey && !seenSheetNames.has(cleanNameKey)) {
          seenSheetNames.set(cleanNameKey, row.rowNumber);
        }
      }

      return {
        ...row,
        matchedExistingDocId,
        matchedExistingName,
        duplicateReason,
        duplicateOfRowNumber
      };
    });
  };

  // Re-evaluate duplicate flags live whenever existing image index or duplicateMatchBy changes
  useEffect(() => {
    if (!isOpen || rows.length === 0) return;
    let cancelled = false;
    annotateRowsWithDuplicates(rows, existingImageIndex, duplicateMatchBy).then((annotated) => {
      if (!cancelled) {
        setRows(annotated);
      }
    });
    return () => {
      cancelled = true;
    };
    // Intentionally re-run when existingImageIndex or duplicateMatchBy changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingImageIndex, duplicateMatchBy]);

  const stats = useMemo(() => {
    const valid = rows.filter(r => !r.error);
    const invalid = rows.filter(r => Boolean(r.error));
    const duplicates = valid.filter(r => Boolean(r.duplicateReason || r.matchedExistingDocId));
    const imageDuplicates = valid.filter(
      r => r.duplicateReason === 'existing_image' || r.duplicateReason === 'sheet_image'
    );
    const withImages = valid.filter(r => r.images.length > 0);
    const actionable = valid.filter(r => {
      if (!r.selected) return false;
      const isDuplicate = Boolean(r.duplicateReason || r.matchedExistingDocId);
      if (isDuplicate && duplicateMode === 'skip') return false;
      if (r.duplicateOfRowNumber && !r.matchedExistingDocId && duplicateMode === 'update') return false;
      return true;
    });
    return {
      total: rows.length,
      validCount: valid.length,
      invalidCount: invalid.length,
      duplicateCount: duplicates.length,
      imageDuplicateCount: imageDuplicates.length,
      withImagesCount: withImages.length,
      actionableCount: actionable.length
    };
  }, [rows, duplicateMode]);

  if (!isOpen) return null;

  const resetState = () => {
    setFileName('');
    setParseError(null);
    setAttachNotice(null);
    setSheetBundles([]);
    setSelectedSheetKey('__ALL__');
    setRows([]);
    setSummary(null);
    setUploadProgress({ current: 0, total: 0 });
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (bulkImagesInputRef.current) bulkImagesInputRef.current.value = '';
    if (rowImageInputRef.current) rowImageInputRef.current.value = '';
  };

  const handleClose = () => {
    if (isUploading || isParsingFile) return;
    resetState();
    onClose();
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        'Image': '',
        'Item': 'Executive High-Back Mesh Chair',
        'Description': 'Ergonomic breathable mesh back with lumbar support, chrome base, and tilt lock mechanism.',
        'Qty': 15
      },
      {
        'Image': '',
        'Item': '2 Door Storage Cabinet',
        'Description': '18mm pre-laminated walnut finish storage cabinet with adjustable shelves and lock.',
        'Qty': 8
      },
      {
        'Image': '',
        'Item': 'Linear 4-Seater Workstation',
        'Description': '25mm Action TESA HDHMR tabletop with powder-coated metal loop legs and frosted glass partition.',
        'Qty': 4
      }
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 18 },
      { wch: 32 },
      { wch: 56 },
      { wch: 10 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    XLSX.writeFile(wb, 'SRK_Bulk_Products_Template.xlsx');
  };

  const handleExportExisting = () => {
    if (existingProducts.length === 0) return;
    const exportRows = existingProducts.map(p => {
      const imgUrl = p.productImageData && !p.productImageData.startsWith('data:') ? p.productImageData : '';
      const qtySpec = (p.specifications || p.details?.specifications || []).find(
        s => s.label?.trim().toLowerCase() === 'qty' || s.label?.trim().toLowerCase() === 'quantity'
      );
      const qtyVal = (p as any).qty ?? (p as any).quantity ?? qtySpec?.value ?? '';
      return {
        'Image': imgUrl,
        'Item': p.name || p.productName || '',
        'Description': p.description || p.details?.details || p.details?.description || '',
        'Qty': qtyVal
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportRows);
    ws['!cols'] = [
      { wch: 24 },
      { wch: 32 },
      { wch: 56 },
      { wch: 10 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    XLSX.writeFile(wb, `SRK_Products_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const parseWorksheet = (
    sheet: XLSX.WorkSheet,
    sheetName: string,
    sheetIndex: number,
    embeddedImagesByRow: Map<number, string[]>
  ): ParsedSheetBundle => {
    const emptyBundle: ParsedSheetBundle = {
      sheetName,
      sheetIndex,
      rows: [],
      validCount: 0,
      imageCount: 0,
      looksLikeSummary: false
    };

    const sheetRef = sheet['!ref'];
    if (!sheetRef) return emptyBundle;
    const range = XLSX.utils.decode_range(sheetRef);

    const getCellInfo = (r: number, c: number): { text: string; formula?: string } => {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (!cell) return { text: '' };
      const formatted =
        cell.w !== undefined
          ? String(cell.w)
          : cell.v !== undefined && cell.v !== null
          ? String(cell.v)
          : '';
      return {
        text: formatted.trim(),
        formula: typeof cell.f === 'string' ? cell.f : undefined
      };
    };

    // Score candidate header rows in the top 15 rows and pick the strongest header row
    let bestHeaderRowIdx = -1;
    let bestScore = 0;
    let firstNonEmptyRowIdx = -1;
    const maxHeaderScan = Math.min(range.e.r, range.s.r + 15);

    for (let r = range.s.r; r <= maxHeaderScan; r++) {
      let nonEmptyCount = 0;
      let score = 0;
      const seenRoles = new Set<FieldRole>();

      for (let c = range.s.c; c <= range.e.c; c++) {
        const { text } = getCellInfo(r, c);
        if (!text) continue;
        nonEmptyCount += 1;
        const role = classifyHeader(text);
        if (role && !seenRoles.has(role)) {
          seenRoles.add(role);
          // Core 4 fields get stronger weight than generic category/srno
          if (role === 'item' || role === 'item_description' || role === 'description' || role === 'image' || role === 'qty') {
            score += 3;
          } else {
            score += 1;
          }
        }
      }

      if (nonEmptyCount > 0 && firstNonEmptyRowIdx === -1) {
        firstNonEmptyRowIdx = r;
      }

      if (score > bestScore) {
        bestScore = score;
        bestHeaderRowIdx = r;
      }
    }

    const headerRowIdx = bestHeaderRowIdx !== -1 ? bestHeaderRowIdx : firstNonEmptyRowIdx;
    if (headerRowIdx === -1) return emptyBundle;

    // Map each column index to its detected role
    const colRoles = new Map<number, FieldRole>();
    let hasItemCol = false;
    let hasDescCol = false;
    let hasItemDescCol = false;
    let hasImageCol = false;
    let hasQtyCol = false;
    let hasCategoryCol = false;

    for (let c = range.s.c; c <= range.e.c; c++) {
      const { text } = getCellInfo(headerRowIdx, c);
      const role = classifyHeader(text);
      if (role) {
        colRoles.set(c, role);
        if (role === 'item') hasItemCol = true;
        if (role === 'description') hasDescCol = true;
        if (role === 'item_description') hasItemDescCol = true;
        if (role === 'image') hasImageCol = true;
        if (role === 'qty') hasQtyCol = true;
        if (role === 'category') hasCategoryCol = true;
      }
    }

    const looksLikeSummary =
      /summary|overview|dashboard|index|contents|totals?/i.test(sheetName) ||
      (hasCategoryCol && !hasItemCol && !hasDescCol && !hasItemDescCol && !hasImageCol && embeddedImagesByRow.size === 0);

    const parsedRows: ParsedProductRow[] = [];

    for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
      const excelRowNumber = r + 1;
      let itemVal = '';
      let descVal = '';
      let itemDescVal = '';
      let qtyVal = '';
      let imageCellRaw = '';
      let categoryFallback = '';
      const cellImageUrls: string[] = [];
      const fallbackTexts: string[] = [];
      let hasAnyText = false;

      for (let c = range.s.c; c <= range.e.c; c++) {
        const { text, formula } = getCellInfo(r, c);
        const role = colRoles.get(c) || null;

        if (formula && /IMAGE\s*\(/i.test(formula)) {
          cellImageUrls.push(...extractImageUrlsFromCellValue(text, formula));
        }

        if (!text) continue;
        hasAnyText = true;

        if (role === 'item' && !itemVal) {
          itemVal = text;
        } else if (role === 'description' && !descVal) {
          descVal = text;
        } else if (role === 'item_description' && !itemDescVal) {
          itemDescVal = text;
        } else if (role === 'qty' && !qtyVal) {
          qtyVal = text;
        } else if (role === 'image' && !imageCellRaw) {
          imageCellRaw = text;
        } else if (role === 'category' && !categoryFallback) {
          categoryFallback = text;
        } else if (role !== 'srno') {
          fallbackTexts.push(text);
        }
      }

      const embeddedForRow = embeddedImagesByRow.get(excelRowNumber) || [];

      // Skip blank rows
      if (!hasAnyText && embeddedForRow.length === 0 && cellImageUrls.length === 0) {
        continue;
      }

      // Skip summary/total footer rows
      if (isSummaryFooterRow([itemVal, descVal, itemDescVal, categoryFallback, ...fallbackTexts])) {
        continue;
      }

      // Resolve Item & Description intelligently
      if (itemDescVal) {
        if (!itemVal && !descVal) {
          const derived = deriveItemFromDescription(itemDescVal);
          itemVal = derived.item;
          descVal = derived.description;
        } else if (!itemVal) {
          itemVal = itemDescVal;
        } else if (!descVal) {
          descVal = itemDescVal;
        }
      }

      // If only Description was provided without a separate Item column, derive Item cleanly from Description
      if (!itemVal && descVal) {
        const derived = deriveItemFromDescription(descVal);
        itemVal = derived.item;
        descVal = derived.description;
      }

      // If no recognized Item/Description header existed at all, use first non-numeric text column as Item
      if (!itemVal && !hasItemCol && !hasDescCol && !hasItemDescCol) {
        const nonNumericFallback = fallbackTexts.find(t => !/^\d+(\.\d+)?$/.test(t) && !/^https?:\/\//i.test(t));
        if (nonNumericFallback) {
          itemVal = nonNumericFallback;
          const nextDesc = fallbackTexts.find(t => t !== nonNumericFallback && !/^\d+(\.\d+)?$/.test(t));
          if (nextDesc && !descVal) descVal = nextDesc;
        } else if (categoryFallback && !looksLikeSummary) {
          itemVal = categoryFallback;
        }
      }

      // If no Qty header existed, check if there is a trailing pure integer column
      if (!qtyVal && !hasQtyCol) {
        const numericFallback = [...fallbackTexts].reverse().find(t => /^\d+$/.test(t));
        if (numericFallback) qtyVal = numericFallback;
      }

      const parsedUrlsFromCell = extractImageUrlsFromCellValue(imageCellRaw);
      const imageFileHint =
        imageCellRaw && parsedUrlsFromCell.length === 0 && !imageCellRaw.startsWith('data:')
          ? imageCellRaw
          : undefined;

      const combinedImages = Array.from(
        new Set([...embeddedForRow, ...parsedUrlsFromCell, ...cellImageUrls].filter(Boolean))
      );

      const cleanItem = itemVal.trim();
      const error = !cleanItem ? 'Missing Item' : undefined;

      parsedRows.push({
        rowKey: `${sheetIndex}_${excelRowNumber}`,
        sheetName,
        rowNumber: excelRowNumber,
        selected: !error,
        item: cleanItem,
        description: descVal.trim(),
        qty: qtyVal.trim(),
        images: combinedImages,
        imageFileHint,
        error
      });
    }

    const validCount = parsedRows.filter(r => !r.error).length;
    const imageCount = parsedRows.filter(r => r.images.length > 0).length;

    return {
      sheetName,
      sheetIndex,
      rows: parsedRows,
      validCount,
      imageCount,
      looksLikeSummary
    };
  };

  const applySheetSelection = async (bundles: ParsedSheetBundle[], key: string) => {
    setSelectedSheetKey(key);
    let nextRows: ParsedProductRow[] = [];
    if (key === '__ALL__') {
      // Combine all non-summary product sheets (or all sheets if none were flagged as non-summary)
      const productBundles = bundles.filter(b => !b.looksLikeSummary && b.rows.length > 0);
      const source = productBundles.length > 0 ? productBundles : bundles;
      nextRows = source.flatMap(b => b.rows);
    } else {
      const idx = parseInt(key, 10);
      const match = bundles.find(b => b.sheetIndex === idx);
      nextRows = match ? match.rows : [];
    }
    const annotated = await annotateRowsWithDuplicates(nextRows, existingImageIndex, duplicateMatchBy);
    setRows(annotated);
  };

  const processExcelFile = async (file: File) => {
    setParseError(null);
    setAttachNotice(null);
    setSummary(null);
    setFileName(file.name);
    setIsParsingFile(true);

    try {
      const buffer = await file.arrayBuffer();

      // 1. Extract embedded images for ALL worksheets in the workbook
      const imagesBySheet = await extractAllSheetsExcelImages(buffer);

      // 2. Parse ALL worksheets
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        setParseError('The uploaded Excel file contains no worksheets.');
        setSheetBundles([]);
        setRows([]);
        return;
      }

      const bundles: ParsedSheetBundle[] = workbook.SheetNames.map((name, idx) => {
        const sheet = workbook.Sheets[name];
        const sheetImgs = imagesBySheet.get(idx) || new Map<number, string[]>();
        return parseWorksheet(sheet, name, idx, sheetImgs);
      });

      const nonEmptyBundles = bundles.filter(b => b.rows.length > 0);
      if (nonEmptyBundles.length === 0) {
        setParseError('No product rows found in the uploaded file. Expected columns: Image, Item, Description, Qty.');
        setSheetBundles([]);
        setRows([]);
        return;
      }

      setSheetBundles(nonEmptyBundles);

      // Auto-select all product sheets (skipping summary sheets) when multiple sheets exist, else the single sheet
      const productBundles = nonEmptyBundles.filter(b => !b.looksLikeSummary && b.validCount > 0);
      if (productBundles.length > 1) {
        await applySheetSelection(nonEmptyBundles, '__ALL__');
      } else if (productBundles.length === 1) {
        await applySheetSelection(nonEmptyBundles, String(productBundles[0].sheetIndex));
      } else {
        await applySheetSelection(nonEmptyBundles, String(nonEmptyBundles[0].sheetIndex));
      }
    } catch (err: any) {
      console.error('Error parsing Excel file:', err);
      setParseError(err?.message || 'Could not read the Excel file. Please ensure it is a valid .xlsx, .xls, or .csv file.');
      setSheetBundles([]);
      setRows([]);
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processExcelFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processExcelFile(file);
    }
  };

  const handleRowImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const targetRowKey = activeRowKeyForImageRef.current;
    if (!files || files.length === 0 || !targetRowKey) return;

    try {
      const compressedList: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const dataUrl = await compressImageFile(files[i], 900, 0.8);
        if (dataUrl) compressedList.push(dataUrl);
      }
      if (compressedList.length > 0) {
        const nextRows = rows.map(r =>
          r.rowKey === targetRowKey
            ? { ...r, images: Array.from(new Set([...compressedList, ...r.images])), imageFingerprint: undefined }
            : r
        );
        const annotated = await annotateRowsWithDuplicates(nextRows, existingImageIndex, duplicateMatchBy);
        setRows(annotated);
      }
    } catch (err) {
      console.error('Failed to attach image to row:', err);
    } finally {
      e.target.value = '';
      activeRowKeyForImageRef.current = null;
    }
  };

  const handleBulkAttachImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || rows.length === 0) return;

    setAttachNotice(null);
    let matchedCount = 0;

    try {
      const fileEntries: { token: string; rawName: string; dataUrl: string }[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const dataUrl = await compressImageFile(f, 900, 0.8);
        if (dataUrl) {
          fileEntries.push({
            token: normalizeMatchToken(f.name),
            rawName: f.name.toLowerCase(),
            dataUrl
          });
        }
      }

      const nextRows = rows.map(row => {
        if (row.error) return row;
        const nameTok = normalizeMatchToken(row.item);
        const hintTok = row.imageFileHint ? normalizeMatchToken(row.imageFileHint) : '';
        const hintRaw = (row.imageFileHint || '').toLowerCase();

        const matchedImgs: string[] = [];
        for (const f of fileEntries) {
          const isMatch =
            (hintRaw && f.rawName === hintRaw) ||
            (hintTok && f.token === hintTok) ||
            (nameTok && nameTok.length >= 3 && (f.token === nameTok || f.token.includes(nameTok) || nameTok.includes(f.token)));
          if (isMatch) {
            matchedImgs.push(f.dataUrl);
          }
        }

        if (matchedImgs.length > 0) {
          matchedCount += 1;
          return {
            ...row,
            images: Array.from(new Set([...matchedImgs, ...row.images])),
            imageFingerprint: undefined
          };
        }
        return row;
      });

      const annotated = await annotateRowsWithDuplicates(nextRows, existingImageIndex, duplicateMatchBy);
      setRows(annotated);

      setAttachNotice(
        matchedCount > 0
          ? `Matched and attached photos to ${matchedCount} item row(s) by filename.`
          : 'No filenames matched item names. Click any photo cell in the table to attach images directly.'
      );
    } catch (err) {
      console.error('Error attaching bulk images:', err);
    } finally {
      e.target.value = '';
    }
  };

  const clearRowImages = async (rowKey: string) => {
    const nextRows = rows.map(r => (r.rowKey === rowKey ? { ...r, images: [], imageFingerprint: null } : r));
    const annotated = await annotateRowsWithDuplicates(nextRows, existingImageIndex, duplicateMatchBy);
    setRows(annotated);
  };

  const updateRowField = (rowKey: string, field: 'item' | 'description' | 'qty', value: string) => {
    setRows(prev =>
      prev.map(r => {
        if (r.rowKey !== rowKey) return r;
        const updated = { ...r, [field]: value };
        if (field === 'item') {
          const clean = value.trim();
          updated.error = !clean ? 'Missing Item' : undefined;
          updated.selected = Boolean(clean);
          if (duplicateMatchBy === 'name' || duplicateMatchBy === 'image_or_name') {
            const matchedExisting = clean ? existingByName.get(clean.toLowerCase()) : undefined;
            if (updated.duplicateReason !== 'existing_image' && updated.duplicateReason !== 'sheet_image') {
              updated.matchedExistingDocId = matchedExisting?.docId || matchedExisting?.id;
              updated.matchedExistingName = matchedExisting?.name || matchedExisting?.productName;
              updated.duplicateReason = matchedExisting ? 'existing_name' : undefined;
            }
          }
        }
        return updated;
      })
    );
  };

  const toggleRowSelection = (rowKey: string) => {
    setRows(prev =>
      prev.map(r => (r.rowKey === rowKey && !r.error ? { ...r, selected: !r.selected } : r))
    );
  };

  const toggleSelectAll = () => {
    const validRows = rows.filter(r => !r.error);
    const allSelected = validRows.length > 0 && validRows.every(r => r.selected);
    setRows(prev => prev.map(r => (r.error ? r : { ...r, selected: !allSelected })));
  };

  const removeRow = async (rowKey: string) => {
    const nextRows = rows.filter(r => r.rowKey !== rowKey);
    const annotated = await annotateRowsWithDuplicates(nextRows, existingImageIndex, duplicateMatchBy);
    setRows(annotated);
  };

  const resolvedTargetCategory =
    targetCategory === '__custom__'
      ? (customCategoryInput.trim() || 'Ready to Ship')
      : (targetCategory || 'Ready to Ship');

  const handleBulkUpload = async () => {
    const selectedRows = rows.filter(r => !r.error && r.selected);
    if (selectedRows.length === 0) return;

    setIsUploading(true);
    setSummary(null);
    setUploadProgress({ current: 0, total: selectedRows.length });

    let added = 0;
    let updated = 0;
    let skipped = 0;
    let withImages = 0;
    const failed: { rowNumber: number; name: string; reason: string }[] = [];

    try {
      // Skip redundant re-hashing when adding all rows as new; otherwise ensure duplicate flags are up to date
      const toProcess =
        duplicateMode === 'add_new'
          ? selectedRows
          : await annotateRowsWithDuplicates(selectedRows, existingImageIndex, duplicateMatchBy);
      setUploadProgress({ current: 0, total: toProcess.length });

      const BATCH_SIZE = 5;
      let completed = 0;

      for (let i = 0; i < toProcess.length; i += BATCH_SIZE) {
        const chunk = toProcess.slice(i, i + BATCH_SIZE);

        await Promise.all(
          chunk.map(async (row) => {
            try {
              const isDuplicate = Boolean(row.duplicateReason || row.matchedExistingDocId);
              if (isDuplicate && duplicateMode === 'skip') {
                skipped += 1;
                return;
              }
              // If update mode is selected and row is a duplicate of another row in the same sheet (no existing catalog doc), skip it
              if (row.duplicateOfRowNumber && !row.matchedExistingDocId && duplicateMode === 'update') {
                skipped += 1;
                return;
              }

              const validImages = row.images.filter(Boolean);
              const primaryImage = validImages[0] || undefined;
              const qtyClean = row.qty.trim();
              const qtyNum = parseInt(qtyClean.replace(/[^0-9]/g, ''), 10);
              const specifications: ProductSpecification[] = qtyClean
                ? [{ label: 'Qty', value: qtyClean }]
                : [];

              const productPayload: any = {
                name: row.item,
                productName: row.item,
                category: resolvedTargetCategory,
                price: '0',
                vendorId: '',
                vendorName: '',
                description: row.description,
                specification: row.description,
                specifications,
                ...(Number.isFinite(qtyNum) ? { qty: qtyNum } : {}),
                ...(qtyClean ? { quantity: qtyClean } : {}),
                variants: [],
                hasVariants: false,
                ...(customizedProjectId ? { customizedProjectId, customizedProjectName: projectContextName || 'Customized Project' } : {}),
                ...(row.imageFingerprint?.dHash ? { imageHash: row.imageFingerprint.dHash } : {}),
                ...(primaryImage
                  ? {
                      productImageName: `${row.item.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.jpg`,
                      productImageData: primaryImage,
                      images: validImages
                    }
                  : {}),
                details: {
                  productName: row.item,
                  category: resolvedTargetCategory,
                  totalUnitPrice: '0',
                  perUnitPrice: '',
                  measuringMetric: 'pcs',
                  details: row.description,
                  description: row.description,
                  specification: row.description,
                  specifications,
                  ...(qtyClean ? { qty: qtyClean } : {}),
                  vendorId: '',
                  vendorName: '',
                  ...(validImages.length > 0 ? { images: validImages } : {})
                }
              };

              if (row.matchedExistingDocId && duplicateMode === 'update') {
                await updateProductData(row.matchedExistingDocId, productPayload);
                updated += 1;
                if (validImages.length > 0) withImages += 1;
              } else {
                await saveProduct(productPayload);
                added += 1;
                if (validImages.length > 0) withImages += 1;
              }
            } catch (err: any) {
              failed.push({
                rowNumber: row.rowNumber,
                name: row.item,
                reason: err?.message || 'Failed to save product'
              });
            } finally {
              completed += 1;
              setUploadProgress({ current: completed, total: toProcess.length });
            }
          })
        );
      }

      if (added > 0 || updated > 0) {
        onUploaded?.();
      }
    } catch (outerErr: any) {
      failed.push({
        rowNumber: 0,
        name: 'Bulk Upload',
        reason: outerErr?.message || 'Unexpected upload error'
      });
    } finally {
      setSummary({ added, updated, skipped, withImages, failed });
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[90vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 tracking-tight">Bulk Upload Products via Excel</h3>
              <p className="text-xs text-slate-500 font-medium">
                Imports only <strong className="text-slate-700">Image</strong>, <strong className="text-slate-700">Item</strong>, <strong className="text-slate-700">Description</strong>, and <strong className="text-slate-700">Qty</strong> (supports embedded Excel pictures &amp; multiple sheets)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUploading || isParsingFile}
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={bulkImagesInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleBulkAttachImages}
          className="hidden"
        />
        <input
          ref={rowImageInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleRowImageSelect}
          className="hidden"
        />

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* Template & Export Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-indigo-50/60 border border-indigo-100 rounded-xl p-4">
            <div>
              <p className="text-sm font-bold text-slate-800">4-Column Format: Image, Item, Description, Qty</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Paste or insert product photos directly inside Excel rows (floating or Place-in-Cell), or add image URLs.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample Excel
              </button>
              {existingProducts.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportExisting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Export Current ({existingProducts.length})
                </button>
              )}
            </div>
          </div>

          {/* Destination Category Selector (Defaults to Ready to Ship) */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-black text-emerald-950 uppercase tracking-wider">
                Upload Destination Category
              </p>
              <p className="text-xs text-emerald-800/90 mt-0.5">
                All uploaded products will be saved into <strong className="font-bold">&quot;{resolvedTargetCategory}&quot;</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={targetCategory}
                onChange={(e) => setTargetCategory(e.target.value)}
                disabled={isUploading}
                className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
              >
                {ALL_CATEGORY_OPTIONS.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="__custom__">+ Custom Category...</option>
              </select>

              {targetCategory === '__custom__' && (
                <input
                  type="text"
                  value={customCategoryInput}
                  onChange={(e) => setCustomCategoryInput(e.target.value)}
                  disabled={isUploading}
                  placeholder="Enter category name..."
                  className="px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 w-44"
                />
              )}
            </div>
          </div>

          {/* Completion Summary */}
          {summary && (
            <div className={`rounded-xl border p-4 ${summary.failed.length > 0 ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
              <div className="flex items-start gap-3">
                {summary.failed.length > 0 ? (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1">
                  <h4 className="text-sm font-bold text-slate-900">
                    Bulk Upload Complete
                  </h4>
                  <div className="flex flex-wrap gap-3 mt-2 text-xs font-semibold">
                    <span className="px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800">
                      Added: {summary.added}
                    </span>
                    {summary.updated > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-indigo-100 text-indigo-800">
                        Updated: {summary.updated}
                      </span>
                    )}
                    {summary.withImages > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-800">
                        With Images: {summary.withImages}
                      </span>
                    )}
                    {summary.skipped > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-slate-200 text-slate-700">
                        Skipped: {summary.skipped}
                      </span>
                    )}
                    {summary.failed.length > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-rose-100 text-rose-800">
                        Failed: {summary.failed.length}
                      </span>
                    )}
                  </div>
                  {summary.failed.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-rose-700">
                      {summary.failed.slice(0, 5).map((f, idx) => (
                        <li key={`${f.rowNumber}_${idx}`}>
                          Row {f.rowNumber} ({f.name}): {f.reason}
                        </li>
                      ))}
                      {summary.failed.length > 5 && (
                        <li>...and {summary.failed.length - 5} more errors</li>
                      )}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Parsing Spinner */}
          {isParsingFile ? (
            <div className="border-2 border-dashed border-indigo-200 bg-indigo-50/40 rounded-2xl p-12 text-center">
              <Loader2 className="w-9 h-9 animate-spin text-indigo-600 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-800">Reading Excel sheets &amp; extracting embedded images...</p>
              <p className="text-xs text-slate-500 mt-1">This takes just a moment depending on the number of images.</p>
            </div>
          ) : rows.length === 0 ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50/70'
                  : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50/70'
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <Upload className="w-7 h-7" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Click to select an Excel file or drag &amp; drop it here
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Supports <span className="font-semibold text-slate-700">.xlsx</span> (with embedded images), <span className="font-semibold text-slate-700">.xls</span>, and <span className="font-semibold text-slate-700">.csv</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-3 max-w-xl mx-auto">
                Reads only 4 fields: <strong>Image</strong>, <strong>Item</strong>, <strong>Description</strong>, and <strong>Qty</strong>
              </p>
            </div>
          ) : (
            <>
              {/* File Info & Import Settings */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 truncate">{fileName}</p>
                    <p className="text-xs text-slate-500">
                      {stats.total} rows · <span className="text-emerald-700 font-semibold">{stats.validCount} valid</span>
                      {' · '}
                      <span className="text-indigo-700 font-semibold">{stats.withImagesCount} with images</span>
                      {stats.duplicateCount > 0 && (
                        <>
                          {' · '}
                          <span className="text-amber-700 font-semibold">
                            {stats.duplicateCount} duplicate{stats.duplicateCount === 1 ? '' : 's'}
                            {stats.imageDuplicateCount > 0 ? ` (${stats.imageDuplicateCount} by image)` : ''}
                          </span>
                        </>
                      )}
                      {isIndexingImages && (
                        <> · <span className="text-slate-400">scanning catalog images...</span></>
                      )}
                      {stats.invalidCount > 0 && (
                        <> · <span className="text-rose-600 font-semibold">{stats.invalidCount} invalid</span></>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {sheetBundles.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] font-bold text-slate-500 uppercase whitespace-nowrap">Sheet:</label>
                      <select
                        value={selectedSheetKey}
                        onChange={(e) => { void applySheetSelection(sheetBundles, e.target.value); }}
                        disabled={isUploading}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[200px]"
                      >
                        <option value="__ALL__">
                          All Product Sheets ({sheetBundles.filter(b => !b.looksLikeSummary).reduce((acc, b) => acc + b.rows.length, 0) || sheetBundles.reduce((acc, b) => acc + b.rows.length, 0)} rows)
                        </option>
                        {sheetBundles.map(b => (
                          <option key={b.sheetIndex} value={String(b.sheetIndex)}>
                            {b.sheetName} ({b.rows.length} rows{b.imageCount > 0 ? ` · ${b.imageCount} imgs` : ''})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold text-slate-500 uppercase whitespace-nowrap">Match By:</label>
                    <select
                      value={duplicateMatchBy}
                      onChange={(e) => setDuplicateMatchBy(e.target.value as DuplicateMatchBy)}
                      disabled={isUploading}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="image">Image (Default)</option>
                      <option value="image_or_name">Image or Name</option>
                      <option value="name">Item Name</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold text-slate-500 uppercase whitespace-nowrap">If Duplicate:</label>
                    <select
                      value={duplicateMode}
                      onChange={(e) => setDuplicateMode(e.target.value as DuplicateMode)}
                      disabled={isUploading}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="skip">Skip Duplicate</option>
                      <option value="update">Update Existing</option>
                      <option value="add_new">Add as New</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => bulkImagesInputRef.current?.click()}
                    title="Select multiple photo files to auto-match to rows by Item name"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs font-bold text-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    Attach Photos
                  </button>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Change File
                  </button>
                </div>
              </div>

              {attachNotice && (
                <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
                  <span>{attachNotice}</span>
                  <button
                    type="button"
                    onClick={() => setAttachNotice(null)}
                    className="text-indigo-500 hover:text-indigo-800 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Upload Progress Bar */}
              {isUploading && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-indigo-900">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      Uploading products &amp; images to catalog...
                    </span>
                    <span>
                      {uploadProgress.current} / {uploadProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-indigo-200/70 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-200"
                      style={{
                        width: `${uploadProgress.total > 0 ? Math.round((uploadProgress.current / uploadProgress.total) * 100) : 0}%`
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Preview Table: ONLY Image, Item, Description, Qty */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-[380px]">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2.5 w-10">
                          <input
                            type="checkbox"
                            checked={stats.validCount > 0 && rows.filter(r => !r.error).every(r => r.selected)}
                            onChange={toggleSelectAll}
                            disabled={isUploading}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase w-16">Row</th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase w-20">Image</th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase min-w-[200px]">Item</th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase min-w-[260px]">Description</th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase w-24">Qty</th>
                        <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase w-28">Status</th>
                        <th className="px-3 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {rows.map(row => {
                        const isDuplicate = Boolean(row.duplicateReason || row.matchedExistingDocId);
                        const willSkip = Boolean(
                          (isDuplicate && duplicateMode === 'skip') ||
                          (row.duplicateOfRowNumber && !row.matchedExistingDocId && duplicateMode === 'update')
                        );
                        const willUpdate = Boolean(row.matchedExistingDocId && duplicateMode === 'update');
                        const coverImg = row.images[0];
                        const dupLabel =
                          row.duplicateReason === 'existing_image'
                            ? 'Dup Image'
                            : row.duplicateReason === 'sheet_image'
                            ? `Dup Img (R${row.duplicateOfRowNumber})`
                            : row.duplicateReason === 'sheet_name'
                            ? `Dup Name (R${row.duplicateOfRowNumber})`
                            : 'Exists';
                        const dupTooltip =
                          row.duplicateReason === 'existing_image'
                            ? `Same product image already exists in catalog: ${row.matchedExistingName || 'Existing product'}`
                            : row.duplicateReason === 'sheet_image'
                            ? `Same product image as Row ${row.duplicateOfRowNumber} (${row.matchedExistingName || 'earlier row'}) in this Excel`
                            : row.duplicateReason === 'existing_name'
                            ? `Matches existing product name: ${row.matchedExistingName || row.item}`
                            : row.duplicateReason === 'sheet_name'
                            ? `Duplicate item name of Row ${row.duplicateOfRowNumber} in this Excel`
                            : undefined;
                        return (
                          <tr
                            key={row.rowKey}
                            className={`${row.error ? 'bg-rose-50/60' : !row.selected || willSkip ? 'bg-slate-50/60 opacity-65' : 'hover:bg-slate-50'}`}
                          >
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                disabled={Boolean(row.error) || isUploading}
                                onChange={() => toggleRowSelection(row.rowKey)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-40"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-slate-400 font-mono">
                              <div>{row.rowNumber}</div>
                              {sheetBundles.length > 1 && selectedSheetKey === '__ALL__' && (
                                <div className="text-[10px] text-slate-400 truncate max-w-[72px]" title={row.sheetName}>
                                  {row.sheetName}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="relative group w-12 h-12">
                                <button
                                  type="button"
                                  disabled={isUploading}
                                  onClick={() => {
                                    activeRowKeyForImageRef.current = row.rowKey;
                                    rowImageInputRef.current?.click();
                                  }}
                                  title={coverImg ? 'Click to add/replace image' : 'Click to attach product image'}
                                  className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center hover:border-indigo-400 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {coverImg ? (
                                    <img
                                      src={coverImg}
                                      alt={row.item || `Row ${row.rowNumber}`}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <ImagePlus className="w-4 h-4 text-slate-400 group-hover:text-indigo-500" />
                                  )}
                                </button>
                                {row.images.length > 1 && (
                                  <span className="absolute -bottom-1 -right-1 px-1 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold leading-none shadow-sm">
                                    +{row.images.length - 1}
                                  </span>
                                )}
                                {coverImg && !isUploading && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      clearRowImages(row.rowKey);
                                    }}
                                    title="Remove image"
                                    className="hidden group-hover:flex absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white items-center justify-center shadow-sm cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="text"
                                value={row.item}
                                disabled={isUploading}
                                placeholder="Enter item name..."
                                onChange={(e) => updateRowField(row.rowKey, 'item', e.target.value)}
                                className={`w-full px-2 py-1 rounded-md text-xs font-semibold border focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                                  row.error
                                    ? 'border-rose-300 bg-white text-rose-700 placeholder:text-rose-400'
                                    : 'border-transparent hover:border-slate-200 focus:border-indigo-300 bg-transparent focus:bg-white text-slate-800'
                                }`}
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="text"
                                value={row.description}
                                disabled={isUploading}
                                placeholder="Description..."
                                onChange={(e) => updateRowField(row.rowKey, 'description', e.target.value)}
                                className="w-full px-2 py-1 rounded-md text-xs border border-transparent hover:border-slate-200 focus:border-indigo-300 bg-transparent focus:bg-white text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="text"
                                value={row.qty}
                                disabled={isUploading}
                                placeholder="-"
                                onChange={(e) => updateRowField(row.rowKey, 'qty', e.target.value)}
                                className="w-20 px-2 py-1 rounded-md text-xs font-bold border border-transparent hover:border-slate-200 focus:border-indigo-300 bg-transparent focus:bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {row.error ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[10px]">
                                  <AlertTriangle className="w-3 h-3" />
                                  {row.error}
                                </span>
                              ) : willSkip ? (
                                <span
                                  title={dupTooltip}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold text-[10px]"
                                >
                                  {dupLabel} · Skip
                                </span>
                              ) : willUpdate ? (
                                <span
                                  title={dupTooltip}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold text-[10px]"
                                >
                                  {dupLabel} · Update
                                </span>
                              ) : isDuplicate ? (
                                <span
                                  title={dupTooltip}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]"
                                >
                                  {dupLabel} · Add New
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                  <Check className="w-3 h-3" />
                                  New
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={isUploading}
                                onClick={() => removeRow(row.rowKey)}
                                title="Remove row"
                                className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {parseError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3.5 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 font-medium">
            {rows.length > 0 && !summary && (
              <span>
                Ready to import <strong className="text-slate-800">{stats.actionableCount}</strong> product(s)
                {stats.withImagesCount > 0 && (
                  <> (<strong className="text-emerald-700">{stats.withImagesCount}</strong> with images)</>
                )}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {summary && (
              <button
                type="button"
                onClick={resetState}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
              >
                Upload Another File
              </button>
            )}
            <button
              type="button"
              disabled={isUploading || isParsingFile}
              onClick={handleClose}
              className="px-4 py-2 rounded-lg text-slate-700 hover:bg-slate-200/80 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {summary ? 'Done' : 'Cancel'}
            </button>
            {!summary && (
              <button
                type="button"
                disabled={isUploading || isParsingFile || stats.actionableCount === 0}
                onClick={handleBulkUpload}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Uploading ({uploadProgress.current}/{uploadProgress.total})...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Upload {stats.actionableCount > 0 ? `${stats.actionableCount} Product${stats.actionableCount === 1 ? '' : 's'}` : 'Products'}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
