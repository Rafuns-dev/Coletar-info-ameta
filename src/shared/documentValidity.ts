import { COORDINATOR_DOCUMENT_TYPES } from '../utils/documentUpload.ts';

export const DIAS_ALERTA_VENCIMENTO = 30;

export const DOCUMENT_VALIDITY_MONTHS: Record<string, number | null> = {
  pgr: 12,
  pcmso: 12,
  aso: 12,
  os: 12,
  ficha_epi: 12,
  integracao: 12,
  nr10: 24,
  nr35: 24,
  nr7: 12,
  ctps: null, // sem validade (indeterminado)
};

export type DocumentValidityStatus =
  | 'vencido'
  | 'vence_em_breve'
  | 'em_dia'
  | 'indeterminado'
  | 'pendente';

export interface DocumentValidityInfo {
  status: DocumentValidityStatus;
  diasRestantes?: number;
  diasAtraso?: number;
  validadeStr?: string;
}

export function getSaoPauloDateString(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(date); // YYYY-MM-DD
  } catch {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}

export function parseDateOnly(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date;
}

export function isValidValidityDateInput(dateStr: string): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y] = dateStr.split('-').map(Number);
  const currentYear = new Date().getUTCFullYear();
  if (y < 2000 || y > currentYear + 10) return false;
  return parseDateOnly(dateStr) !== null;
}

export function addMonthsToDateString(dateStr: string, months: number): string | null {
  const parsed = parseDateOnly(dateStr);
  if (!parsed) return null;

  const year = parsed.getUTCFullYear();
  const monthIndex = parsed.getUTCMonth();
  const day = parsed.getUTCDate();

  const totalMonths = year * 12 + monthIndex + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);

  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function calculateValidityFromIssueDate(
  tipo: string,
  issueDateStr: string
): string | null {
  const months = DOCUMENT_VALIDITY_MONTHS[tipo];
  if (months == null) return null;
  return addMonthsToDateString(issueDateStr, months);
}

export function calculateDocumentValidityStatus(
  tipo: string,
  validadeStr?: string | null,
  referenceDateStr?: string
): DocumentValidityInfo {
  if (tipo === 'ctps') {
    return { status: 'indeterminado' };
  }
  if (!validadeStr) {
    return { status: 'pendente' };
  }

  const validDate = parseDateOnly(validadeStr);
  if (!validDate) {
    return { status: 'pendente' };
  }

  const todayStr = referenceDateStr || getSaoPauloDateString();
  const todayDate = parseDateOnly(todayStr) || new Date();

  const diffMs = validDate.getTime() - todayDate.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      status: 'vencido',
      diasAtraso: Math.abs(diffDays),
      validadeStr,
    };
  }

  if (diffDays <= DIAS_ALERTA_VENCIMENTO) {
    return {
      status: 'vence_em_breve',
      diasRestantes: diffDays,
      validadeStr,
    };
  }

  return {
    status: 'em_dia',
    diasRestantes: diffDays,
    validadeStr,
  };
}

export function formatValidityDisplayLabel(info: DocumentValidityInfo): string {
  switch (info.status) {
    case 'indeterminado':
      return 'Validade indeterminada';
    case 'pendente':
      return 'Validade pendente';
    case 'vencido':
      return `Vencido há ${info.diasAtraso === 0 ? 'hoje' : `${info.diasAtraso} dia(s)`}`;
    case 'vence_em_breve':
      return info.diasRestantes === 0
        ? 'Vence hoje'
        : `Vence em ${info.diasRestantes} dia(s)`;
    case 'em_dia':
      return 'Em dia';
  }
}

export function getRegistrationOverallValidityStatus(
  validades: Array<{ tipo: string; validade?: string | null }>
): DocumentValidityStatus {
  const types = COORDINATOR_DOCUMENT_TYPES;
  let hasPending = false;
  let hasExpiringSoon = false;
  let hasExpired = false;

  for (const t of types) {
    const val = validades.find((v) => v.tipo === t);
    const info = calculateDocumentValidityStatus(t, val?.validade);
    if (info.status === 'vencido') hasExpired = true;
    if (info.status === 'vence_em_breve') hasExpiringSoon = true;
    if (info.status === 'pendente') hasPending = true;
  }

  if (hasExpired) return 'vencido';
  if (hasExpiringSoon) return 'vence_em_breve';
  if (hasPending) return 'pendente';
  return 'em_dia';
}

