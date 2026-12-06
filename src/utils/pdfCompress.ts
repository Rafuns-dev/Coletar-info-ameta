import {
  decodePDFRawStream,
  EncryptedPDFError,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import { MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH } from '../shared/schema.ts';

export const MAX_PDF_RASTER_PAGES = 40;
export const MAX_PDF_EMBEDDED_IMAGE_DIMENSION = 1400;
export const MIN_PDF_IMAGE_RECOMPRESS_BYTES = 20 * 1024;

export const PDF_IMAGE_RECOMPRESSION_QUALITIES = [0.75, 0.6, 0.5, 0.4] as const;

export interface PdfImageRecompressionTier {
  maxDimension: number;
  quality: number;
  flattenSMask: boolean;
}

export const PDF_IMAGE_RECOMPRESSION_TIERS: readonly PdfImageRecompressionTier[] = [
  { maxDimension: 1400, quality: 0.75, flattenSMask: false },
  { maxDimension: 1400, quality: 0.6, flattenSMask: false },
  { maxDimension: 1400, quality: 0.5, flattenSMask: false },
  { maxDimension: 1400, quality: 0.4, flattenSMask: false },
  { maxDimension: 1024, quality: 0.45, flattenSMask: false },
  { maxDimension: 800, quality: 0.38, flattenSMask: false },
  { maxDimension: 720, quality: 0.32, flattenSMask: true },
] as const;

export interface PdfRasterLevel {
  dpi: number;
  quality: number;
  grayscale: boolean;
}

export const PDF_RASTERIZATION_LEVELS: readonly PdfRasterLevel[] = [
  { dpi: 130, quality: 0.7, grayscale: false },
  { dpi: 110, quality: 0.6, grayscale: false },
  { dpi: 96, quality: 0.5, grayscale: false },
  { dpi: 80, quality: 0.4, grayscale: false },
  { dpi: 80, quality: 0.4, grayscale: true },
  { dpi: 72, quality: 0.35, grayscale: true },
  { dpi: 60, quality: 0.3, grayscale: true },
  { dpi: 50, quality: 0.25, grayscale: true },
] as const;

export type PdfCompressionStage = 0 | 1 | 2 | 3;

export interface PdfCompressionSummary {
  originalBytes: number;
  finalBytes: number;
  usedStage: PdfCompressionStage;
  usedRasterization: boolean;
}

export interface PdfCompressionResult extends PdfCompressionSummary {
  bytes: Uint8Array;
  wasCompressed: boolean;
}

export function estimateBase64Length(rawBytes: number): number {
  if (!Number.isFinite(rawBytes) || rawBytes <= 0) return 0;
  return 4 * Math.ceil(rawBytes / 3);
}

export function maxRawBytesForBase64Limit(maxBase64Length: number): number {
  if (!Number.isFinite(maxBase64Length) || maxBase64Length <= 0) return 0;
  return Math.floor(maxBase64Length / 4) * 3;
}

export function resolveEffectivePdfTargetBytes(
  targetBytes: number,
  maxBase64Length: number = MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH
): number {
  if (!Number.isFinite(targetBytes) || targetBytes <= 0) return 0;
  if (!Number.isFinite(maxBase64Length) || maxBase64Length <= 0) {
    return Math.floor(targetBytes);
  }
  return Math.min(Math.floor(targetBytes), maxRawBytesForBase64Limit(maxBase64Length));
}

export function fitsPdfLimits(
  byteLength: number,
  targetBytes: number,
  maxBase64Length: number = MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH
): boolean {
  if (!Number.isFinite(byteLength) || byteLength <= 0) return false;
  const effectiveTarget = resolveEffectivePdfTargetBytes(targetBytes, maxBase64Length);
  return byteLength <= effectiveTarget && estimateBase64Length(byteLength) <= maxBase64Length;
}

export function needsPdfCompression(
  byteLength: number,
  targetBytes: number,
  maxBase64Length: number = MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH
): boolean {
  if (!Number.isFinite(byteLength) || byteLength <= 0) return false;
  return !fitsPdfLimits(byteLength, targetBytes, maxBase64Length);
}

export function planPdfCompressionStages(
  byteLength: number,
  targetBytes: number,
  maxBase64Length: number = MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH
): readonly PdfCompressionStage[] {
  if (!needsPdfCompression(byteLength, targetBytes, maxBase64Length)) {
    return [0];
  }
  return [1, 2, 3];
}

function formatBytesFallback(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export function formatPdfCompressionToast(
  summary: Pick<PdfCompressionSummary, 'originalBytes' | 'finalBytes' | 'usedRasterization'>,
  formatBytes: (bytes: number) => string = formatBytesFallback
): string {
  const base = `PDF comprimido de ${formatBytes(summary.originalBytes)} para ${formatBytes(summary.finalBytes)}`;
  return summary.usedRasterization
    ? `${base} (as páginas foram convertidas em imagem e o texto deixou de ser selecionável)`
    : base;
}

function yieldToBrowserFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function normalizePdfError(error: unknown): Error {
  if (error instanceof EncryptedPDFError) {
    return new Error(
      'Este PDF está protegido por senha. Remova a proteção por senha do arquivo antes de enviar.'
    );
  }
  const name = error instanceof Error ? error.name : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const lower = `${name} ${msg}`.toLowerCase();

  if (lower.includes('password') || lower.includes('encrypted') || lower.includes('criptograf')) {
    return new Error(
      'Este PDF está protegido por senha. Remova a proteção por senha do arquivo antes de enviar.'
    );
  }

  if (
    lower.includes('invalidpdf') ||
    lower.includes('failed to parse pdf') ||
    lower.includes('no pdf header') ||
    lower.includes('unexpected end') ||
    lower.includes('corrupt') ||
    lower.includes('formaterror')
  ) {
    return new Error(
      'Não foi possível ler este PDF. Verifique se o arquivo não está corrompido ou inválido.'
    );
  }

  if (error instanceof Error) {
    return error;
  }
  return new Error('Não foi possível processar o arquivo PDF.');
}

function stripUnnecessaryMetadata(pdfDoc: PDFDocument): void {
  try {
    delete pdfDoc.context.trailerInfo.Info;
  } catch {
    // ignore
  }

  const catalog = pdfDoc.catalog;
  catalog.delete(PDFName.of('Metadata'));
  catalog.delete(PDFName.of('AF'));
  catalog.delete(PDFName.of('PieceInfo'));
  catalog.delete(PDFName.of('PageLabels'));
  catalog.delete(PDFName.of('StructTreeRoot'));
  catalog.delete(PDFName.of('MarkInfo'));
  catalog.delete(PDFName.of('OutputIntents'));
  catalog.delete(PDFName.of('SpiderInfo'));

  const names = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names) {
    names.delete(PDFName.of('EmbeddedFiles'));
    if (names.keys().length === 0) {
      catalog.delete(PDFName.of('Names'));
    }
  }

  for (const page of pdfDoc.getPages()) {
    page.node.delete(PDFName.of('Thumb'));
    page.node.delete(PDFName.of('PieceInfo'));
    page.node.delete(PDFName.of('Metadata'));
    page.node.delete(PDFName.of('StructParents'));
  }
}

function hashBytesFnv1a(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function serializeDictSignature(dict: PDFDict): string {
  const parts: string[] = [];
  const entries = dict.entries();
  entries.sort(([ka], [kb]) => ka.asString().localeCompare(kb.asString()));
  for (const [k, v] of entries) {
    parts.push(`${k.asString()}=${v.toString()}`);
  }
  return parts.join(';');
}

function replaceRefsInObject(obj: PDFObject, replacements: Map<string, PDFRef>): void {
  if (obj instanceof PDFDict) {
    for (const [key, val] of obj.entries()) {
      if (val instanceof PDFRef) {
        const canonical = replacements.get(val.toString());
        if (canonical) {
          obj.set(key, canonical);
        }
      } else if (val instanceof PDFDict || val instanceof PDFArray) {
        replaceRefsInObject(val, replacements);
      }
    }
    return;
  }
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const val = obj.get(i);
      if (val instanceof PDFRef) {
        const canonical = replacements.get(val.toString());
        if (canonical) {
          obj.set(i, canonical);
        }
      } else if (val instanceof PDFDict || val instanceof PDFArray) {
        replaceRefsInObject(val, replacements);
      }
    }
  }
}

export function deduplicatePdfStreams(pdfDoc: PDFDocument): number {
  const objects = pdfDoc.context.enumerateIndirectObjects();
  const buckets = new Map<string, Array<{ ref: PDFRef; stream: PDFRawStream; sig: string }>>();
  const replacements = new Map<string, PDFRef>();

  for (const [ref, obj] of objects) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.contents.byteLength < 512) continue;

    const objType = obj.dict.lookup(PDFName.of('Type'));
    if (objType === PDFName.of('XRef') || objType === PDFName.of('ObjStm')) continue;

    const sig = serializeDictSignature(obj.dict);
    const key = `${obj.contents.byteLength}:${hashBytesFnv1a(obj.contents)}`;
    const bucket = buckets.get(key);

    if (!bucket) {
      buckets.set(key, [{ ref, stream: obj, sig }]);
      continue;
    }

    const match = bucket.find(
      (entry) => entry.sig === sig && bytesEqual(entry.stream.contents, obj.contents)
    );
    if (match) {
      replacements.set(ref.toString(), match.ref);
    } else {
      bucket.push({ ref, stream: obj, sig });
    }
  }

  if (replacements.size === 0) {
    return 0;
  }

  for (const [ref, obj] of objects) {
    if (replacements.has(ref.toString())) continue;
    if (obj instanceof PDFRawStream) {
      replaceRefsInObject(obj.dict, replacements);
    } else if (obj instanceof PDFDict || obj instanceof PDFArray) {
      replaceRefsInObject(obj, replacements);
    }
  }

  for (const [ref] of objects) {
    if (replacements.has(ref.toString())) {
      pdfDoc.context.delete(ref);
    }
  }

  return replacements.size;
}

async function deflateZlib(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    const writePromise = writer
      .write(new Uint8Array(bytes))
      .then(() => writer.close());
    const responsePromise = new Response(cs.readable).arrayBuffer();
    const [, buffer] = await Promise.all([writePromise, responsePromise]);
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

async function deflateUncompressedStreams(pdfDoc: PDFDocument): Promise<void> {
  if (typeof CompressionStream === 'undefined') return;
  const objects = pdfDoc.context.enumerateIndirectObjects();

  for (const [ref, obj] of objects) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.has(PDFName.of('Filter'))) continue;
    if (obj.contents.byteLength <= 128) continue;

    const objType = obj.dict.lookup(PDFName.of('Type'));
    if (objType === PDFName.of('XRef') || objType === PDFName.of('ObjStm')) continue;

    const deflated = await deflateZlib(obj.contents);
    if (!deflated || deflated.byteLength >= obj.contents.byteLength) continue;

    const newDict = obj.dict.clone(pdfDoc.context);
    newDict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    newDict.delete(PDFName.of('Length'));
    pdfDoc.context.assign(ref, PDFRawStream.of(newDict, deflated));
  }
}

async function optimizeLosslessStage1(originalBytes: Uint8Array): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalBytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  });

  let bestBytes: Uint8Array | null = null;

  // Abordagem A: reconstruir via copyPages descarta objetos órfãos, revisões incrementais,
  // StructTreeRoot, OutputIntents (perfis ICC pesados), XMP Metadata e anexos
  try {
    const pageIndices = srcDoc.getPageIndices();
    if (pageIndices.length > 0) {
      const cleanDoc = await PDFDocument.create({ updateMetadata: false });
      const copiedPages = await cleanDoc.copyPages(srcDoc, pageIndices);
      for (const page of copiedPages) {
        cleanDoc.addPage(page);
      }
      stripUnnecessaryMetadata(cleanDoc);
      deduplicatePdfStreams(cleanDoc);
      await deflateUncompressedStreams(cleanDoc);
      bestBytes = await cleanDoc.save({
        useObjectStreams: true,
        updateFieldAppearances: false,
      });
    }
  } catch {
    bestBytes = null;
  }

  // Abordagem B: limpeza direta no documento carregado (fallback se copyPages falhar ou ficar maior)
  stripUnnecessaryMetadata(srcDoc);
  deduplicatePdfStreams(srcDoc);
  await deflateUncompressedStreams(srcDoc);
  const directBytes = await srcDoc.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
  });

  if (!bestBytes || directBytes.byteLength < bestBytes.byteLength) {
    return directBytes;
  }
  return bestBytes;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function undoPngPredictor(
  raw: Uint8Array,
  width: number,
  height: number,
  colors: number,
  bitsPerComponent: number
): Uint8Array | null {
  const bpp = Math.max(1, Math.ceil((colors * bitsPerComponent) / 8));
  const rowBytes = Math.ceil((width * colors * bitsPerComponent) / 8);
  const stride = rowBytes + 1;

  if (raw.length < stride * height) {
    return null;
  }

  const output = new Uint8Array(rowBytes * height);
  let prevRow = new Uint8Array(rowBytes);

  for (let y = 0; y < height; y++) {
    const srcOffset = y * stride;
    const filterType = raw[srcOffset];
    const dstOffset = y * rowBytes;

    for (let i = 0; i < rowBytes; i++) {
      const byteVal = raw[srcOffset + 1 + i];
      const left = i >= bpp ? output[dstOffset + i - bpp] : 0;
      const up = prevRow[i];
      const upLeft = i >= bpp ? prevRow[i - bpp] : 0;

      let recon = byteVal;
      if (filterType === 1) {
        recon = (byteVal + left) & 0xff;
      } else if (filterType === 2) {
        recon = (byteVal + up) & 0xff;
      } else if (filterType === 3) {
        recon = (byteVal + ((left + up) >> 1)) & 0xff;
      } else if (filterType === 4) {
        recon = (byteVal + paethPredictor(left, up, upLeft)) & 0xff;
      } else if (filterType !== 0) {
        return null;
      }
      output[dstOffset + i] = recon;
    }

    prevRow = output.subarray(dstOffset, dstOffset + rowBytes);
  }

  return output;
}

function resolveFilterName(dict: PDFDict): string | null {
  const filter = dict.lookup(PDFName.of('Filter'));
  if (!filter) return 'None';
  if (filter instanceof PDFName) {
    return filter.asString().replace(/^\//, '');
  }
  if (filter instanceof PDFArray && filter.size() === 1) {
    const first = filter.lookup(0);
    if (first instanceof PDFName) {
      return first.asString().replace(/^\//, '');
    }
  }
  return null;
}

function resolveDecodeParmsDict(dict: PDFDict): PDFDict | undefined {
  const dp = dict.lookup(PDFName.of('DecodeParms'));
  if (dp instanceof PDFDict) return dp;
  if (dp instanceof PDFArray && dp.size() >= 1) {
    const first = dp.lookup(0);
    if (first instanceof PDFDict) return first;
  }
  return undefined;
}

type ResolvedColorSpace =
  | { kind: 'rgb' }
  | { kind: 'gray' }
  | { kind: 'indexed'; base: 'rgb' | 'gray'; palette: Uint8Array };

function resolveBaseComponents(cs: PDFObject | undefined): 'rgb' | 'gray' | null {
  if (!cs) return null;
  if (cs instanceof PDFName) {
    const name = cs.asString();
    if (name === '/DeviceRGB' || name === '/CalRGB') return 'rgb';
    if (name === '/DeviceGray' || name === '/CalGray') return 'gray';
    return null;
  }
  if (cs instanceof PDFArray && cs.size() >= 2) {
    const family = cs.lookup(0);
    if (family instanceof PDFName) {
      const famName = family.asString();
      if (famName === '/CalRGB') return 'rgb';
      if (famName === '/CalGray') return 'gray';
      if (famName === '/ICCBased') {
        const profile = cs.lookup(1);
        if (profile instanceof PDFRawStream) {
          const nObj = profile.dict.lookup(PDFName.of('N'));
          if (nObj instanceof PDFNumber) {
            const n = nObj.asNumber();
            if (n === 3) return 'rgb';
            if (n === 1) return 'gray';
          }
        }
      }
    }
  }
  return null;
}

function resolveColorSpace(dict: PDFDict): ResolvedColorSpace | null {
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  if (!cs) return null;

  const directBase = resolveBaseComponents(cs);
  if (directBase) {
    return { kind: directBase };
  }

  if (cs instanceof PDFArray && cs.size() >= 4) {
    const family = cs.lookup(0);
    if (family instanceof PDFName && family.asString() === '/Indexed') {
      const baseCs = cs.lookup(1);
      const base = resolveBaseComponents(baseCs);
      if (!base) return null;

      const lookupObj = cs.lookup(3);
      let palette: Uint8Array | null = null;
      if (lookupObj instanceof PDFRawStream) {
        try {
          palette = decodePDFRawStream(lookupObj).decode();
        } catch {
          palette = null;
        }
      } else if (lookupObj instanceof PDFString || lookupObj instanceof PDFHexString) {
        palette = lookupObj.asBytes();
      }
      if (!palette || palette.length === 0) return null;
      return { kind: 'indexed', base, palette };
    }
  }

  return null;
}

function resizeToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  smaskCanvas?: HTMLCanvasElement | null
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || srcWidth <= 0 || srcHeight <= 0) return null;
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  if (smaskCanvas && smaskCanvas.width > 0 && smaskCanvas.height > 0) {
    // Compõe o canal alpha do SMask sobre fundo branco
    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = targetWidth;
    alphaCanvas.height = targetHeight;
    const alphaCtx = alphaCanvas.getContext('2d');
    if (alphaCtx) {
      alphaCtx.drawImage(smaskCanvas, 0, 0, targetWidth, targetHeight);
      const fg = ctx.getImageData(0, 0, targetWidth, targetHeight);
      const mask = alphaCtx.getImageData(0, 0, targetWidth, targetHeight);
      const fgData = fg.data;
      const maskData = mask.data;
      for (let i = 0; i < fgData.length; i += 4) {
        const a = maskData[i] / 255;
        const inv = 1 - a;
        fgData[i] = Math.round(fgData[i] * a + 255 * inv);
        fgData[i + 1] = Math.round(fgData[i + 1] * a + 255 * inv);
        fgData[i + 2] = Math.round(fgData[i + 2] * a + 255 * inv);
        fgData[i + 3] = 255;
      }
      ctx.putImageData(fg, 0, 0);
    }
    alphaCanvas.width = 0;
    alphaCanvas.height = 0;
  }

  return canvas;
}

async function decodeJpegBytesToCanvas(
  jpegBytes: Uint8Array,
  maxDimension: number
): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined') return null;
  const blob = new Blob([new Uint8Array(jpegBytes)], { type: 'image/jpeg' });

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        return resizeToCanvas(bitmap, bitmap.width, bitmap.height, maxDimension);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback below
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Falha ao decodificar imagem JPEG.'));
      element.src = objectUrl;
    });
    return resizeToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function decodeRawImageToCanvas(
  stream: PDFRawStream,
  width: number,
  height: number,
  colorSpace: ResolvedColorSpace,
  filterName: string,
  maxDimension: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const bpcObj = stream.dict.lookup(PDFName.of('BitsPerComponent'));
  const bitsPerComponent = bpcObj instanceof PDFNumber ? bpcObj.asNumber() : 8;
  if (bitsPerComponent !== 8) return null;

  const components = colorSpace.kind === 'rgb' ? 3 : 1;

  let decoded =
    filterName === 'None'
      ? new Uint8Array(stream.contents)
      : decodePDFRawStream(stream).decode();

  const decodeParms = resolveDecodeParmsDict(stream.dict);
  if (decodeParms) {
    const predictorObj = decodeParms.lookup(PDFName.of('Predictor'));
    const predictor = predictorObj instanceof PDFNumber ? predictorObj.asNumber() : 1;
    if (predictor >= 10 && predictor <= 15) {
      const colsObj = decodeParms.lookup(PDFName.of('Columns'));
      const colorsObj = decodeParms.lookup(PDFName.of('Colors'));
      const cols = colsObj instanceof PDFNumber ? colsObj.asNumber() : width;
      const colors = colorsObj instanceof PDFNumber ? colorsObj.asNumber() : components;
      const unpredicted = undoPngPredictor(decoded, cols, height, colors, bitsPerComponent);
      if (!unpredicted) return null;
      decoded = unpredicted;
    } else if (predictor !== 1) {
      return null;
    }
  }

  const expectedLen = width * height * components;
  if (decoded.length < expectedLen) return null;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
    return null;
  }

  try {
    const rgba = new Uint8ClampedArray(width * height * 4);
    if (colorSpace.kind === 'rgb') {
      for (let i = 0, p = 0; i < width * height; i++, p += 3) {
        const out = i * 4;
        rgba[out] = decoded[p];
        rgba[out + 1] = decoded[p + 1];
        rgba[out + 2] = decoded[p + 2];
        rgba[out + 3] = 255;
      }
    } else if (colorSpace.kind === 'gray') {
      for (let i = 0; i < width * height; i++) {
        const out = i * 4;
        const g = decoded[i];
        rgba[out] = g;
        rgba[out + 1] = g;
        rgba[out + 2] = g;
        rgba[out + 3] = 255;
      }
    } else {
      const { base, palette } = colorSpace;
      const stride = base === 'rgb' ? 3 : 1;
      for (let i = 0; i < width * height; i++) {
        const out = i * 4;
        const idx = decoded[i] * stride;
        if (base === 'rgb') {
          rgba[out] = palette[idx] ?? 0;
          rgba[out + 1] = palette[idx + 1] ?? 0;
          rgba[out + 2] = palette[idx + 2] ?? 0;
        } else {
          const g = palette[idx] ?? 0;
          rgba[out] = g;
          rgba[out + 1] = g;
          rgba[out + 2] = g;
        }
        rgba[out + 3] = 255;
      }
    }

    srcCtx.putImageData(new ImageData(rgba, width, height), 0, 0);
    return resizeToCanvas(srcCanvas, width, height, maxDimension);
  } finally {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

async function decodeImageStreamToCanvas(
  stream: PDFRawStream,
  maxDimension: number
): Promise<HTMLCanvasElement | null> {
  const widthObj = stream.dict.lookup(PDFName.of('Width'));
  const heightObj = stream.dict.lookup(PDFName.of('Height'));
  if (!(widthObj instanceof PDFNumber) || !(heightObj instanceof PDFNumber)) return null;
  const width = widthObj.asNumber();
  const height = heightObj.asNumber();
  if (width <= 0 || height <= 0) return null;

  const filterName = resolveFilterName(stream.dict);
  if (!filterName) return null;

  const colorSpace = resolveColorSpace(stream.dict);
  if (!colorSpace) return null;

  try {
    if (filterName === 'DCTDecode') {
      if (colorSpace.kind === 'indexed') return null;
      return await decodeJpegBytesToCanvas(stream.contents, maxDimension);
    }
    if (filterName === 'FlateDecode' || filterName === 'None') {
      return decodeRawImageToCanvas(
        stream,
        width,
        height,
        colorSpace,
        filterName,
        maxDimension
      );
    }
  } catch {
    return null;
  }
  return null;
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality)
  );
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

interface ImageRecompressionCandidate {
  ref: PDFRef;
  originalDict: PDFDict;
  originalByteLength: number;
  baseCanvas: HTMLCanvasElement;
  smaskRef: PDFRef | null;
  smaskCanvas: HTMLCanvasElement | null;
}

async function tryStage2ImageRecompression(
  sourceBytes: Uint8Array,
  effectiveTargetBytes: number,
  onProgress?: (message: string) => void
): Promise<{ matched: boolean; bytes: Uint8Array } | null> {
  if (typeof document === 'undefined') return null;

  onProgress?.('Reduzindo imagens...');
  await yieldToBrowserFrame();

  const pdfDoc = await PDFDocument.load(sourceBytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  });

  const smaskRefs = new Set<string>();
  const allObjects = pdfDoc.context.enumerateIndirectObjects();

  for (const [, obj] of allObjects) {
    if (obj instanceof PDFRawStream) {
      const smask = obj.dict.get(PDFName.of('SMask'));
      if (smask instanceof PDFRef) {
        smaskRefs.add(smask.toString());
      }
    }
  }

  const candidates: ImageRecompressionCandidate[] = [];

  for (const [ref, obj] of allObjects) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    if (dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    if (smaskRefs.has(ref.toString())) continue;
    if (dict.get(PDFName.of('ImageMask')) === PDFBool.True) continue;
    if (dict.has(PDFName.of('Mask'))) continue;

    const smaskObj = dict.get(PDFName.of('SMask'));
    const smaskRef = smaskObj instanceof PDFRef ? smaskObj : null;
    const smaskStream = smaskRef ? pdfDoc.context.lookup(smaskRef) : undefined;
    const combinedSize =
      obj.contents.byteLength +
      (smaskStream instanceof PDFRawStream ? smaskStream.contents.byteLength : 0);

    if (combinedSize <= MIN_PDF_IMAGE_RECOMPRESS_BYTES) continue;

    const baseCanvas = await decodeImageStreamToCanvas(obj, MAX_PDF_EMBEDDED_IMAGE_DIMENSION);
    if (!baseCanvas) continue;

    let smaskCanvas: HTMLCanvasElement | null = null;
    if (smaskRef) {
      const lookedUpMask = pdfDoc.context.lookup(smaskRef);
      if (lookedUpMask instanceof PDFRawStream) {
        smaskCanvas = await decodeImageStreamToCanvas(lookedUpMask, MAX_PDF_EMBEDDED_IMAGE_DIMENSION);
      }
    }

    candidates.push({
      ref,
      originalDict: dict,
      originalByteLength: obj.contents.byteLength,
      baseCanvas,
      smaskRef,
      smaskCanvas,
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  let bestCandidateBytes: Uint8Array | null = null;

  try {
    for (const tier of PDF_IMAGE_RECOMPRESSION_TIERS) {
      let replacedAny = false;
      onProgress?.('Reduzindo imagens...');
      await yieldToBrowserFrame();

      for (const candidate of candidates) {
        const useFlatten = tier.flattenSMask && candidate.smaskCanvas !== null;
        const resizedCanvas =
          Math.max(candidate.baseCanvas.width, candidate.baseCanvas.height) <= tier.maxDimension &&
          !useFlatten
            ? candidate.baseCanvas
            : resizeToCanvas(
                candidate.baseCanvas,
                candidate.baseCanvas.width,
                candidate.baseCanvas.height,
                tier.maxDimension,
                useFlatten ? candidate.smaskCanvas : null
              );

        if (!resizedCanvas) continue;

        let jpegBytes: Uint8Array | null = null;
        try {
          jpegBytes = await canvasToJpegBytes(resizedCanvas, tier.quality);
        } finally {
          if (resizedCanvas !== candidate.baseCanvas) {
            resizedCanvas.width = 0;
            resizedCanvas.height = 0;
          }
        }

        if (!jpegBytes) continue;
        // Só substitui se realmente diminuir em relação ao original (ou se estiver achatando um SMask pesado)
        if (!useFlatten && jpegBytes.byteLength >= candidate.originalByteLength) {
          continue;
        }

        const clonedDict = candidate.originalDict.clone(pdfDoc.context);
        clonedDict.set(PDFName.of('Type'), PDFName.of('XObject'));
        clonedDict.set(PDFName.of('Subtype'), PDFName.of('Image'));
        clonedDict.set(
          PDFName.of('Width'),
          PDFNumber.of(
            Math.min(
              candidate.baseCanvas.width,
              Math.max(
                1,
                Math.round(
                  candidate.baseCanvas.width *
                    Math.min(
                      1,
                      tier.maxDimension /
                        Math.max(candidate.baseCanvas.width, candidate.baseCanvas.height)
                    )
                )
              )
            )
          )
        );
        clonedDict.set(
          PDFName.of('Height'),
          PDFNumber.of(
            Math.min(
              candidate.baseCanvas.height,
              Math.max(
                1,
                Math.round(
                  candidate.baseCanvas.height *
                    Math.min(
                      1,
                      tier.maxDimension /
                        Math.max(candidate.baseCanvas.width, candidate.baseCanvas.height)
                    )
                )
              )
            )
          )
        );
        clonedDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
        clonedDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
        clonedDict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
        clonedDict.delete(PDFName.of('DecodeParms'));
        clonedDict.delete(PDFName.of('Decode'));
        clonedDict.delete(PDFName.of('Length'));

        if (useFlatten && candidate.smaskRef) {
          clonedDict.delete(PDFName.of('SMask'));
        }

        pdfDoc.context.assign(candidate.ref, PDFRawStream.of(clonedDict, jpegBytes));
        replacedAny = true;
      }

      if (!replacedAny) continue;

      // Se achatou SMasks, remove streams órfãos não mais referenciados via rebuild/save
      const saved = await pdfDoc.save({
        useObjectStreams: true,
        updateFieldAppearances: false,
      });

      let finalTierBytes = saved;
      if (tier.flattenSMask) {
        try {
          const rebuilt = await optimizeLosslessStage1(saved);
          if (rebuilt.byteLength < saved.byteLength) {
            finalTierBytes = rebuilt;
          }
        } catch {
          // Mantém saved se rebuild falhar
        }
      }

      if (!bestCandidateBytes || finalTierBytes.byteLength < bestCandidateBytes.byteLength) {
        bestCandidateBytes = finalTierBytes;
      }

      if (finalTierBytes.byteLength <= effectiveTargetBytes) {
        return { matched: true, bytes: finalTierBytes };
      }
    }
  } finally {
    for (const candidate of candidates) {
      candidate.baseCanvas.width = 0;
      candidate.baseCanvas.height = 0;
      if (candidate.smaskCanvas) {
        candidate.smaskCanvas.width = 0;
        candidate.smaskCanvas.height = 0;
      }
    }
  }

  return bestCandidateBytes ? { matched: false, bytes: bestCandidateBytes } : null;
}

function applyCanvasGrayscale(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = gray;
    data[i + 1] = gray;
    data[i + 2] = gray;
  }
  ctx.putImageData(imgData, 0, 0);
}

async function encodePageCanvasWithBudget(
  canvas: HTMLCanvasElement,
  initialQuality: number,
  perPageBudgetBytes: number | null
): Promise<Uint8Array | null> {
  let jpegBytes = await canvasToJpegBytes(canvas, initialQuality);
  if (!jpegBytes) return null;
  if (!perPageBudgetBytes || jpegBytes.byteLength <= perPageBudgetBytes) {
    return jpegBytes;
  }

  // No último nível, reduz qualidade e resolução adaptativamente se a página exceder o orçamento
  const fallbackQualities = [0.2, 0.14];
  for (const q of fallbackQualities) {
    if (q >= initialQuality) continue;
    const candidate = await canvasToJpegBytes(canvas, q);
    if (candidate && candidate.byteLength < jpegBytes.byteLength) {
      jpegBytes = candidate;
    }
    if (jpegBytes.byteLength <= perPageBudgetBytes) {
      return jpegBytes;
    }
  }

  const downscaled = resizeToCanvas(
    canvas,
    canvas.width,
    canvas.height,
    Math.max(320, Math.round(Math.max(canvas.width, canvas.height) * 0.78))
  );
  if (downscaled) {
    try {
      const compact = await canvasToJpegBytes(downscaled, 0.18);
      if (compact && compact.byteLength < jpegBytes.byteLength) {
        jpegBytes = compact;
      }
    } finally {
      downscaled.width = 0;
      downscaled.height = 0;
    }
  }

  return jpegBytes;
}

async function tryStage3RasterizePdf(
  sourceBytes: Uint8Array,
  effectiveTargetBytes: number,
  onProgress?: (message: string) => void
): Promise<{ matched: boolean; bytes: Uint8Array; pageCount: number }> {
  if (typeof document === 'undefined') {
    throw new Error('A compressão visual de PDF só está disponível no navegador.');
  }

  onProgress?.('Preparando conversão das páginas...');
  await yieldToBrowserFrame();

  const [pdfjs, workerModule, { jsPDF }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    import('jspdf'),
  ]);

  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

  const loadingTask = pdfjs.getDocument({
    data: sourceBytes.slice(),
    useWorkerFetch: false,
  });

  const pdfDocument = await loadingTask.promise;
  let bestBytes: Uint8Array = sourceBytes;

  try {
    const totalPages = pdfDocument.numPages;
    if (totalPages > MAX_PDF_RASTER_PAGES) {
      throw new Error(
        `Este PDF é grande demais mesmo após a compressão. Divida o arquivo em partes ou reduza o número de páginas. (${totalPages} páginas — limite de ${MAX_PDF_RASTER_PAGES} páginas para conversão; tamanho obtido: ${formatBytesFallback(bestBytes.byteLength)}.)`
      );
    }

    const estimatedPdfOverhead = 14_000 + totalPages * 450;
    const perPageBudget = Math.max(
      3072,
      Math.floor((effectiveTargetBytes - estimatedPdfOverhead) / Math.max(1, totalPages))
    );

    for (let levelIndex = 0; levelIndex < PDF_RASTERIZATION_LEVELS.length; levelIndex++) {
      const level = PDF_RASTERIZATION_LEVELS[levelIndex];
      const isLastLevel = levelIndex === PDF_RASTERIZATION_LEVELS.length - 1;
      let outDoc: InstanceType<typeof jsPDF> | null = null;
      let accumulatedJpegBytes = 0;
      let abortedEarly = false;

      for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
        onProgress?.(`Convertendo página ${pageNumber} de ${totalPages}...`);
        await yieldToBrowserFrame();

        const page = await pdfDocument.getPage(pageNumber);
        const canvas = document.createElement('canvas');

        try {
          const baseViewport = page.getViewport({ scale: 1 });
          const pageWidthPt = Math.max(1, baseViewport.width);
          const pageHeightPt = Math.max(1, baseViewport.height);
          const renderViewport = page.getViewport({ scale: level.dpi / 72 });

          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Não foi possível inicializar o canvas para renderizar o PDF.');
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvas,
            canvasContext: ctx,
            viewport: renderViewport,
          }).promise;

          if (level.grayscale) {
            applyCanvasGrayscale(canvas);
          }

          const jpegBytes = await encodePageCanvasWithBudget(
            canvas,
            level.quality,
            isLastLevel ? perPageBudget : null
          );
          if (!jpegBytes) {
            throw new Error('Falha ao converter página do PDF em imagem.');
          }

          accumulatedJpegBytes += jpegBytes.byteLength;

          const orientation = pageWidthPt > pageHeightPt ? 'landscape' : 'portrait';
          if (!outDoc) {
            outDoc = new jsPDF({
              orientation,
              unit: 'pt',
              format: [pageWidthPt, pageHeightPt],
              compress: true,
            });
          } else {
            outDoc.addPage([pageWidthPt, pageHeightPt], orientation);
          }

          outDoc.addImage(jpegBytes, 'JPEG', 0, 0, pageWidthPt, pageHeightPt, undefined, 'NONE');
        } finally {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
        }

        // Aborta cedo se a projeção mostrar que este nível de DPI/qualidade vai estourar o limite
        if (!isLastLevel && pageNumber < totalPages && (pageNumber >= 2 || totalPages >= 10)) {
          const projectedTotal =
            (accumulatedJpegBytes / pageNumber) * totalPages + estimatedPdfOverhead;
          if (projectedTotal > effectiveTargetBytes * 1.2) {
            abortedEarly = true;
            break;
          }
        }
      }

      if (abortedEarly || !outDoc) {
        continue;
      }

      const candidateBytes = new Uint8Array(outDoc.output('arraybuffer'));
      if (candidateBytes.byteLength < bestBytes.byteLength) {
        bestBytes = candidateBytes;
      }
      if (candidateBytes.byteLength <= effectiveTargetBytes) {
        return { matched: true, bytes: candidateBytes, pageCount: totalPages };
      }
    }

    return { matched: false, bytes: bestBytes, pageCount: totalPages };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

export async function compressPdfFile(
  file: File,
  targetBytes: number,
  onProgress?: (message: string) => void
): Promise<PdfCompressionResult> {
  const originalBytes = new Uint8Array(await file.arrayBuffer());
  if (originalBytes.byteLength === 0) {
    throw new Error('O arquivo PDF selecionado está vazio.');
  }

  const effectiveTargetBytes = resolveEffectivePdfTargetBytes(
    targetBytes,
    MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH
  );

  // ETAPA 0: Já cabe no limite, não altera o arquivo
  if (!needsPdfCompression(originalBytes.byteLength, effectiveTargetBytes)) {
    return {
      bytes: originalBytes,
      originalBytes: originalBytes.byteLength,
      finalBytes: originalBytes.byteLength,
      wasCompressed: false,
      usedStage: 0,
      usedRasterization: false,
    };
  }

  let bestBytes: Uint8Array = originalBytes;

  try {
    // ETAPA 1: Otimização sem perda visual (rebuild limpo, deduplicação de streams, deflação e object streams)
    onProgress?.('Otimizando...');
    await yieldToBrowserFrame();

    const stage1Bytes = await optimizeLosslessStage1(originalBytes);

    if (stage1Bytes.byteLength < bestBytes.byteLength) {
      bestBytes = stage1Bytes;
    }

    if (stage1Bytes.byteLength <= effectiveTargetBytes) {
      return {
        bytes: stage1Bytes,
        originalBytes: originalBytes.byteLength,
        finalBytes: stage1Bytes.byteLength,
        wasCompressed: true,
        usedStage: 1,
        usedRasterization: false,
      };
    }

    // ETAPA 2: Recompressão das imagens embutidas preservando texto e vetores
    const stage2Source = stage1Bytes.byteLength <= originalBytes.byteLength ? stage1Bytes : originalBytes;
    const stage2Result = await tryStage2ImageRecompression(
      stage2Source,
      effectiveTargetBytes,
      onProgress
    );

    if (stage2Result) {
      if (stage2Result.bytes.byteLength < bestBytes.byteLength) {
        bestBytes = stage2Result.bytes;
      }
      if (stage2Result.matched) {
        return {
          bytes: stage2Result.bytes,
          originalBytes: originalBytes.byteLength,
          finalBytes: stage2Result.bytes.byteLength,
          wasCompressed: true,
          usedStage: 2,
          usedRasterization: false,
        };
      }
    }

    // ETAPA 3: Último recurso — rasterizar páginas com pdfjs-dist + jsPDF
    const stage3Source = stage2Source;
    const stage3Result = await tryStage3RasterizePdf(
      stage3Source,
      effectiveTargetBytes,
      onProgress
    );

    if (stage3Result.bytes.byteLength < bestBytes.byteLength) {
      bestBytes = stage3Result.bytes;
    }

    if (stage3Result.matched) {
      return {
        bytes: stage3Result.bytes,
        originalBytes: originalBytes.byteLength,
        finalBytes: stage3Result.bytes.byteLength,
        wasCompressed: true,
        usedStage: 3,
        usedRasterization: true,
      };
    }
  } catch (error) {
    throw normalizePdfError(error);
  }

  throw new Error(
    `Este PDF é grande demais mesmo após a compressão. Divida o arquivo em partes ou reduza o número de páginas. (Tamanho final tentado: ${formatBytesFallback(bestBytes.byteLength)}.)`
  );
}
