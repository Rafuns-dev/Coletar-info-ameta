import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { getContractDefinition, type ContractDocumentId } from '../shared/contracts/registry.ts';

const cachedTemplates = new Map<string, ArrayBuffer>();

export async function fetchContractTemplateBuffer(templateUrl: string): Promise<ArrayBuffer> {
  const existing = cachedTemplates.get(templateUrl);
  if (existing) {
    return existing;
  }

  const response = await fetch(templateUrl, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Não foi possível carregar o modelo Word (.docx): ${templateUrl}`);
  }

  const buffer = await response.arrayBuffer();
  cachedTemplates.set(templateUrl, buffer);
  return buffer;
}

export function buildContractSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function buildContractFileName(
  contractId: ContractDocumentId,
  nameHint: string,
  extension: 'docx' | 'pdf'
): string {
  const definition = getContractDefinition(contractId);
  const safeSlug = buildContractSlug(nameHint || 'ameta');
  return `${definition.filePrefix}-${safeSlug || 'ameta'}.${extension}`;
}

export function renderContractDocxUint8Array(
  templateBytes: ArrayBuffer | Uint8Array,
  fields: Record<string, string>
): Uint8Array {
  const zip = new PizZip(templateBytes);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' },
    nullGetter: () => '',
  });

  doc.render(fields);

  return doc.getZip().generate({
    type: 'uint8array',
    compression: 'DEFLATE',
  }) as Uint8Array;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}

export async function exportContractToDocx(
  contractId: ContractDocumentId,
  fields: Record<string, string>,
  nameHint?: string
): Promise<void> {
  const definition = getContractDefinition(contractId);
  const templateBuffer = await fetchContractTemplateBuffer(definition.templateUrl);
  const outputBytes = renderContractDocxUint8Array(templateBuffer, fields);
  const safeBytes = new Uint8Array(outputBytes);

  const blob = new Blob([safeBytes], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  const fallbackHint =
    fields.CONTRATADA_RAZAO_SOCIAL ||
    fields.PRESTADORA_RAZAO_SOCIAL ||
    fields.REPRESENTANTE_NOME ||
    fields.COLAB_NOME ||
    'ameta';

  triggerBlobDownload(
    blob,
    buildContractFileName(contractId, nameHint || fallbackHint, 'docx')
  );
}
