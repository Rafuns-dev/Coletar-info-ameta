import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';
import {
  MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH,
  MAX_REGISTRATION_DOCUMENT_BYTES,
  registrationDocumentAttachmentSchema,
} from '../src/shared/schema.ts';
import {
  base64ToUint8Array,
  buildAttachmentDataUrl,
  COORDINATOR_DOCUMENT_SLOTS,
  formatBytesLabel,
  formatPdfCompressionToast,
  MAX_PDF_UPLOAD_BYTES,
  REGISTRATION_DOCUMENT_SLOTS,
  sanitizeAttachmentFileName,
  uint8ArrayToBase64,
} from '../src/utils/documentUpload.ts';
import {
  compressPdfFile,
  deduplicatePdfStreams,
  estimateBase64Length,
  fitsPdfLimits,
  maxRawBytesForBase64Limit,
  needsPdfCompression,
  PDF_IMAGE_RECOMPRESSION_QUALITIES,
  PDF_IMAGE_RECOMPRESSION_TIERS,
  PDF_RASTERIZATION_LEVELS,
  planPdfCompressionStages,
  resolveEffectivePdfTargetBytes,
} from '../src/utils/pdfCompress.ts';

test('REGISTRATION_DOCUMENT_SLOTS define exatamente RG, CNH e Certificado MEI', () => {
  assert.deepEqual(
    REGISTRATION_DOCUMENT_SLOTS.map((slot) => slot.type),
    ['rg', 'cnh', 'certificado_mei']
  );
  assert.deepEqual(
    REGISTRATION_DOCUMENT_SLOTS.map((slot) => slot.title),
    ['RG', 'CNH', 'Certificado MEI']
  );
});

test('COORDINATOR_DOCUMENT_SLOTS define os 10 documentos técnicos em PDF', () => {
  assert.equal(COORDINATOR_DOCUMENT_SLOTS.length, 10);
  assert.equal(COORDINATOR_DOCUMENT_SLOTS[0].type, 'pgr');
  assert.equal(COORDINATOR_DOCUMENT_SLOTS[9].type, 'aso');
  for (const slot of COORDINATOR_DOCUMENT_SLOTS) {
    assert.equal(slot.accept, '.pdf');
  }
});

test('uint8ArrayToBase64 e base64ToUint8Array preservam os bytes exatamente', () => {
  const original = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 255, 0, 128]);
  const encoded = uint8ArrayToBase64(original);
  const decoded = base64ToUint8Array(encoded);
  assert.deepEqual(decoded, original);
});

test('sanitizeAttachmentFileName limpa caracteres inválidos e limita tamanho', () => {
  assert.equal(sanitizeAttachmentFileName('rg/frente:2026?.pdf'), 'rg_frente_2026_.pdf');
  const longName = `${'a'.repeat(220)}.pdf`;
  const sanitized = sanitizeAttachmentFileName(longName);
  assert.ok(sanitized.length <= 180);
  assert.ok(sanitized.endsWith('.pdf'));
});

test('formatBytesLabel formata B, KB e MB de forma legível', () => {
  assert.equal(formatBytesLabel(512), '512 B');
  assert.equal(formatBytesLabel(12_400), '12 KB');
  assert.equal(formatBytesLabel(1_572_864), '1,50 MB');
});

test('registrationDocumentAttachmentSchema valida anexos corretos e rejeita tipo/MIME/tamanho inválidos', () => {
  const valid = registrationDocumentAttachmentSchema.safeParse({
    tipo: 'certificado_mei',
    nomeArquivo: 'ccmei-empresa.pdf',
    mimeType: 'application/pdf',
    tamanhoBytes: 1024,
    conteudoBase64: 'JVBERi0xLjQK',
  });
  assert.equal(valid.success, true);

  const dataUrl = buildAttachmentDataUrl(valid.data);
  assert.equal(dataUrl, 'data:application/pdf;base64,JVBERi0xLjQK');

  const invalidType = registrationDocumentAttachmentSchema.safeParse({
    tipo: 'passaporte',
    nomeArquivo: 'doc.pdf',
    mimeType: 'application/pdf',
    tamanhoBytes: 1024,
    conteudoBase64: 'JVBERi0xLjQK',
  });
  assert.equal(invalidType.success, false);

  const invalidMime = registrationDocumentAttachmentSchema.safeParse({
    tipo: 'rg',
    nomeArquivo: 'script.html',
    mimeType: 'text/html',
    tamanhoBytes: 1024,
    conteudoBase64: 'PGh0bWw+',
  });
  assert.equal(invalidMime.success, false);

  const maxPdfBytes = new Uint8Array(700 * 1024);
  const maxPdfBase64 = uint8ArrayToBase64(maxPdfBytes);
  const atLimit = registrationDocumentAttachmentSchema.safeParse({
    tipo: 'pgr',
    nomeArquivo: 'pgr-700kb.pdf',
    mimeType: 'application/pdf',
    tamanhoBytes: maxPdfBytes.byteLength,
    conteudoBase64: maxPdfBase64,
  });
  assert.equal(atLimit.success, true);

  const oversized = registrationDocumentAttachmentSchema.safeParse({
    tipo: 'cnh',
    nomeArquivo: 'cnh.pdf',
    mimeType: 'application/pdf',
    tamanhoBytes: MAX_REGISTRATION_DOCUMENT_BYTES + 1,
    conteudoBase64: 'JVBERi0xLjQK',
  });
  assert.equal(oversized.success, false);
});

test('cálculo do limite de PDF considerando expansão de ~33% do Base64', () => {
  assert.equal(estimateBase64Length(700 * 1024), 955_736);
  assert.ok(estimateBase64Length(MAX_PDF_UPLOAD_BYTES) <= MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH);
  assert.equal(maxRawBytesForBase64Limit(960_000), 720_000);
  assert.equal(
    resolveEffectivePdfTargetBytes(MAX_PDF_UPLOAD_BYTES, MAX_REGISTRATION_DOCUMENT_BASE64_LENGTH),
    MAX_PDF_UPLOAD_BYTES
  );
  // Quando o teto Base64 é mais restritivo, o alvo efetivo acompanha o teto em bytes brutos
  assert.equal(resolveEffectivePdfTargetBytes(800_000, 960_000), 720_000);
});

test('decisão de compressão e escolha de etapas (Etapa 0 vs Etapas 1, 2 e 3)', () => {
  assert.equal(fitsPdfLimits(MAX_PDF_UPLOAD_BYTES, MAX_PDF_UPLOAD_BYTES), true);
  assert.equal(needsPdfCompression(MAX_PDF_UPLOAD_BYTES, MAX_PDF_UPLOAD_BYTES), false);
  assert.deepEqual(planPdfCompressionStages(MAX_PDF_UPLOAD_BYTES, MAX_PDF_UPLOAD_BYTES), [0]);

  assert.equal(fitsPdfLimits(MAX_PDF_UPLOAD_BYTES + 1, MAX_PDF_UPLOAD_BYTES), false);
  assert.equal(needsPdfCompression(MAX_PDF_UPLOAD_BYTES + 1, MAX_PDF_UPLOAD_BYTES), true);
  assert.deepEqual(planPdfCompressionStages(MAX_PDF_UPLOAD_BYTES + 1, MAX_PDF_UPLOAD_BYTES), [1, 2, 3]);

  assert.deepEqual(PDF_IMAGE_RECOMPRESSION_QUALITIES, [0.75, 0.6, 0.5, 0.4]);
  assert.equal(PDF_RASTERIZATION_LEVELS[0].dpi, 130);
  assert.equal(PDF_RASTERIZATION_LEVELS[0].quality, 0.7);
  assert.equal(PDF_RASTERIZATION_LEVELS[1].dpi, 110);
  assert.equal(PDF_RASTERIZATION_LEVELS[2].dpi, 96);
  assert.equal(PDF_RASTERIZATION_LEVELS[3].dpi, 80);
  assert.equal(PDF_RASTERIZATION_LEVELS[4].grayscale, true);
  assert.ok(PDF_IMAGE_RECOMPRESSION_TIERS.length >= 6);
  assert.equal(PDF_IMAGE_RECOMPRESSION_TIERS[0].maxDimension, 1400);
  assert.equal(PDF_IMAGE_RECOMPRESSION_TIERS[PDF_IMAGE_RECOMPRESSION_TIERS.length - 1].flattenSMask, true);
});

test('deduplicatePdfStreams remove streams duplicados mantendo texto selecionável na Etapa 1', async () => {
  const doc = await PDFDocument.create();
  const payload = Uint8Array.from({ length: 1500 }, (_, i) => ((i * 73) ^ (i * 19) ^ (i >> 2)) & 0xff);
  const s1 = doc.context.register(doc.context.flateStream(payload));
  const s2 = doc.context.register(doc.context.flateStream(payload));
  const s3 = doc.context.register(doc.context.flateStream(payload));

  const p1 = doc.addPage([400, 400]);
  p1.drawText('Página 1');
  p1.node.set(PDFName.of('CustomBlob'), s1);
  const p2 = doc.addPage([400, 400]);
  p2.drawText('Página 2');
  p2.node.set(PDFName.of('CustomBlob'), s2);
  const p3 = doc.addPage([400, 400]);
  p3.drawText('Página 3');
  p3.node.set(PDFName.of('CustomBlob'), s3);

  const removed = deduplicatePdfStreams(doc);
  assert.equal(removed, 2);
});

test('formatPdfCompressionToast gera mensagem esperada com e sem aviso da Etapa 3', () => {
  const losslessMsg = formatPdfCompressionToast(
    { originalBytes: 1_572_864, finalBytes: 473_088, usedRasterization: false },
    formatBytesLabel
  );
  assert.equal(losslessMsg, 'PDF comprimido de 1,50 MB para 462 KB');

  const rasterMsg = formatPdfCompressionToast(
    { originalBytes: 2_097_152, finalBytes: 614_400, usedRasterization: true },
    formatBytesLabel
  );
  assert.equal(
    rasterMsg,
    'PDF comprimido de 2,00 MB para 600 KB (as páginas foram convertidas em imagem e o texto deixou de ser selecionável)'
  );
});

test('compressPdfFile preserva arquivo intacto na Etapa 0, otimiza na Etapa 1 e rejeita PDF inválido', async () => {
  const smallDoc = await PDFDocument.create();
  smallDoc.addPage([595, 842]).drawText('Documento de teste Ameta');
  const smallBytes = await smallDoc.save();
  const smallFile = new File([new Uint8Array(smallBytes)], 'pgr-pequeno.pdf', {
    type: 'application/pdf',
  });

  const stage0Result = await compressPdfFile(smallFile, MAX_PDF_UPLOAD_BYTES);
  assert.equal(stage0Result.wasCompressed, false);
  assert.equal(stage0Result.usedStage, 0);
  assert.equal(stage0Result.usedRasterization, false);
  assert.deepEqual(stage0Result.bytes, new Uint8Array(smallBytes));

  // PDF acima de um alvo menor (ex.: 15 KB) com metadados grandes e useObjectStreams=false deve reduzir na Etapa 1
  const bloatedDoc = await PDFDocument.create();
  bloatedDoc.setTitle('X'.repeat(8000));
  bloatedDoc.setSubject('Y'.repeat(8000));
  for (let i = 0; i < 6; i++) {
    bloatedDoc.addPage([595, 842]).drawText(`Página ${i + 1} — PGR Ameta`);
  }
  const bloatedBytes = await bloatedDoc.save({ useObjectStreams: false });
  const bloatedFile = new File([new Uint8Array(bloatedBytes)], 'pgr-otimizavel.pdf', {
    type: 'application/pdf',
  });

  const progressMessages: string[] = [];
  const stage1Target = bloatedBytes.byteLength - 4000;
  const stage1Result = await compressPdfFile(bloatedFile, stage1Target, (msg) => {
    progressMessages.push(msg);
  });
  assert.equal(stage1Result.wasCompressed, true);
  assert.equal(stage1Result.usedStage, 1);
  assert.equal(stage1Result.usedRasterization, false);
  assert.ok(stage1Result.finalBytes <= stage1Target);
  assert.ok(progressMessages.includes('Otimizando...'));

  const corruptedFile = new File([new Uint8Array(MAX_PDF_UPLOAD_BYTES + 100).fill(65)], 'corrompido.pdf', {
    type: 'application/pdf',
  });
  await assert.rejects(
    () => compressPdfFile(corruptedFile, MAX_PDF_UPLOAD_BYTES),
    /corrompido ou inválido/i
  );
});
