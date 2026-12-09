import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  LayoutGrid,
  LayoutList,
  Loader2,
  MoreVertical,
  Moon,
  RotateCcw,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminLayout,
  type AdminNavSection,
  type ValidityAlertNotification,
} from '../components/AdminLayout.tsx';
import { AnimatedCounter } from '../components/AnimatedCounter.tsx';
import { ContractModal } from '../components/ContractModal.tsx';
import { DiscountTermModal } from '../components/DiscountTermModal.tsx';
import { RegistrationFullscreenModal } from '../components/RegistrationFullscreenModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  deleteContratoGeradoWithAudit,
  extractFriendlyFirestoreMessage,
  fetchCadastrosPageWithCursor,
  fetchFilteredCadastrosFromFirestore,
  recordContratoRedownloadAudit,
  recordTermRedownloadAudit,
  subscribeToAllAuditoria,
  subscribeToAllContratosGerados,
  subscribeToAllTermos,
  subscribeToAllValidades,
  subscribeToCadastros,
  updateCadastroStatus,
  type CadastroCursor,
  type DocumentValidadeRecord,
} from '../services/firestoreService.ts';
import { formatAuditActionLabel } from '../shared/auditLabels.ts';
import {
  CONTRACT_LIST,
  getContractDefinition,
  type ContractDocumentId,
} from '../shared/contracts/registry.ts';
import type { ContratoGeradoHistoryItem } from '../shared/contracts/schema.ts';
import {
  MARITAL_STATUS_OPTIONS,
  REGISTRATION_STATUS_OPTIONS,
  ROLE_OPTIONS,
  type RegistrationStatus,
} from '../shared/formConfig.ts';
import type {
  AuditLogItem,
  ContractorRegistrationDetail,
  DiscountTermHistoryItem,
  PanelUserProfile,
} from '../shared/schema.ts';
import {
  filterAndSortRegistrations,
  type SortOption,
} from '../shared/searchFilters.ts';
import {
  formatDateBR,
  formatDateTimeBR,
  getTodayISODate,
  maskCPFForList,
  maskRGForList,
} from '../shared/validators.ts';
import {
  buildContractFileName,
  exportContractToDocx,
  fetchContractTemplateBuffer,
  triggerBlobDownload,
} from '../utils/contractDocx.ts';
import { renderContractPdf } from '../utils/contractPdf.ts';
import { exportDiscountTermToDocx } from '../utils/discountTermDocx.ts';
import { exportDiscountTermToPdf } from '../utils/discountTermPdf.ts';
import { calculateDocumentValidityStatus } from '../shared/documentValidity.ts';
import { COORDINATOR_DOCUMENT_SLOTS } from '../utils/documentUpload.ts';
import {
  exportFilteredListToPdf,
  exportRegistrationToPdf,
  formatRegistrationAsText,
} from '../utils/pdfExport.ts';
import { exportRegistrationToDocx } from '../utils/registrationDocx.ts';
import {
  exportRegistrationsToCsv,
  exportRegistrationsToExcel,
} from '../utils/spreadsheetExport.ts';

interface AdminDashboardPageProps {
  user: PanelUserProfile;
  activeSection: Extract<
    AdminNavSection,
    'inicio' | 'cadastros' | 'termos' | 'auditoria' | 'configuracoes'
  >;
  isDark: boolean;
  onToggleTheme: () => void;
  onSetDark: (next: boolean) => void;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}

interface FilterState {
  search: string;
  roles: string[];
  maritalStatus: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  birthPlace: string;
  nationality: string;
  unseenOnly: boolean;
  documentValidityFilter: 'ALL' | 'a_vencer' | 'vencidos';
  sort: SortOption;
  page: number;
  viewId: string | null;
}

const VALID_SORTS: SortOption[] = [
  'registrationDate:desc',
  'registrationDate:asc',
  'fullName:asc',
  'fullName:desc',
  'status:asc',
];

const DEFAULT_VIEW_MODE_KEY = 'ameta_admin_default_list_view';

function readDefaultViewMode(): 'table' | 'cards' {
  if (typeof window === 'undefined') return 'table';
  return localStorage.getItem(DEFAULT_VIEW_MODE_KEY) === 'cards' ? 'cards' : 'table';
}

function readStateFromUrl(): FilterState {
  const params = new URLSearchParams(window.location.search);
  const rolesParam = params.get('roles') || '';
  const roles = rolesParam
    .split(',')
    .map((s) => s.trim())
    .filter((r) => (ROLE_OPTIONS as readonly string[]).includes(r));

  const sortRaw = params.get('sort') || 'registrationDate:desc';
  const sort = VALID_SORTS.includes(sortRaw as SortOption)
    ? (sortRaw as SortOption)
    : 'registrationDate:desc';

  const docValParam = params.get('documentos');
  const documentValidityFilter: 'ALL' | 'a_vencer' | 'vencidos' =
    docValParam === 'a_vencer' || docValParam === 'vencidos' ? docValParam : 'ALL';

  return {
    search: params.get('q') || '',
    roles,
    maritalStatus: params.get('maritalStatus') || 'ALL',
    status: params.get('status') || 'ALL',
    dateFrom: params.get('dateFrom') || '',
    dateTo: params.get('dateTo') || '',
    birthPlace: params.get('birthPlace') || '',
    nationality: params.get('nationality') || '',
    unseenOnly: params.get('unseenOnly') === '1',
    documentValidityFilter,
    sort,
    page: Math.max(1, Number(params.get('page') || 1) || 1),
    viewId: params.get('ver') || null,
  };
}

function writeStateToUrl(state: FilterState, enabled: boolean): void {
  if (!enabled) return;
  const params = new URLSearchParams();
  if (state.search.trim()) params.set('q', state.search.trim());
  if (state.roles.length > 0) params.set('roles', state.roles.join(','));
  if (state.maritalStatus !== 'ALL') params.set('maritalStatus', state.maritalStatus);
  if (state.status !== 'ALL') params.set('status', state.status);
  if (state.dateFrom) params.set('dateFrom', state.dateFrom);
  if (state.dateTo) params.set('dateTo', state.dateTo);
  if (state.birthPlace.trim()) params.set('birthPlace', state.birthPlace.trim());
  if (state.nationality.trim()) params.set('nationality', state.nationality.trim());
  if (state.unseenOnly) params.set('unseenOnly', '1');
  if (state.documentValidityFilter !== 'ALL') params.set('documentos', state.documentValidityFilter);
  if (state.sort !== 'registrationDate:desc') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  if (state.viewId) params.set('ver', state.viewId);

  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}`;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState({}, '', nextUrl);
  }
}

function getDateShortcutRange(preset: 'today' | '7d' | '30d' | 'month'): {
  dateFrom: string;
  dateTo: string;
} {
  const todayStr = getTodayISODate();
  const [y, m, d] = todayStr.split('-').map(Number);
  const todayUtc = new Date(Date.UTC(y, m - 1, d));

  const toIso = (dt: Date) => dt.toISOString().slice(0, 10);

  if (preset === 'today') {
    return { dateFrom: todayStr, dateTo: todayStr };
  }
  if (preset === '7d') {
    const start = new Date(todayUtc);
    start.setUTCDate(start.getUTCDate() - 6);
    return { dateFrom: toIso(start), dateTo: todayStr };
  }
  if (preset === '30d') {
    const start = new Date(todayUtc);
    start.setUTCDate(start.getUTCDate() - 29);
    return { dateFrom: toIso(start), dateTo: todayStr };
  }
  const monthStart = new Date(Date.UTC(y, m - 1, 1));
  return { dateFrom: toIso(monthStart), dateTo: todayStr };
}

function getStatusBadgeClasses(status: RegistrationStatus): string {
  switch (status) {
    case 'Novo':
      return 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)]';
    case 'Em análise':
      return 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]';
    case 'Dados conferidos':
      return 'border-[#229A9A]/40 bg-[#229A9A]/12 text-[#1b8181] dark:text-[#5eead4]';
    case 'Concluído':
      return 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]';
    default:
      return 'border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]';
  }
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
}

function RegistrationValidityBadge({
  validades,
}: {
  validades?: Array<{ tipo: string; validade?: string | null }>;
}) {
  if (!validades || validades.length === 0) {
    return null;
  }

  let hasVencido = false;
  let vencidoCount = 0;
  let hasAVencer = false;
  let aVencerCount = 0;

  for (const v of validades) {
    const info = calculateDocumentValidityStatus(v.tipo, v.validade);
    if (info.status === 'vencido') {
      hasVencido = true;
      vencidoCount++;
    } else if (info.status === 'vence_em_breve') {
      hasAVencer = true;
      aVencerCount++;
    }
  }

  if (hasVencido) {
    return (
      <span
        title={`${vencidoCount} documento(s) vencido(s)`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-red-500/40 bg-red-500/15 text-[10.5px] font-bold text-red-700 dark:text-red-300 tabular-nums shrink-0"
      >
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Doc. vencido</span>
      </span>
    );
  }

  if (hasAVencer) {
    return (
      <span
        title={`${aVencerCount} documento(s) a vencer nos próximos 30 dias`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-amber-500/40 bg-amber-500/20 text-[10.5px] font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Doc. a vencer</span>
      </span>
    );
  }

  return (
    <span
      title="Todos os documentos técnicos enviados estão em dia"
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[10.5px] font-medium text-[var(--status-success)] shrink-0"
    >
      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Em dia</span>
    </span>
  );
}

export function AdminDashboardPage({
  user,
  activeSection,
  isDark,
  onToggleTheme,
  onSetDark,
  onLogout,
  onNavigate,
}: AdminDashboardPageProps) {
  const { showToast } = useToast();
  const initialState = useMemo(() => readStateFromUrl(), []);

  // Estado dos filtros da listagem de cadastros
  const [search, setSearch] = useState(initialState.search);
  const [debouncedSearch, setDebouncedSearch] = useState(initialState.search);
  const [selectedRoles, setSelectedRoles] = useState<string[]>(initialState.roles);
  const [maritalStatus, setMaritalStatus] = useState(initialState.maritalStatus);
  const [statusFilter, setStatusFilter] = useState(initialState.status);
  const [dateFrom, setDateFrom] = useState(initialState.dateFrom);
  const [dateTo, setDateTo] = useState(initialState.dateTo);
  const [birthPlace, setBirthPlace] = useState(initialState.birthPlace);
  const [debouncedBirthPlace, setDebouncedBirthPlace] = useState(initialState.birthPlace);
  const [nationality, setNationality] = useState(initialState.nationality);
  const [debouncedNationality, setDebouncedNationality] = useState(initialState.nationality);
  const [unseenOnly, setUnseenOnly] = useState(initialState.unseenOnly);
  const [documentValidityFilter, setDocumentValidityFilter] = useState<
    'ALL' | 'a_vencer' | 'vencidos'
  >(initialState.documentValidityFilter);
  const [sort, setSort] = useState<SortOption>(initialState.sort);
  const [page, setPage] = useState(initialState.page);
  const [fullscreenId, setFullscreenId] = useState<string | null>(initialState.viewId);
  const [modalOrderedIds, setModalOrderedIds] = useState<string[]>([]);

  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => {
    const st = readStateFromUrl();
    return Boolean(
      st.roles.length > 0 ||
        st.maritalStatus !== 'ALL' ||
        st.status !== 'ALL' ||
        st.documentValidityFilter !== 'ALL' ||
        st.dateFrom ||
        st.dateTo ||
        st.birthPlace ||
        st.nationality ||
        st.unseenOnly
    );
  });

  const [defaultViewMode, setDefaultViewMode] = useState<'table' | 'cards'>(() =>
    readDefaultViewMode()
  );
  const [viewMode, setViewMode] = useState<'table' | 'cards'>(() => readDefaultViewMode());

  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const roleMenuRef = useRef<HTMLDivElement>(null);

  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [quickTermRecord, setQuickTermRecord] =
    useState<ContractorRegistrationDetail | null>(null);
  const [quickContractModal, setQuickContractModal] = useState<{
    contractId: ContractDocumentId;
    registration: ContractorRegistrationDetail;
  } | null>(null);
  const [termPickerOpen, setTermPickerOpen] = useState(false);
  const [termPickerSearch, setTermPickerSearch] = useState('');
  const [termPickerDocType, setTermPickerDocType] = useState<'desconto' | ContractDocumentId>(
    'desconto'
  );

  // Dados em tempo real
  const [allRecords, setAllRecords] = useState<ContractorRegistrationDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingSpreadsheet, setExportingSpreadsheet] = useState<'csv' | 'xlsx' | null>(null);
  const [newArrivalToast, setNewArrivalToast] = useState<{
    id: string;
    fullName: string;
    role: string;
  } | null>(null);

  // Paginação por cursor do Firestore na aba Cadastros
  const [cursorItems, setCursorItems] = useState<ContractorRegistrationDetail[] | null>(null);
  const [cursorTotal, setCursorTotal] = useState<number | null>(null);
  const [cursorLoading, setCursorLoading] = useState(false);
  const cursorMapRef = useRef<Map<number, CadastroCursor>>(new Map([[1, null]]));
  const lastCursorSignatureRef = useRef<string>('');

  // Termos e contratos gerados (para KPI mensal e aba Termos)
  const [allTerms, setAllTerms] = useState<DiscountTermHistoryItem[]>([]);
  const [allContratosGerados, setAllContratosGerados] = useState<ContratoGeradoHistoryItem[]>([]);
  const [expandedTermIds, setExpandedTermIds] = useState<Record<string, boolean>>({});
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [loadingContratos, setLoadingContratos] = useState(false);
  const [termsSearch, setTermsSearch] = useState('');
  const [termsTypeFilter, setTermsTypeFilter] = useState<
    'todos' | 'desconto' | ContractDocumentId
  >('todos');
  const [redownloadingKey, setRedownloadingKey] = useState<string | null>(null);
  const [confirmDeleteContrato, setConfirmDeleteContrato] =
    useState<ContratoGeradoHistoryItem | null>(null);
  const [deletingContratoId, setDeletingContratoId] = useState<string | null>(null);

  // Auditoria global (somente admin na aba Auditoria)
  const [allAuditoria, setAllAuditoria] = useState<AuditLogItem[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  const knownIdsRef = useRef<Set<string> | null>(null);
  const pageSize = 15;

  // Sincronizar URL quando mudar para cadastros com query params
  useEffect(() => {
    if (activeSection === 'cadastros') {
      const next = readStateFromUrl();
      if (next.status !== 'ALL') setStatusFilter(next.status);
      if (next.documentValidityFilter !== 'ALL') {
        setDocumentValidityFilter(next.documentValidityFilter);
      }
      if (next.search) {
        setSearch(next.search);
        setDebouncedSearch(next.search);
      }
      if (next.viewId) setFullscreenId(next.viewId);
    }
  }, [activeSection]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedBirthPlace(birthPlace);
      setDebouncedNationality(nationality);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search, birthPlace, nationality]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (roleMenuRef.current && !roleMenuRef.current.contains(event.target as Node)) {
        setRoleMenuOpen(false);
      }
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-row-menu]')) {
        setRowMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    writeStateToUrl(
      {
        search: debouncedSearch,
        roles: selectedRoles,
        maritalStatus,
        status: statusFilter,
        dateFrom,
        dateTo,
        birthPlace: debouncedBirthPlace,
        nationality: debouncedNationality,
        unseenOnly,
        documentValidityFilter,
        sort,
        page,
        viewId: fullscreenId,
      },
      activeSection === 'cadastros'
    );
  }, [
    activeSection,
    debouncedSearch,
    selectedRoles,
    maritalStatus,
    statusFilter,
    dateFrom,
    dateTo,
    debouncedBirthPlace,
    debouncedNationality,
    unseenOnly,
    documentValidityFilter,
    sort,
    page,
    fullscreenId,
  ]);

  // Listener principal de cadastros
  useEffect(() => {
    setLoading(true);
    setError(null);

    const unsubscribe = subscribeToCadastros(
      (records) => {
        if (knownIdsRef.current === null) {
          knownIdsRef.current = new Set(records.map((r) => r.id));
        } else {
          const arrivals = records.filter((r) => !knownIdsRef.current!.has(r.id));
          if (arrivals.length > 0) {
            const latest = arrivals[0];
            setNewArrivalToast({
              id: latest.id,
              fullName: latest.fullName,
              role: latest.role,
            });
          }
          knownIdsRef.current = new Set(records.map((r) => r.id));
        }
        setAllRecords(records);
        setLoading(false);
      },
      (err) => {
        setError(extractFriendlyFirestoreMessage(err, 'Erro ao carregar cadastros.'));
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [retryCounter]);

  // Listener de termos e contratos (para Início e Termos gerados)
  useEffect(() => {
    if (activeSection !== 'inicio' && activeSection !== 'termos') return;
    setLoadingTerms(true);
    setLoadingContratos(true);
    const unsubTermos = subscribeToAllTermos(
      (items) => {
        setAllTerms(items);
        setLoadingTerms(false);
      },
      () => {
        setLoadingTerms(false);
      }
    );
    const unsubContratos = subscribeToAllContratosGerados(
      (items) => {
        setAllContratosGerados(items);
        setLoadingContratos(false);
      },
      () => {
        setLoadingContratos(false);
      }
    );
    return () => {
      unsubTermos();
      unsubContratos();
    };
  }, [activeSection]);

  // Listener de auditoria (somente admin na seção Auditoria)
  useEffect(() => {
    if (activeSection !== 'auditoria' || user.role !== 'admin') return;
    setLoadingAudit(true);
    const unsubscribe = subscribeToAllAuditoria(
      (items) => {
        setAllAuditoria(items);
        setLoadingAudit(false);
      },
      () => {
        setLoadingAudit(false);
      }
    );
    return () => unsubscribe();
  }, [activeSection, user.role]);

  // Metadados de validade de documentos técnicos (subcoleção validades)
  const [allValidades, setAllValidades] = useState<
    Array<DocumentValidadeRecord & { cadastroId: string }>
  >([]);
  const [loadingValidades, setLoadingValidades] = useState(false);

  useEffect(() => {
    setLoadingValidades(true);
    const unsubscribe = subscribeToAllValidades(
      (items) => {
        setAllValidades(items);
        setLoadingValidades(false);
      },
      () => {
        setLoadingValidades(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const validadesByCadastroId = useMemo(() => {
    const map: Record<string, Array<DocumentValidadeRecord & { cadastroId: string }>> = {};
    for (const v of allValidades) {
      if (!v.cadastroId) continue;
      if (!map[v.cadastroId]) {
        map[v.cadastroId] = [];
      }
      map[v.cadastroId].push(v);
    }
    return map;
  }, [allValidades]);

  const validityAlerts = useMemo<ValidityAlertNotification[]>(() => {
    const alerts: ValidityAlertNotification[] = [];
    const recordsMap = new Map(allRecords.map((r) => [r.id, r]));

    for (const item of allValidades) {
      if (!item.cadastroId) continue;
      const reg = recordsMap.get(item.cadastroId);
      const info = calculateDocumentValidityStatus(item.tipo, item.validade);
      if (info.status === 'vencido' || info.status === 'vence_em_breve') {
        const slot = COORDINATOR_DOCUMENT_SLOTS.find((s) => s.type === item.tipo);
        alerts.push({
          cadastroId: item.cadastroId,
          cadastroNome: reg?.fullName || 'Colaborador',
          tipo: item.tipo,
          docTitulo: slot?.title || item.tipo.toUpperCase(),
          status: info.status,
          diasAtraso: info.diasAtraso,
          diasRestantes: info.diasRestantes,
          validadeStr: item.validade || undefined,
        });
      }
    }

    return alerts.sort((a, b) => {
      if (a.status === 'vencido' && b.status !== 'vencido') return -1;
      if (a.status !== 'vencido' && b.status === 'vencido') return 1;
      if (a.status === 'vencido' && b.status === 'vencido') {
        return (b.diasAtraso || 0) - (a.diasAtraso || 0);
      }
      return (a.diasRestantes || 0) - (b.diasRestantes || 0);
    });
  }, [allValidades, allRecords]);

  const totalVencidos = useMemo(
    () => validityAlerts.filter((a) => a.status === 'vencido').length,
    [validityAlerts]
  );

  const totalAVencer = useMemo(
    () => validityAlerts.filter((a) => a.status === 'vence_em_breve').length,
    [validityAlerts]
  );

  const newStatusCount = useMemo(
    () => allRecords.filter((item) => item.status === 'Novo').length,
    [allRecords]
  );

  const recentNewItems = useMemo(
    () => allRecords.filter((item) => item.status === 'Novo' || !item.viewed).slice(0, 6),
    [allRecords]
  );

  // KPIs para o Dashboard Início
  const kpiStats = useMemo(() => {
    const novos = allRecords.filter((r) => r.status === 'Novo').length;
    const emAnalise = allRecords.filter((r) => r.status === 'Em análise').length;
    const conferidos = allRecords.filter((r) => r.status === 'Dados conferidos').length;
    const concluidos = allRecords.filter((r) => r.status === 'Concluído').length;

    const currentMonthPrefix = getTodayISODate().slice(0, 7);
    const termosMes =
      allTerms.filter((t) => (t.createdAt || '').slice(0, 7) === currentMonthPrefix).length +
      allContratosGerados.filter((c) => (c.criadoEm || '').slice(0, 7) === currentMonthPrefix)
        .length;

    return { novos, emAnalise, conferidos, concluidos, termosMes };
  }, [allRecords, allTerms, allContratosGerados]);

  // Dados dos gráficos (últimos 7 dias + distribuição por função)
  const last7DaysChart = useMemo(() => {
    const todayStr = getTodayISODate();
    const [y, m, d] = todayStr.split('-').map(Number);
    const baseUtc = new Date(Date.UTC(y, m - 1, d));
    const days: Array<{ iso: string; label: string; count: number }> = [];

    for (let i = 6; i >= 0; i--) {
      const dt = new Date(baseUtc);
      dt.setUTCDate(dt.getUTCDate() - i);
      const iso = dt.toISOString().slice(0, 10);
      const label = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
      days.push({ iso, label, count: 0 });
    }

    const map = new Map(days.map((day) => [day.iso, day]));
    for (const rec of allRecords) {
      const key = (rec.registrationDate || rec.createdAt || '').slice(0, 10);
      const bucket = map.get(key);
      if (bucket) bucket.count += 1;
    }

    const maxCount = Math.max(1, ...days.map((day) => day.count));
    return { days, maxCount };
  }, [allRecords]);

  const roleDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const role of ROLE_OPTIONS) {
      counts.set(role, 0);
    }
    for (const rec of allRecords) {
      const label = rec.role.trim() || 'Não informada';
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    const entries = Array.from(counts.entries()).map(([role, count]) => ({
      role,
      count,
      percent: allRecords.length > 0 ? Math.round((count / allRecords.length) * 100) : 0,
    }));
    entries.sort((a, b) => b.count - a.count);
    return entries;
  }, [allRecords]);

  const filteredRecords = useMemo(
    () =>
      filterAndSortRegistrations(allRecords, {
        search: debouncedSearch,
        roles: selectedRoles,
        maritalStatus,
        status: statusFilter,
        dateFrom,
        dateTo,
        birthPlace: debouncedBirthPlace,
        nationality: debouncedNationality,
        unseenOnly,
        sort,
        documentValidityFilter,
        validadesByCadastroId,
      }),
    [
      allRecords,
      debouncedSearch,
      selectedRoles,
      maritalStatus,
      statusFilter,
      dateFrom,
      dateTo,
      debouncedBirthPlace,
      debouncedNationality,
      unseenOnly,
      sort,
      documentValidityFilter,
      validadesByCadastroId,
    ]
  );

  const canUseFirestoreCursor =
    activeSection === 'cadastros' &&
    documentValidityFilter === 'ALL' &&
    !debouncedSearch.trim() &&
    !dateFrom &&
    !dateTo &&
    !debouncedBirthPlace.trim() &&
    !debouncedNationality.trim() &&
    selectedRoles.length <= 1;

  const cursorFilterSignature = useMemo(
    () =>
      JSON.stringify([
        statusFilter,
        selectedRoles[0] ?? '',
        maritalStatus,
        unseenOnly,
        sort,
      ]),
    [statusFilter, selectedRoles, maritalStatus, unseenOnly, sort]
  );

  const realtimeRefreshKey = useMemo(
    () => `${allRecords.length}:${allRecords[0]?.updatedAt || ''}:${retryCounter}`,
    [allRecords, retryCounter]
  );

  useEffect(() => {
    if (!canUseFirestoreCursor) {
      return;
    }

    if (lastCursorSignatureRef.current !== cursorFilterSignature) {
      cursorMapRef.current = new Map([[1, null]]);
      lastCursorSignatureRef.current = cursorFilterSignature;
    }

    let cancelled = false;
    setCursorLoading(true);

    const loadCursorPage = async () => {
      try {
        // Caso o usuário abra diretamente ?page=N, avança pelos cursores até N
        let highestKnown = 1;
        for (const p of cursorMapRef.current.keys()) {
          if (p <= page && p > highestKnown) {
            highestKnown = p;
          }
        }

        for (let stepPage = highestKnown; stepPage < page; stepPage++) {
          const stepRes = await fetchCadastrosPageWithCursor({
            pageSize,
            page: stepPage,
            cursor: cursorMapRef.current.get(stepPage) ?? null,
            status: statusFilter,
            role: selectedRoles[0] || undefined,
            maritalStatus,
            unseenOnly,
            sort,
          });
          if (cancelled) return;
          if (!stepRes.hasMore) {
            setPage(stepPage);
            setCursorItems(stepRes.items);
            setCursorTotal(stepRes.totalMatching);
            return;
          }
          if (stepRes.nextCursor) {
            cursorMapRef.current.set(stepPage + 1, stepRes.nextCursor);
          }
        }

        const result = await fetchCadastrosPageWithCursor({
          pageSize,
          page,
          cursor: cursorMapRef.current.get(page) ?? null,
          status: statusFilter,
          role: selectedRoles[0] || undefined,
          maritalStatus,
          unseenOnly,
          sort,
        });

        if (cancelled) return;

        if (result.hasMore && result.nextCursor) {
          cursorMapRef.current.set(page + 1, result.nextCursor);
        }

        setCursorItems(result.items);
        setCursorTotal(result.totalMatching);
      } catch {
        if (!cancelled) {
          setCursorItems(null);
          setCursorTotal(null);
        }
      } finally {
        if (!cancelled) {
          setCursorLoading(false);
        }
      }
    };

    void loadCursorPage();

    return () => {
      cancelled = true;
    };
  }, [
    canUseFirestoreCursor,
    cursorFilterSignature,
    page,
    pageSize,
    statusFilter,
    selectedRoles,
    maritalStatus,
    unseenOnly,
    sort,
    realtimeRefreshKey,
  ]);

  const orderedIds = useMemo(
    () => filteredRecords.map((item) => item.id),
    [filteredRecords]
  );

  const usingCursorData = canUseFirestoreCursor && cursorItems !== null && cursorTotal !== null;
  const total = usingCursorData ? cursorTotal : filteredRecords.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  const items = useMemo(() => {
    if (usingCursorData) {
      return cursorItems;
    }
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [usingCursorData, cursorItems, filteredRecords, safePage, pageSize]);

  const listLoading = loading || (canUseFirestoreCursor && cursorLoading && cursorItems === null);

  const openFullscreen = useCallback(
    (id: string) => {
      setModalOrderedIds(orderedIds.length > 0 ? orderedIds : [id]);
      setFullscreenId(id);
    },
    [orderedIds]
  );

  const handleCloseFullscreen = useCallback(() => {
    setFullscreenId(null);
    setModalOrderedIds([]);
  }, []);

  const allOnPageSelected =
    items.length > 0 && items.every((item) => selectedIds.includes(item.id));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageIdSet = new Set(items.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...items.map((i) => i.id)])));
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleRoleFilter = (role: string) => {
    setPage(1);
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const applyDatePreset = (preset: 'today' | '7d' | '30d' | 'month') => {
    const range = getDateShortcutRange(preset);
    setDateFrom(range.dateFrom);
    setDateTo(range.dateTo);
    setPage(1);
  };

  const getExportTargetRecordsFromFirestore = async (): Promise<
    ContractorRegistrationDetail[]
  > => {
    const freshRecords = await fetchFilteredCadastrosFromFirestore({
      search: debouncedSearch,
      roles: selectedRoles,
      maritalStatus,
      status: statusFilter,
      dateFrom,
      dateTo,
      birthPlace: debouncedBirthPlace,
      nationality: debouncedNationality,
      unseenOnly,
      sort,
    });
    if (selectedIds.length === 0) {
      return freshRecords;
    }
    const selectedSet = new Set(selectedIds);
    return freshRecords.filter((item) => selectedSet.has(item.id));
  };

  const handleExportSpreadsheet = async (format: 'csv' | 'xlsx') => {
    setExportingSpreadsheet(format);
    try {
      const targetRecords = await getExportTargetRecordsFromFirestore();
      if (targetRecords.length === 0) {
        showToast('Nenhum cadastro disponível para exportação.', 'error');
        return;
      }

      if (format === 'csv') {
        exportRegistrationsToCsv(targetRecords);
        showToast(`Arquivo CSV exportado (${targetRecords.length} registro(s)).`);
      } else {
        exportRegistrationsToExcel(targetRecords);
        showToast(`Planilha Excel exportada (${targetRecords.length} registro(s)).`);
      }
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, 'Não foi possível exportar a planilha.'),
        'error'
      );
    } finally {
      setExportingSpreadsheet(null);
    }
  };

  const handleExportFilteredPdf = async () => {
    setExportingPdf(true);
    try {
      const targetRecords = await getExportTargetRecordsFromFirestore();
      if (targetRecords.length === 0) {
        showToast('Nenhum cadastro disponível para exportação.', 'error');
        return;
      }
      exportFilteredListToPdf(targetRecords);
      showToast(`Relatório PDF gerado (${targetRecords.length} registro(s)).`);
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, 'Não foi possível gerar o PDF.'),
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleQuickCopy = async (item: ContractorRegistrationDetail) => {
    await copyText(formatRegistrationAsText(item));
    setRowMenuId(null);
    showToast(`Dados de ${item.fullName} copiados.`);
  };

  const handleQuickStatusChange = async (
    item: ContractorRegistrationDetail,
    nextStatus: RegistrationStatus
  ) => {
    setRowMenuId(null);
    if (item.status === nextStatus) return;
    try {
      await updateCadastroStatus(item.id, item.status, nextStatus, user);
      showToast(`Status de ${item.fullName} alterado para "${nextStatus}".`);
    } catch {
      showToast('Não foi possível atualizar o status.', 'error');
    }
  };

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setSelectedRoles([]);
    setMaritalStatus('ALL');
    setStatusFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setBirthPlace('');
    setDebouncedBirthPlace('');
    setNationality('');
    setDebouncedNationality('');
    setUnseenOnly(false);
    setDocumentValidityFilter('ALL');
    setSort('registrationDate:desc');
    setPage(1);
    setSelectedIds([]);
  };

  const activeFilterChips: Array<{ key: string; label: string; onRemove: () => void }> = [];

  if (debouncedSearch.trim()) {
    activeFilterChips.push({
      key: 'search',
      label: `Busca: "${debouncedSearch.trim()}"`,
      onRemove: () => {
        setSearch('');
        setDebouncedSearch('');
        setPage(1);
      },
    });
  }

  for (const role of selectedRoles) {
    activeFilterChips.push({
      key: `role-${role}`,
      label: `Função: ${role}`,
      onRemove: () => toggleRoleFilter(role),
    });
  }

  if (maritalStatus !== 'ALL') {
    activeFilterChips.push({
      key: 'maritalStatus',
      label: `Estado Civil: ${maritalStatus}`,
      onRemove: () => {
        setMaritalStatus('ALL');
        setPage(1);
      },
    });
  }

  if (statusFilter !== 'ALL') {
    activeFilterChips.push({
      key: 'status',
      label: `Status: ${statusFilter}`,
      onRemove: () => {
        setStatusFilter('ALL');
        setPage(1);
      },
    });
  }

  if (dateFrom || dateTo) {
    const periodLabel =
      dateFrom && dateTo
        ? `Período: ${formatDateBR(dateFrom)} até ${formatDateBR(dateTo)}`
        : dateFrom
          ? `A partir de: ${formatDateBR(dateFrom)}`
          : `Até: ${formatDateBR(dateTo)}`;
    activeFilterChips.push({
      key: 'period',
      label: periodLabel,
      onRemove: () => {
        setDateFrom('');
        setDateTo('');
        setPage(1);
      },
    });
  }

  if (debouncedBirthPlace.trim()) {
    activeFilterChips.push({
      key: 'birthPlace',
      label: `Naturalidade: ${debouncedBirthPlace.trim()}`,
      onRemove: () => {
        setBirthPlace('');
        setDebouncedBirthPlace('');
        setPage(1);
      },
    });
  }

  if (debouncedNationality.trim()) {
    activeFilterChips.push({
      key: 'nationality',
      label: `Nacionalidade: ${debouncedNationality.trim()}`,
      onRemove: () => {
        setNationality('');
        setDebouncedNationality('');
        setPage(1);
      },
    });
  }

  if (unseenOnly) {
    activeFilterChips.push({
      key: 'unseenOnly',
      label: 'Apenas não vistos',
      onRemove: () => {
        setUnseenOnly(false);
        setPage(1);
      },
    });
  }

  if (documentValidityFilter !== 'ALL') {
    activeFilterChips.push({
      key: 'documentValidity',
      label:
        documentValidityFilter === 'vencidos'
          ? 'Documentos: Vencidos'
          : 'Documentos: A vencer (≤ 30 dias)',
      onRemove: () => {
        setDocumentValidityFilter('ALL');
        setPage(1);
      },
    });
  }

  const hasActiveFilters = activeFilterChips.length > 0;

  const recordsByIdMap = useMemo(
    () => new Map(allRecords.map((r) => [r.id, r])),
    [allRecords]
  );

  type UnifiedTermEntry =
    | { kind: 'desconto'; timestamp: string; colaboradorNome: string; data: DiscountTermHistoryItem }
    | { kind: 'contrato'; timestamp: string; colaboradorNome: string; data: ContratoGeradoHistoryItem };

  // Filtragem unificada de Termos e Contratos gerados
  const filteredUnifiedTerms = useMemo<UnifiedTermEntry[]>(() => {
    const entries: UnifiedTermEntry[] = [
      ...allTerms.map((t) => ({
        kind: 'desconto' as const,
        timestamp: t.createdAt || '',
        colaboradorNome: recordsByIdMap.get(t.registrationId)?.fullName || '',
        data: t,
      })),
      ...allContratosGerados.map((c) => ({
        kind: 'contrato' as const,
        timestamp: c.criadoEm || '',
        colaboradorNome:
          recordsByIdMap.get(c.cadastroId)?.fullName ||
          c.camposTemplate.COLAB_NOME ||
          c.camposTemplate.REPRESENTANTE_NOME ||
          '',
        data: c,
      })),
    ];

    entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    const q = termsSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      if (termsTypeFilter === 'desconto' && entry.kind !== 'desconto') return false;
      if (
        (termsTypeFilter === 'contrato_equipamento' || termsTypeFilter === 'termo_epi') &&
        (entry.kind !== 'contrato' || entry.data.tipo !== termsTypeFilter)
      ) {
        return false;
      }

      if (!q) return true;

      if (entry.kind === 'desconto') {
        const t = entry.data;
        return (
          entry.colaboradorNome.toLowerCase().includes(q) ||
          t.contractorCompanyName.toLowerCase().includes(q) ||
          t.contractorCnpj.toLowerCase().includes(q) ||
          t.generatedByName.toLowerCase().includes(q) ||
          t.totalValueDisplay.toLowerCase().includes(q) ||
          'termo de autorizacao de desconto'.includes(q)
        );
      }

      const c = entry.data;
      const def = getContractDefinition(c.tipo);
      const razao =
        c.camposTemplate.CONTRATADA_RAZAO_SOCIAL ||
        c.camposTemplate.PRESTADORA_RAZAO_SOCIAL ||
        '';
      const cnpj =
        c.camposTemplate.CONTRATADA_CNPJ ||
        c.camposTemplate.PRESTADORA_CNPJ ||
        '';
      const equipInfo = [
        c.camposTemplate.EQUIP_TIPO,
        c.camposTemplate.EQUIP_MARCA_MODELO,
        c.camposTemplate.EQUIP_SERIE,
      ]
        .filter(Boolean)
        .join(' ');

      return (
        entry.colaboradorNome.toLowerCase().includes(q) ||
        razao.toLowerCase().includes(q) ||
        cnpj.toLowerCase().includes(q) ||
        c.geradoPorNome.toLowerCase().includes(q) ||
        def.title.toLowerCase().includes(q) ||
        def.shortTitle.toLowerCase().includes(q) ||
        equipInfo.toLowerCase().includes(q)
      );
    });
  }, [allTerms, allContratosGerados, recordsByIdMap, termsTypeFilter, termsSearch]);

  // Filtragem de Auditoria
  const filteredAuditoria = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return allAuditoria;
    return allAuditoria.filter(
      (a) =>
        a.nome.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.acao.toLowerCase().includes(q) ||
        formatAuditActionLabel(a.acao).toLowerCase().includes(q) ||
        (a.detalhes?.resumo || '').toLowerCase().includes(q)
    );
  }, [allAuditoria, auditSearch]);

  const handleRedownloadTerm = async (term: DiscountTermHistoryItem, format: 'docx' | 'pdf') => {
    setRedownloadingKey(`${term.id}:${format}`);
    try {
      if (format === 'docx') {
        await exportDiscountTermToDocx(
          term.templateFields,
          term.contractorCompanyName,
          term.selectedDocuments
        );
      } else {
        exportDiscountTermToPdf(
          term.templateFields,
          term.contractorCompanyName,
          term.selectedDocuments
        );
      }
      if (term.registrationId) {
        await recordTermRedownloadAudit({
          cadastroId: term.registrationId,
          termoId: term.id,
          format,
          actor: user,
        }).catch(() => {});
      }
      showToast(
        format === 'docx'
          ? 'Termo em Word (.docx) baixado.'
          : 'Termo em PDF baixado.'
      );
    } finally {
      setRedownloadingKey(null);
    }
  };

  const handleRedownloadContrato = async (
    item: ContratoGeradoHistoryItem,
    format: 'docx' | 'pdf'
  ) => {
    const def = getContractDefinition(item.tipo);
    const colaboradorNome = recordsByIdMap.get(item.cadastroId)?.fullName;
    const nameHint =
      item.camposTemplate.CONTRATADA_RAZAO_SOCIAL ||
      item.camposTemplate.PRESTADORA_RAZAO_SOCIAL ||
      colaboradorNome ||
      'ameta';
    setRedownloadingKey(`${item.id}:${format}`);
    try {
      if (format === 'docx') {
        await exportContractToDocx(item.tipo, item.camposTemplate, nameHint);
      } else {
        const templateBuffer = await fetchContractTemplateBuffer(def.templateUrl);
        const blob = await renderContractPdf(templateBuffer, item.camposTemplate);
        triggerBlobDownload(blob, buildContractFileName(item.tipo, nameHint, 'pdf'));
      }
      await recordContratoRedownloadAudit({
        cadastroId: item.cadastroId,
        contratoId: item.id,
        tipo: item.tipo,
        format,
        actor: user,
        razaoSocialHint: nameHint,
      }).catch(() => {});
      showToast(
        `${def.shortTitle} em ${format === 'docx' ? 'Word (.docx)' : 'PDF'} baixado.`
      );
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, `Não foi possível baixar ${def.shortTitle}.`),
        'error'
      );
    } finally {
      setRedownloadingKey(null);
    }
  };

  const handleDeleteContrato = async () => {
    if (!confirmDeleteContrato || user.role !== 'admin') return;
    setDeletingContratoId(confirmDeleteContrato.id);
    try {
      await deleteContratoGeradoWithAudit({
        contratoId: confirmDeleteContrato.id,
        cadastroId: confirmDeleteContrato.cadastroId,
        tipo: confirmDeleteContrato.tipo,
        actor: user,
      });
      showToast('Registro removido do histórico.', 'info');
      setConfirmDeleteContrato(null);
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, 'Não foi possível excluir o registro.'),
        'error'
      );
    } finally {
      setDeletingContratoId(null);
    }
  };

  // Configura título, subtítulo e ações por seção
  const sectionMeta: Record<
    AdminDashboardPageProps['activeSection'],
    { title: string; subtitle: string; crumb: string }
  > = {
    inicio: {
      title: `Olá, ${user.nome.split(' ')[0]}`,
      subtitle: 'Visão geral em tempo real dos cadastros de prestadores e termos emitidos.',
      crumb: 'Início',
    },
    cadastros: {
      title: 'Cadastros Recebidos',
      subtitle: !loading
        ? `${total} ${total === 1 ? 'cadastro encontrado' : 'cadastros encontrados'}${
            selectedIds.length > 0 ? ` · ${selectedIds.length} selecionado(s)` : ''
          }`
        : 'Carregando cadastros em tempo real...',
      crumb: 'Cadastros',
    },
    termos: {
      title: 'Termos Gerados',
      subtitle:
        'Histórico consolidado de Termos de Desconto, Contratos de Equipamento e Termos de EPI emitidos pela equipe.',
      crumb: 'Termos gerados',
    },
    auditoria: {
      title: 'Auditoria do Painel',
      subtitle: 'Registro cronológico de acessos, alterações de fichas e emissão de termos.',
      crumb: 'Auditoria',
    },
    configuracoes: {
      title: 'Configurações',
      subtitle: 'Preferências visuais da sua conta no painel administrativo Ameta.',
      crumb: 'Configurações',
    },
  };

  const currentMeta = sectionMeta[activeSection];

  const cadastrosHeaderActions =
    activeSection === 'cadastros' ? (
      <>
        <button
          type="button"
          onClick={() => void handleExportSpreadsheet('csv')}
          disabled={listLoading || total === 0 || exportingSpreadsheet !== null || exportingPdf}
          className="ameta-btn-interactive inline-flex h-10 items-center gap-2 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {exportingSpreadsheet === 'csv' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          )}
          <span>{selectedIds.length > 0 ? `CSV (${selectedIds.length})` : 'Exportar CSV'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleExportFilteredPdf()}
          disabled={listLoading || total === 0 || exportingPdf || exportingSpreadsheet !== null}
          className="ameta-btn-interactive inline-flex h-10 items-center gap-2 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {exportingPdf ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
          )}
          <span>
            {selectedIds.length > 0 ? `Exportar PDF (${selectedIds.length})` : 'Exportar PDF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleExportSpreadsheet('xlsx')}
          disabled={listLoading || total === 0 || exportingSpreadsheet !== null || exportingPdf}
          className="ameta-btn-interactive inline-flex h-10 items-center gap-2 px-4 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white shadow-sm disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {exportingSpreadsheet === 'xlsx' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5eead4]" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#5eead4]" aria-hidden="true" />
          )}
          <span>
            {selectedIds.length > 0 ? `Exportar Excel (${selectedIds.length})` : 'Exportar Excel'}
          </span>
        </button>
      </>
    ) : undefined;

  const pickerMatches = useMemo(() => {
    const q = termPickerSearch.trim().toLowerCase();
    const list = q
      ? allRecords.filter(
          (r) =>
            r.fullName.toLowerCase().includes(q) ||
            r.cnpj.toLowerCase().includes(q) ||
            r.cpf.toLowerCase().includes(q)
        )
      : allRecords;
    return list.slice(0, 12);
  }, [allRecords, termPickerSearch]);

  return (
    <AdminLayout
      user={user}
      activeNav={activeSection}
      pageTitle={currentMeta.title}
      pageSubtitle={currentMeta.subtitle}
      breadcrumbs={
        activeSection === 'inicio'
          ? [{ label: 'Painel Ameta' }, { label: 'Início' }]
          : [{ label: 'Painel Ameta', path: '/admin' }, { label: currentMeta.crumb }]
      }
      headerActions={cadastrosHeaderActions}
      globalSearch={
        activeSection === 'cadastros'
          ? search
          : activeSection === 'termos'
            ? termsSearch
            : activeSection === 'auditoria'
              ? auditSearch
              : ''
      }
      onGlobalSearchChange={(val) => {
        if (activeSection === 'cadastros') {
          setSearch(val);
          setPage(1);
        } else if (activeSection === 'termos') {
          setTermsSearch(val);
        } else if (activeSection === 'auditoria') {
          setAuditSearch(val);
        }
      }}
      onGlobalSearchSubmit={(val) => {
        if (activeSection !== 'cadastros') {
          setSearch(val);
          setDebouncedSearch(val);
          setPage(1);
          onNavigate(`/admin/cadastros${val.trim() ? `?q=${encodeURIComponent(val.trim())}` : ''}`);
        }
      }}
      newCount={newStatusCount}
      recentNewItems={recentNewItems}
      validityAlertCount={validityAlerts.length}
      validityAlerts={validityAlerts}
      onOpenRegistration={(id) => openFullscreen(id)}
      isDark={isDark}
      onToggleTheme={onToggleTheme}
      onLogout={onLogout}
      onNavigate={onNavigate}
    >
      {/* Aviso flutuante em tempo real quando chega novo cadastro */}
      {newArrivalToast && (
        <div
          role="status"
          className="mb-5 rounded-[12px] border border-[#229A9A]/40 bg-[#229A9A]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 animate-toast-in"
        >
          <div className="flex items-center gap-2.5 text-sm text-[var(--text-primary)]">
            <Bell className="h-4 w-4 text-[#229A9A] shrink-0" aria-hidden="true" />
            <span>
              Novo cadastro recebido: <strong>{newArrivalToast.fullName}</strong>
              {newArrivalToast.role ? ` (${newArrivalToast.role})` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const targetId = newArrivalToast.id;
                setNewArrivalToast(null);
                openFullscreen(targetId);
              }}
              className="ameta-btn-interactive inline-flex h-9 items-center px-3.5 rounded-[8px] bg-[#1F2E85] hover:bg-[#2536A8] text-white text-xs font-semibold"
            >
              Abrir ficha
            </button>
            <button
              type="button"
              onClick={() => setNewArrivalToast(null)}
              aria-label="Dispensar aviso"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== SEÇÃO: INÍCIO (DASHBOARD) ==================== */}
      {activeSection === 'inicio' && (
        <div className="space-y-6">
          {/* Banner de alerta de validade de documentos do colaborador */}
          {(totalVencidos > 0 || totalAVencer > 0) && (
            <div
              role="alert"
              className={`rounded-[12px] p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-toast-in ${
                totalVencidos > 0
                  ? 'border-red-500/40 bg-red-500/10 text-red-950 dark:text-red-100'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100'
              }`}
            >
              <div className="flex items-start gap-3">
                {totalVencidos > 0 ? (
                  <AlertCircle
                    className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {totalVencidos > 0
                      ? `${totalVencidos} documento(s) do colaborador vencido(s)`
                      : `${totalAVencer} documento(s) do colaborador a vencer em até 30 dias`}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {totalVencidos > 0 && totalAVencer > 0
                      ? `Há ${totalVencidos} documento(s) vencido(s) e ${totalAVencer} a vencer nos próximos 30 dias. Revise a documentação técnica da equipe.`
                      : totalVencidos > 0
                        ? `Há ${totalVencidos} documento(s) técnico(s) com prazo expirado que necessitam de renovação imediata.`
                        : `Há ${totalAVencer} documento(s) técnico(s) que expiram dentro dos próximos 30 dias.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {totalVencidos > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDocumentValidityFilter('vencidos');
                      setPage(1);
                      onNavigate('/admin/cadastros?documentos=vencidos');
                    }}
                    className="ameta-btn-interactive inline-flex h-9 items-center px-3.5 rounded-[8px] bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-sm"
                  >
                    Ver documentos vencidos
                  </button>
                )}
                {totalAVencer > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDocumentValidityFilter('a_vencer');
                      setPage(1);
                      onNavigate('/admin/cadastros?documentos=a_vencer');
                    }}
                    className="ameta-btn-interactive inline-flex h-9 items-center px-3.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] shadow-sm"
                  >
                    Ver a vencer (≤ 30 dias)
                  </button>
                )}
              </div>
            </div>
          )}
          {/* 5 KPI Cards animados */}
          <section
            aria-label="Indicadores principais"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
          >
            {[
              {
                label: 'Novos cadastros',
                value: kpiStats.novos,
                icon: Sparkles,
                accent: 'bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]',
                valueColor: 'text-[#1F2E85] dark:text-[#8fa2ff]',
                onClick: () => {
                  setStatusFilter('Novo');
                  setPage(1);
                  onNavigate('/admin/cadastros?status=Novo');
                },
              },
              {
                label: 'Em análise',
                value: kpiStats.emAnalise,
                icon: Clock,
                accent: 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
                valueColor: 'text-[var(--status-warning)]',
                onClick: () => {
                  setStatusFilter('Em análise');
                  setPage(1);
                  onNavigate('/admin/cadastros?status=Em%20an%C3%A1lise');
                },
              },
              {
                label: 'Dados conferidos',
                value: kpiStats.conferidos,
                icon: FileCheck2,
                accent: 'bg-[#229A9A]/15 text-[#229A9A]',
                valueColor: 'text-[#229A9A]',
                onClick: () => {
                  setStatusFilter('Dados conferidos');
                  setPage(1);
                  onNavigate('/admin/cadastros?status=Dados%20conferidos');
                },
              },
              {
                label: 'Concluídos',
                value: kpiStats.concluidos,
                icon: CheckCircle2,
                accent: 'bg-[var(--status-success-bg)] text-[var(--status-success)]',
                valueColor: 'text-[var(--status-success)]',
                onClick: () => {
                  setStatusFilter('Concluído');
                  setPage(1);
                  onNavigate('/admin/cadastros?status=Conclu%C3%ADdo');
                },
              },
              {
                label: 'Termos no mês',
                value: kpiStats.termosMes,
                icon: ScrollText,
                accent: 'bg-[#1F2E85]/10 text-[#1F2E85] dark:bg-[#229A9A]/20 dark:text-[#5eead4]',
                valueColor: 'text-[var(--text-primary)]',
                onClick: () => onNavigate('/admin/termos'),
              },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <button
                  key={kpi.label}
                  type="button"
                  onClick={kpi.onClick}
                  className="ameta-btn-interactive text-left bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-5 shadow-[var(--shadow-card)] hover:border-[#229A9A]/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                      {kpi.label}
                    </span>
                    <span
                      className={`h-9 w-9 rounded-[10px] flex items-center justify-center shrink-0 ${kpi.accent}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                  <p className={`mt-3 text-3xl font-bold tabular-nums ${kpi.valueColor}`}>
                    {loading ? '—' : <AnimatedCounter value={kpi.value} />}
                  </p>
                </button>
              );
            })}
          </section>

          {/* Atalhos rápidos */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/admin/cadastros')}
              className="ameta-btn-interactive flex items-center justify-between gap-4 p-5 rounded-[12px] bg-[#1F2E85] hover:bg-[#2536A8] text-white shadow-[var(--shadow-card)] text-left"
            >
              <div>
                <p className="font-display text-base font-bold">Ver todos os cadastros</p>
                <p className="text-xs text-white/80 mt-0.5 tabular-nums">
                  {allRecords.length} registro(s) no total
                </p>
              </div>
              <span className="h-10 w-10 rounded-[10px] bg-white/15 flex items-center justify-center shrink-0">
                <ClipboardList className="h-5 w-5 text-[#5eead4]" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              disabled={allRecords.length === 0}
              onClick={() => setTermPickerOpen(true)}
              className="ameta-btn-interactive flex items-center justify-between gap-4 p-5 rounded-[12px] bg-[var(--surface-card)] border border-[var(--border-default)] hover:border-[#229A9A] text-[var(--text-primary)] shadow-[var(--shadow-card)] text-left disabled:opacity-50"
            >
              <div>
                <p className="font-display text-base font-bold">Gerar termo</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Emitir autorização em PDF ou Word
                </p>
              </div>
              <span className="h-10 w-10 rounded-[10px] bg-[#229A9A]/15 text-[#229A9A] flex items-center justify-center shrink-0">
                <ScrollText className="h-5 w-5" aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              disabled={allRecords.length === 0 || exportingSpreadsheet !== null}
              onClick={async () => {
                setExportingSpreadsheet('xlsx');
                try {
                  const freshRecords = await fetchFilteredCadastrosFromFirestore({
                    sort: 'registrationDate:desc',
                  });
                  if (freshRecords.length === 0) {
                    showToast('Nenhum cadastro disponível para exportação.', 'error');
                    return;
                  }
                  exportRegistrationsToExcel(freshRecords);
                  showToast(`Planilha Excel exportada (${freshRecords.length} registro(s)).`);
                } catch (err) {
                  showToast(
                    extractFriendlyFirestoreMessage(err, 'Não foi possível exportar a planilha.'),
                    'error'
                  );
                } finally {
                  setExportingSpreadsheet(null);
                }
              }}
              className="ameta-btn-interactive flex items-center justify-between gap-4 p-5 rounded-[12px] bg-[var(--surface-card)] border border-[var(--border-default)] hover:border-[#1F2E85] text-[var(--text-primary)] shadow-[var(--shadow-card)] text-left disabled:opacity-50"
            >
              <div>
                <p className="font-display text-base font-bold">Exportar</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Baixar planilha Excel completa (.xlsx)
                </p>
              </div>
              <span className="h-10 w-10 rounded-[10px] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff] flex items-center justify-center shrink-0">
                {exportingSpreadsheet === 'xlsx' ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
            </button>
          </section>

          {/* Gráficos SVG com cores da marca + Últimos cadastros */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Gráfico 1: Cadastros nos últimos 7 dias */}
            <section className="lg:col-span-7 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-5 sm:p-6 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-2 mb-5">
                <div>
                  <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Cadastros por período
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Entradas nos últimos 7 dias
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#229A9A] tabular-nums">
                  {last7DaysChart.days.reduce((acc, d) => acc + d.count, 0)} recente(s)
                </span>
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox="0 0 560 190"
                  role="img"
                  aria-label="Gráfico de cadastros nos últimos 7 dias"
                  className="w-full h-48 min-w-[380px]"
                >
                  <defs>
                    <linearGradient id="ametaBarGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#229A9A" />
                      <stop offset="100%" stopColor="#1F2E85" />
                    </linearGradient>
                  </defs>
                  {[0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = 148 - ratio * 116;
                    return (
                      <line
                        key={ratio}
                        x1="20"
                        y1={y}
                        x2="540"
                        y2={y}
                        stroke="currentColor"
                        className="text-[var(--border-default)]"
                        strokeDasharray="3 3"
                      />
                    );
                  })}
                  {last7DaysChart.days.map((day, idx) => {
                    const slotWidth = 520 / 7;
                    const barWidth = 34;
                    const x = 20 + idx * slotWidth + (slotWidth - barWidth) / 2;
                    const barHeight = Math.max(
                      day.count > 0 ? 12 : 4,
                      Math.round((day.count / last7DaysChart.maxCount) * 114)
                    );
                    const y = 148 - barHeight;
                    return (
                      <g key={day.iso}>
                        <rect
                          x={x}
                          y={y}
                          width={barWidth}
                          height={barHeight}
                          rx="6"
                          fill={day.count > 0 ? 'url(#ametaBarGrad)' : 'var(--border-default)'}
                        />
                        <text
                          x={x + barWidth / 2}
                          y={y - 7}
                          textAnchor="middle"
                          className="fill-[var(--text-primary)] text-[11px] font-bold tabular-nums"
                        >
                          {day.count}
                        </text>
                        <text
                          x={x + barWidth / 2}
                          y={170}
                          textAnchor="middle"
                          className="fill-[var(--text-muted)] text-[11px] font-medium tabular-nums"
                        >
                          {day.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </section>

            {/* Gráfico 2: Distribuição por função */}
            <section className="lg:col-span-5 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-5 sm:p-6 shadow-[var(--shadow-card)]">
              <div className="mb-5">
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Distribuição por função
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Participação de cada especialidade
                </p>
              </div>

              <div className="space-y-4">
                {roleDistribution.map((item, idx) => {
                  const barColors = [
                    'bg-[#1F2E85]',
                    'bg-[#229A9A]',
                    'bg-[#2536A8]',
                    'bg-[#1E9E6A]',
                  ];
                  return (
                    <div key={item.role} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {item.role}
                        </span>
                        <span className="text-[var(--text-secondary)] tabular-nums shrink-0">
                          <strong className="text-[var(--text-primary)]">{item.count}</strong> (
                          {item.percent}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            barColors[idx % barColors.length]
                          }`}
                          style={{ width: `${Math.max(item.count > 0 ? 4 : 0, item.percent)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Lista clicável de últimos cadastros */}
          <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
            <div className="px-5 py-4 border-b border-[var(--border-default)] flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Últimos cadastros
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Clique em um registro para abrir a ficha completa
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/admin/cadastros')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
              >
                <span>Ver lista completa</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {loading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-[10px] bg-[var(--surface-subtle)] animate-pulse"
                  />
                ))}
              </div>
            ) : allRecords.length === 0 ? (
              <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                Nenhum cadastro recebido até o momento.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {allRecords.slice(0, 6).map((item) => {
                  const isUnseen = !item.viewed;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openFullscreen(item.id)}
                        className="w-full px-5 py-3.5 text-left hover:bg-[var(--surface-hover)] transition-colors flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-sm text-[var(--text-primary)] truncate ${
                                isUnseen ? 'font-bold' : 'font-semibold'
                              }`}
                            >
                              {item.fullName}
                            </span>
                            {isUnseen && (
                              <span className="px-2 py-0.5 rounded-[6px] bg-[#229A9A] text-white text-[10.5px] font-bold">
                                Novo
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                            {item.role ? `${item.role} · ` : ''}CPF{' '}
                            <span className="font-mono tabular-nums">
                              {maskCPFForList(item.cpf)}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-[6px] border text-[11px] font-semibold ${getStatusBadgeClasses(
                              item.status
                            )}`}
                          >
                            {item.status}
                          </span>
                          <span className="text-xs tabular-nums text-[var(--text-muted)]">
                            {formatDateBR(item.registrationDate)}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ==================== SEÇÃO: CADASTROS ==================== */}
      {activeSection === 'cadastros' && (
        <div className="space-y-5">
          {/* Barra superior da listagem: contador Novos + toggle filtros + toggle Tabela/Cartões */}
          <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search
                    className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-search"
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Nome, CPF, RG, CNPJ, e-mail ou telefone..."
                    aria-label="Busca geral de cadastros"
                    className="w-full h-11 pl-10 pr-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15"
                  />
                </div>

                {!loading && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter(statusFilter === 'Novo' ? 'ALL' : 'Novo');
                      setPage(1);
                    }}
                    className={`inline-flex h-11 items-center gap-2 px-3.5 rounded-[10px] border text-xs font-semibold transition-colors tabular-nums ${
                      statusFilter === 'Novo'
                        ? 'border-[#229A9A] bg-[#229A9A] text-white'
                        : 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)] hover:opacity-90'
                    }`}
                  >
                    <span>Novos: {newStatusCount}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFiltersOpen((prev) => !prev)}
                  aria-expanded={filtersOpen}
                  className={`ameta-btn-interactive inline-flex h-11 items-center gap-2 px-3.5 rounded-[10px] border text-xs font-semibold whitespace-nowrap ${
                    filtersOpen || hasActiveFilters
                      ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]'
                      : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filtros</span>
                  {activeFilterChips.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[#1F2E85] text-white text-[10.5px] font-bold tabular-nums">
                      {activeFilterChips.length}
                    </span>
                  )}
                </button>

                {/* Alternância Tabela / Cartões */}
                <div
                  role="group"
                  aria-label="Modo de visualização"
                  className="inline-flex rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] p-1"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-pressed={viewMode === 'table'}
                    className={`inline-flex h-9 items-center gap-1.5 px-3 rounded-[7px] text-xs font-semibold transition-colors ${
                      viewMode === 'table'
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Tabela</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    aria-pressed={viewMode === 'cards'}
                    className={`inline-flex h-9 items-center gap-1.5 px-3 rounded-[7px] text-xs font-semibold transition-colors ${
                      viewMode === 'cards'
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Cartões</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Painel retrátil de filtros detalhados */}
            {filtersOpen && (
              <div className="pt-4 border-t border-[var(--border-default)] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  {/* Seleção múltipla de Função */}
                  <div className="lg:col-span-3 relative" ref={roleMenuRef}>
                    <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Função
                    </span>
                    <button
                      type="button"
                      aria-expanded={roleMenuOpen}
                      onClick={() => setRoleMenuOpen((prev) => !prev)}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-left text-[var(--text-primary)] flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        {selectedRoles.length === 0
                          ? 'Todas as funções'
                          : selectedRoles.length === 1
                            ? selectedRoles[0]
                            : `${selectedRoles.length} funções selecionadas`}
                      </span>
                      <ChevronDown
                        className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>

                    {roleMenuOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] shadow-[var(--shadow-elevated)] p-2 space-y-1">
                        {ROLE_OPTIONS.map((role) => {
                          const checked = selectedRoles.includes(role);
                          return (
                            <label
                              key={role}
                              className="flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] hover:bg-[var(--surface-hover)] cursor-pointer text-sm text-[var(--text-primary)]"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRoleFilter(role)}
                                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[#1F2E85]"
                              />
                              <span>{role}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-marital-status"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Estado Civil
                    </label>
                    <select
                      id="filter-marital-status"
                      value={maritalStatus}
                      onChange={(e) => {
                        setMaritalStatus(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)]"
                    >
                      <option value="ALL">Todos</option>
                      {MARITAL_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-status"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Status
                    </label>
                    <select
                      id="filter-status"
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)]"
                    >
                      <option value="ALL">Todos os status</option>
                      {REGISTRATION_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-3">
                    <label
                      htmlFor="filter-doc-validity"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Situação dos Documentos
                    </label>
                    <select
                      id="filter-doc-validity"
                      value={documentValidityFilter}
                      onChange={(e) => {
                        setDocumentValidityFilter(
                          e.target.value as 'ALL' | 'a_vencer' | 'vencidos'
                        );
                        setPage(1);
                      }}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)]"
                    >
                      <option value="ALL">Todos os documentos</option>
                      <option value="a_vencer">Com documentos a vencer (≤ 30 dias)</option>
                      <option value="vencidos">Com documentos vencidos</option>
                    </select>
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="sort-select"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Ordenar por
                    </label>
                    <select
                      id="sort-select"
                      value={sort}
                      onChange={(e) => {
                        setSort(e.target.value as SortOption);
                        setPage(1);
                      }}
                      className="w-full h-10 px-2.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)]"
                    >
                      <option value="registrationDate:desc">Mais recente</option>
                      <option value="registrationDate:asc">Mais antiga</option>
                      <option value="fullName:asc">Nome (A–Z)</option>
                      <option value="fullName:desc">Nome (Z–A)</option>
                      <option value="status:asc">Status</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-date-from"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Cadastro de
                    </label>
                    <input
                      id="filter-date-from"
                      type="date"
                      value={dateFrom}
                      onChange={(e) => {
                        setDateFrom(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm tabular-nums text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-date-to"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Até
                    </label>
                    <input
                      id="filter-date-to"
                      type="date"
                      value={dateTo}
                      onChange={(e) => {
                        setDateTo(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm tabular-nums text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-4">
                    <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Atalhos de período
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'today', label: 'Hoje' },
                          { id: '7d', label: 'Últimos 7 dias' },
                          { id: '30d', label: 'Últimos 30 dias' },
                          { id: 'month', label: 'Este mês' },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyDatePreset(preset.id)}
                          className="h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-birthplace"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Naturalidade
                    </label>
                    <input
                      id="filter-birthplace"
                      type="text"
                      value={birthPlace}
                      onChange={(e) => {
                        setBirthPlace(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Ex: São Paulo"
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label
                      htmlFor="filter-nationality"
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Nacionalidade
                    </label>
                    <input
                      id="filter-nationality"
                      type="text"
                      value={nationality}
                      onChange={(e) => {
                        setNationality(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Ex: Brasileira"
                      className="w-full h-10 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-[var(--text-primary)] select-none">
                    <input
                      type="checkbox"
                      checked={unseenOnly}
                      onChange={(e) => {
                        setUnseenOnly(e.target.checked);
                        setPage(1);
                      }}
                      className="h-4 w-4 rounded border-[var(--border-strong)] accent-[#1F2E85]"
                    />
                    <span>Apenas não vistos</span>
                  </label>

                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
                    >
                      Limpar seleção ({selectedIds.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Chips de filtros ativos */}
            {hasActiveFilters && (
              <div className="pt-3 border-t border-[var(--border-default)] flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] mr-1">
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filtros ativos:</span>
                </span>
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.onRemove}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border border-[var(--border-default)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] transition-colors"
                  >
                    <span>{chip.label}</span>
                    <X className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline ml-1"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Limpar filtros</span>
                </button>
              </div>
            )}
          </div>

          {/* Lista (Tabela ou Cartões) */}
          <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
            {error ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[var(--status-error)]">{error}</p>
                <button
                  type="button"
                  onClick={() => setRetryCounter((c) => c + 1)}
                  className="mt-3 inline-flex h-10 items-center px-4 rounded-[10px] bg-[#1F2E85] text-white text-xs font-semibold"
                >
                  Tentar novamente
                </button>
              </div>
            ) : listLoading ? (
              <div className="divide-y divide-[var(--border-default)]">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="px-4 py-4 flex items-center gap-4 animate-pulse">
                    <div className="h-4 w-4 rounded bg-[var(--surface-subtle)]" />
                    <div className="h-4 w-52 rounded bg-[var(--surface-subtle)]" />
                    <div className="h-4 w-36 rounded bg-[var(--surface-subtle)] hidden md:block" />
                    <div className="h-4 w-28 rounded bg-[var(--surface-subtle)] hidden lg:block" />
                    <div className="ml-auto h-8 w-24 rounded bg-[var(--surface-subtle)]" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="p-12 text-center max-w-md mx-auto">
                <svg
                  viewBox="0 0 120 90"
                  aria-hidden="true"
                  className="w-24 h-20 mx-auto mb-4 text-[#229A9A]"
                >
                  <rect
                    x="22"
                    y="12"
                    width="54"
                    height="66"
                    rx="8"
                    fill="var(--surface-subtle)"
                    stroke="var(--border-strong)"
                    strokeWidth="2"
                  />
                  <line
                    x1="34"
                    y1="30"
                    x2="64"
                    y2="30"
                    stroke="var(--border-strong)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <line
                    x1="34"
                    y1="42"
                    x2="58"
                    y2="42"
                    stroke="var(--border-strong)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <polygon points="84,34 98,48 84,62 70,48" fill="#1F2E85" opacity="0.9" />
                  <polygon points="94,40 106,52 94,64 82,52" fill="#229A9A" opacity="0.9" />
                </svg>
                <p className="font-display text-base font-bold text-[var(--text-primary)]">
                  Nenhum cadastro encontrado
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {hasActiveFilters
                    ? 'Nenhum prestador corresponde aos filtros selecionados.'
                    : 'Quando prestadores enviarem o formulário público, os registros aparecerão aqui em tempo real.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="ameta-btn-interactive mt-4 inline-flex h-10 items-center gap-1.5 px-4 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Limpar filtros</span>
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <div className="overflow-x-auto max-h-[68vh]">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] border-b border-[var(--border-default)] text-[12px] font-semibold text-[var(--text-secondary)]">
                    <tr>
                      <th className="py-3.5 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allOnPageSelected}
                          onChange={toggleSelectAllOnPage}
                          aria-label="Selecionar todos nesta página"
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[#1F2E85]"
                        />
                      </th>
                      <th className="py-3.5 px-3 whitespace-nowrap">Nome Completo</th>
                      <th className="py-3.5 px-3 whitespace-nowrap">Função</th>
                      <th className="py-3.5 px-3 whitespace-nowrap">Data</th>
                      <th className="py-3.5 px-3 whitespace-nowrap">Status</th>
                      <th className="py-3.5 px-3 whitespace-nowrap">CPF</th>
                      <th className="py-3.5 px-3 whitespace-nowrap">RG</th>
                      <th className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)] text-[13px]">
                    {items.map((item) => {
                      const isChecked = selectedIds.includes(item.id);
                      const isUnseen = !item.viewed;
                      const isMenuOpen = rowMenuId === item.id;
                      return (
                        <tr
                          key={item.id}
                          className="group hover:bg-[var(--surface-hover)] transition-colors"
                        >
                          <td className="py-3 pl-4 pr-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleRowSelection(item.id)}
                              aria-label={`Selecionar ${item.fullName}`}
                              className="h-4 w-4 rounded border-[var(--border-strong)] accent-[#1F2E85]"
                            />
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openFullscreen(item.id)}
                                className={`text-left hover:text-[var(--brand-royal)] dark:hover:text-[#8fa2ff] hover:underline text-[var(--text-primary)] ${
                                  isUnseen ? 'font-bold' : 'font-medium'
                                }`}
                              >
                                {item.fullName}
                              </button>
                              {isUnseen && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-[#229A9A] text-white text-[10px] font-bold">
                                  Novo
                                </span>
                              )}
                              <RegistrationValidityBadge
                                validades={validadesByCadastroId[item.id]}
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                            {item.role || <span className="text-[var(--text-muted)]">—</span>}
                          </td>
                          <td className="py-3 px-3 tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                            {formatDateBR(item.registrationDate)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-[6px] border text-[11px] font-semibold ${getStatusBadgeClasses(
                                item.status
                              )}`}
                            >
                              {item.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                            {maskCPFForList(item.cpf)}
                          </td>
                          <td className="py-3 px-3 font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                            {maskRGForList(item.rg)}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div
                              data-row-menu
                              className="relative inline-flex items-center justify-end gap-1.5"
                            >
                              <button
                                type="button"
                                onClick={() => void handleQuickCopy(item)}
                                title="Copiar dados"
                                aria-label={`Copiar dados de ${item.fullName}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-opacity"
                              >
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setQuickTermRecord(item)}
                                title="Gerar termo"
                                aria-label={`Gerar termo para ${item.fullName}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[#229A9A] hover:bg-[var(--surface-hover)] transition-opacity"
                              >
                                <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openFullscreen(item.id)}
                                className="inline-flex h-8 items-center px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors whitespace-nowrap"
                              >
                                Abrir ficha
                              </button>
                              <button
                                type="button"
                                aria-label={`Mais ações para ${item.fullName}`}
                                aria-expanded={isMenuOpen}
                                onClick={() =>
                                  setRowMenuId((prev) => (prev === item.id ? null : item.id))
                                }
                                className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                              >
                                <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>

                              {isMenuOpen && (
                                <div className="absolute right-0 top-9 z-30 w-52 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] shadow-[var(--shadow-elevated)] p-1.5 text-left">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRowMenuId(null);
                                      openFullscreen(item.id);
                                    }}
                                    className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                  >
                                    <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Abrir ficha</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleQuickCopy(item)}
                                    className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                  >
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Copiar dados</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRowMenuId(null);
                                      exportRegistrationToPdf(item);
                                      showToast('PDF da ficha gerado.');
                                    }}
                                    className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                  >
                                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Baixar ficha (PDF)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRowMenuId(null);
                                      exportRegistrationToDocx(item);
                                      showToast('Word (.docx) da ficha gerado.');
                                    }}
                                    className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                  >
                                    <Download className="h-3.5 w-3.5 text-[#1F2E85] dark:text-[#8fa2ff]" aria-hidden="true" />
                                    <span>Baixar ficha (Word)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRowMenuId(null);
                                      setQuickTermRecord(item);
                                    }}
                                    className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                  >
                                    <ScrollText className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
                                    <span>Gerar termo de desconto</span>
                                  </button>
                                  {CONTRACT_LIST.map((def) => (
                                    <button
                                      key={def.id}
                                      type="button"
                                      onClick={() => {
                                        setRowMenuId(null);
                                        setQuickContractModal({
                                          contractId: def.id,
                                          registration: item,
                                        });
                                      }}
                                      className="w-full px-3 h-9 rounded-[7px] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-2"
                                    >
                                      <FileText className="h-3.5 w-3.5 text-[#1F2E85] dark:text-[#8fa2ff]" aria-hidden="true" />
                                      <span className="truncate">{def.shortTitle}</span>
                                    </button>
                                  ))}
                                  <div className="my-1 border-t border-[var(--border-default)]" />
                                  <p className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                    Mudar status
                                  </p>
                                  {REGISTRATION_STATUS_OPTIONS.map((st) => (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => void handleQuickStatusChange(item, st)}
                                      className={`w-full px-3 h-8 rounded-[7px] text-xs flex items-center justify-between hover:bg-[var(--surface-hover)] ${
                                        item.status === st
                                          ? 'font-bold text-[#229A9A]'
                                          : 'text-[var(--text-secondary)]'
                                      }`}
                                    >
                                      <span>{st}</span>
                                      {item.status === st && <span>•</span>}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Visualização em Cartões */
              <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {items.map((item) => {
                  const isChecked = selectedIds.includes(item.id);
                  const isUnseen = !item.viewed;
                  return (
                    <article
                      key={item.id}
                      className="rounded-[12px] border border-[var(--border-default)] bg-[var(--surface-bg)] p-4 flex flex-col justify-between gap-4 hover:border-[#229A9A]/60 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <label className="inline-flex items-start gap-2.5 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleRowSelection(item.id)}
                              aria-label={`Selecionar ${item.fullName}`}
                              className="mt-1 h-4 w-4 rounded border-[var(--border-strong)] accent-[#1F2E85]"
                            />
                            <span className="min-w-0">
                              <span
                                className={`block text-sm text-[var(--text-primary)] truncate ${
                                  isUnseen ? 'font-bold' : 'font-semibold'
                                }`}
                              >
                                {item.fullName}
                              </span>
                              <span className="block text-xs text-[#229A9A] font-medium">
                                {item.role || 'Função não informada'}
                              </span>
                            </span>
                          </label>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <RegistrationValidityBadge
                              validades={validadesByCadastroId[item.id]}
                            />
                            {isUnseen && (
                              <span className="px-2 py-0.5 rounded-[6px] bg-[#229A9A] text-white text-[10.5px] font-bold shrink-0">
                                Novo
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold ${getStatusBadgeClasses(
                              item.status
                            )}`}
                          >
                            {item.status}
                          </span>
                          <span className="tabular-nums">
                            {formatDateBR(item.registrationDate)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                          <div className="rounded-[8px] bg-[var(--surface-card)] border border-[var(--border-default)] px-2.5 py-1.5">
                            <span className="block text-[10px] text-[var(--text-muted)]">CPF</span>
                            <span className="font-mono tabular-nums text-[var(--text-primary)]">
                              {maskCPFForList(item.cpf)}
                            </span>
                          </div>
                          <div className="rounded-[8px] bg-[var(--surface-card)] border border-[var(--border-default)] px-2.5 py-1.5">
                            <span className="block text-[10px] text-[var(--text-muted)]">RG</span>
                            <span className="font-mono tabular-nums text-[var(--text-primary)]">
                              {maskRGForList(item.rg)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleQuickCopy(item)}
                            title="Copiar dados"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportRegistrationToDocx(item);
                              showToast('Word (.docx) da ficha gerado.');
                            }}
                            title="Baixar ficha em Word (.docx)"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[#1F2E85] dark:text-[#8fa2ff] hover:bg-[var(--surface-hover)]"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickTermRecord(item)}
                            title="Gerar termo"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[#229A9A] hover:bg-[var(--surface-hover)]"
                          >
                            <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => openFullscreen(item.id)}
                          className="ameta-btn-interactive inline-flex h-9 items-center px-3.5 rounded-[8px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white"
                        >
                          Abrir ficha
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {totalPages > 1 && (
              <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--border-default)] flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
                <span className="tabular-nums font-medium">
                  Página {safePage} de {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-9 items-center gap-1 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] disabled:opacity-40 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Anterior</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex h-9 items-center gap-1 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] disabled:opacity-40 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <span>Próxima</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== SEÇÃO: TERMOS GERADOS ==================== */}
      {activeSection === 'termos' && (
        <div className="space-y-5">
          <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search
                  className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={termsSearch}
                  onChange={(e) => setTermsSearch(e.target.value)}
                  placeholder="Buscar por colaborador, razão social, CNPJ ou responsável..."
                  aria-label="Buscar termos e contratos gerados"
                  className="w-full h-11 pl-10 pr-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)]"
                />
              </div>

              <div
                role="group"
                aria-label="Filtrar por tipo de documento"
                className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] p-1"
              >
                {(
                  [
                    { id: 'todos', label: 'Todos' },
                    { id: 'desconto', label: 'Desconto' },
                    { id: 'contrato_equipamento', label: 'Equipamento' },
                    { id: 'termo_epi', label: 'EPI' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={termsTypeFilter === opt.id}
                    onClick={() => setTermsTypeFilter(opt.id)}
                    className={`h-9 px-3 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap ${
                      termsTypeFilter === opt.id
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={allRecords.length === 0}
              onClick={() => setTermPickerOpen(true)}
              className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-4 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white disabled:opacity-50 shrink-0"
            >
              <ScrollText className="h-4 w-4 text-[#5eead4]" aria-hidden="true" />
              <span>Gerar novo termo / contrato</span>
            </button>
          </div>

          <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
            {loadingTerms || loadingContratos ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-[10px] bg-[var(--surface-subtle)] animate-pulse"
                  />
                ))}
              </div>
            ) : filteredUnifiedTerms.length === 0 ? (
              <div className="p-12 text-center">
                <ScrollText
                  className="h-9 w-9 text-[#229A9A] mx-auto mb-3 opacity-80"
                  aria-hidden="true"
                />
                <p className="font-display text-base font-bold text-[var(--text-primary)]">
                  Nenhum documento encontrado
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Gere um Termo de Desconto, Contrato de Equipamento ou Termo de EPI a partir de qualquer cadastro.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {filteredUnifiedTerms.map((entry) => {
                  if (entry.kind === 'desconto') {
                    const term = entry.data;
                    const isDocxLoading = redownloadingKey === `${term.id}:docx`;
                    const isPdfLoading = redownloadingKey === `${term.id}:pdf`;
                    const docsList = term.selectedDocuments ?? [];
                    const isDocsExpanded = Boolean(expandedTermIds[term.id]);

                    return (
                      <li
                        key={`desconto-${term.id}`}
                        className="p-4 sm:px-6 space-y-2.5 hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-[5px] bg-[#1F2E85]/12 dark:bg-[#1F2E85]/30 text-[10.5px] font-bold text-[#1F2E85] dark:text-[#8fa2ff]">
                                Desconto
                              </span>
                              <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                                {term.totalValueDisplay
                                  ? `R$ ${term.totalValueDisplay}`
                                  : 'Valor em branco'}
                              </span>
                              <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
                                {term.paymentMode === 'integral'
                                  ? 'Nota única'
                                  : term.paymentMode === 'parcelado'
                                    ? `${term.installmentsCount || '—'}x`
                                    : 'Manual'}
                              </span>
                              {docsList.length > 0 && (
                                <button
                                  type="button"
                                  aria-expanded={isDocsExpanded}
                                  onClick={() =>
                                    setExpandedTermIds((prev) => ({
                                      ...prev,
                                      [term.id]: !prev[term.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[#229A9A]/35 bg-[#229A9A]/10 text-[11px] font-semibold text-[#1b8181] dark:text-[#5eead4] hover:bg-[#229A9A]/20 transition-colors tabular-nums"
                                >
                                  <span>{docsList.length} documento(s)</span>
                                  <ChevronDown
                                    className={`h-3 w-3 transition-transform ${
                                      isDocsExpanded ? 'rotate-180' : ''
                                    }`}
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                              {entry.colaboradorNome && (
                                <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                  · {entry.colaboradorNome}
                                </span>
                              )}
                              {term.contractorCompanyName && (
                                <span className="text-xs font-semibold text-[#1F2E85] dark:text-[#8fa2ff] truncate">
                                  ({term.contractorCompanyName})
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-2">
                              {term.contractorCnpj && (
                                <span className="font-mono tabular-nums">{term.contractorCnpj}</span>
                              )}
                              <span>
                                Gerado por <strong>{term.generatedByName}</strong>
                              </span>
                              <span className="tabular-nums">
                                · {formatDateTimeBR(term.createdAt)}
                              </span>
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {term.registrationId && (
                              <button
                                type="button"
                                onClick={() => openFullscreen(term.registrationId)}
                                className="inline-flex h-9 items-center px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                              >
                                Abrir ficha
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={redownloadingKey !== null}
                              onClick={() => void handleRedownloadTerm(term, 'docx')}
                              className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                            >
                              {isDocxLoading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>Word (.docx)</span>
                            </button>
                            <button
                              type="button"
                              disabled={redownloadingKey !== null}
                              onClick={() => void handleRedownloadTerm(term, 'pdf')}
                              className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                            >
                              {isPdfLoading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>PDF</span>
                            </button>
                          </div>
                        </div>

                        {isDocsExpanded && docsList.length > 0 && (
                          <div className="rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-2.5">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                              Documentos incluídos na Cláusula Primeira
                            </p>
                            <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--text-secondary)]">
                              {docsList.map((docLabel, idx) => (
                                <li key={`${term.id}-all-doc-${idx}`}>{docLabel}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </li>
                    );
                  }

                  const contrato = entry.data;
                  const def = getContractDefinition(contrato.tipo);
                  const isDocxLoading = redownloadingKey === `${contrato.id}:docx`;
                  const isPdfLoading = redownloadingKey === `${contrato.id}:pdf`;
                  const razaoSocial =
                    contrato.camposTemplate.CONTRATADA_RAZAO_SOCIAL ||
                    contrato.camposTemplate.PRESTADORA_RAZAO_SOCIAL ||
                    '';
                  const cnpj =
                    contrato.camposTemplate.CONTRATADA_CNPJ ||
                    contrato.camposTemplate.PRESTADORA_CNPJ ||
                    '';
                  const summaryDetail =
                    contrato.tipo === 'contrato_equipamento'
                      ? [
                          contrato.camposTemplate.EQUIP_TIPO,
                          contrato.camposTemplate.EQUIP_MARCA_MODELO,
                          contrato.camposTemplate.EQUIP_SERIE
                            ? `Série ${contrato.camposTemplate.EQUIP_SERIE}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : contrato.camposTemplate.COLAB_FUNCAO || def.title;

                  return (
                    <li
                      key={`contrato-${contrato.id}`}
                      className="p-4 sm:px-6 space-y-2 hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#229A9A]/15 text-[10.5px] font-bold text-[#1b8181] dark:text-[#5eead4]">
                              {def.filterLabel}
                            </span>
                            <span className="text-sm font-bold text-[var(--text-primary)]">
                              {def.shortTitle}
                            </span>
                            {entry.colaboradorNome && (
                              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                · {entry.colaboradorNome}
                              </span>
                            )}
                            {razaoSocial && (
                              <span className="text-xs font-semibold text-[#1F2E85] dark:text-[#8fa2ff] truncate">
                                ({razaoSocial})
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-2">
                            {summaryDetail && <span>{summaryDetail}</span>}
                            {cnpj && <span className="font-mono tabular-nums">· {cnpj}</span>}
                            <span>
                              · Gerado por <strong>{contrato.geradoPorNome}</strong>
                            </span>
                            <span className="tabular-nums">
                              · {formatDateTimeBR(contrato.criadoEm)}
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {contrato.cadastroId && (
                            <button
                              type="button"
                              onClick={() => openFullscreen(contrato.cadastroId)}
                              className="inline-flex h-9 items-center px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                            >
                              Abrir ficha
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={redownloadingKey !== null}
                            onClick={() => void handleRedownloadContrato(contrato, 'docx')}
                            className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                          >
                            {isDocxLoading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>Word (.docx)</span>
                          </button>
                          <button
                            type="button"
                            disabled={redownloadingKey !== null}
                            onClick={() => void handleRedownloadContrato(contrato, 'pdf')}
                            className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                          >
                            {isPdfLoading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>PDF</span>
                          </button>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              disabled={deletingContratoId === contrato.id}
                              onClick={() => setConfirmDeleteContrato(contrato)}
                              title="Excluir registro do histórico"
                              aria-label="Excluir registro do histórico"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--status-error-border)] bg-[var(--surface-card)] text-[var(--status-error)] hover:bg-[var(--status-error-bg)] disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ==================== SEÇÃO: AUDITORIA (SOMENTE ADMIN) ==================== */}
      {activeSection === 'auditoria' && (
        <div className="space-y-5">
          {user.role !== 'admin' ? (
            <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-10 text-center">
              <ShieldCheck
                className="h-10 w-10 text-[var(--status-error)] mx-auto mb-3"
                aria-hidden="true"
              />
              <p className="font-display text-base font-bold text-[var(--text-primary)]">
                Acesso restrito a administradores
              </p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Apenas administradores podem consultar os registros de auditoria.
              </p>
            </div>
          ) : (
            <>
              <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-4 shadow-[var(--shadow-card)]">
                <div className="relative max-w-md">
                  <Search
                    className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Buscar por usuário, e-mail ou ação..."
                    aria-label="Filtrar eventos de auditoria"
                    className="w-full h-11 pl-10 pr-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)]"
                  />
                </div>
              </div>

              <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
                {loadingAudit ? (
                  <div className="p-6 space-y-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-12 rounded-[10px] bg-[var(--surface-subtle)] animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredAuditoria.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                    Nenhum registro de auditoria encontrado.
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-default)]">
                    {filteredAuditoria.map((log) => (
                      <li
                        key={log.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              title={log.acao}
                              className="px-2 py-0.5 rounded-[5px] bg-[var(--status-info-bg)] text-[var(--status-info)] text-[10.5px] font-bold"
                            >
                              {formatAuditActionLabel(log.acao)}
                            </span>
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {log.nome}
                            </span>
                            <span className="text-xs text-[var(--text-muted)]">({log.email})</span>
                          </div>
                          {log.detalhes?.resumo && (
                            <p className="text-xs text-[var(--text-secondary)]">
                              {log.detalhes.resumo}
                            </p>
                          )}
                          {log.detalhes?.statusAnterior && log.detalhes?.statusNovo && (
                            <p className="text-xs text-[var(--text-secondary)]">
                              Status: {log.detalhes.statusAnterior} → {log.detalhes.statusNovo}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {log.cadastroId && (
                            <button
                              type="button"
                              onClick={() => openFullscreen(log.cadastroId!)}
                              className="text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
                            >
                              Abrir ficha
                            </button>
                          )}
                          <span className="text-xs tabular-nums text-[var(--text-muted)]">
                            {formatDateTimeBR(log.criadoEm)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* ==================== SEÇÃO: CONFIGURAÇÕES ==================== */}
      {activeSection === 'configuracoes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-card)] space-y-5">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Aparência e Visualização
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Ajuste o tema de cores e o formato padrão da lista de cadastros.
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Tema do painel administrativo
              </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onSetDark(false)}
                  className={`h-12 px-4 rounded-[10px] border flex items-center gap-2.5 text-xs font-semibold transition-colors ${
                    !isDark
                      ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85]'
                      : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  <span>Tema Claro</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetDark(true)}
                  className={`h-12 px-4 rounded-[10px] border flex items-center gap-2.5 text-xs font-semibold transition-colors ${
                    isDark
                      ? 'border-[#229A9A] bg-[#229A9A]/15 text-[#5eead4]'
                      : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  <span>Tema Escuro</span>
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Exibição padrão em Cadastros
              </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(DEFAULT_VIEW_MODE_KEY, 'table');
                    setDefaultViewMode('table');
                    setViewMode('table');
                    showToast('Visualização padrão definida para Tabela.');
                  }}
                  className={`h-12 px-4 rounded-[10px] border flex items-center gap-2.5 text-xs font-semibold transition-colors ${
                    defaultViewMode === 'table'
                      ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]'
                      : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)]'
                  }`}
                >
                  <LayoutList className="h-4 w-4" aria-hidden="true" />
                  <span>Tabela</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(DEFAULT_VIEW_MODE_KEY, 'cards');
                    setDefaultViewMode('cards');
                    setViewMode('cards');
                    showToast('Visualização padrão definida para Cartões.');
                  }}
                  className={`h-12 px-4 rounded-[10px] border flex items-center gap-2.5 text-xs font-semibold transition-colors ${
                    defaultViewMode === 'cards'
                      ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]'
                      : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                  <span>Cartões</span>
                </button>
              </div>
            </div>
          </section>

          <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 rounded-[10px] bg-[#229A9A]/15 text-[#229A9A] flex items-center justify-center">
                <UserCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Sessão e Segurança
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Informações do acesso autenticado nesta aba
                </p>
              </div>
            </div>

            <dl className="divide-y divide-[var(--border-default)] text-xs">
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[var(--text-muted)]">Usuário</dt>
                <dd className="font-semibold text-[var(--text-primary)]">{user.nome}</dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[var(--text-muted)]">E-mail</dt>
                <dd className="font-medium text-[var(--text-primary)]">{user.email}</dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[var(--text-muted)]">Perfil</dt>
                <dd className="font-semibold text-[#229A9A]">
                  {user.role === 'admin' ? 'Administrador' : 'Operador'}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[var(--text-muted)]">Expiração automática</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  30 minutos sem atividade (sessão por aba)
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {/* Visualização em tela cheia */}
      {fullscreenId && (
        <RegistrationFullscreenModal
          registrationId={fullscreenId}
          orderedIds={
            modalOrderedIds.length > 0
              ? modalOrderedIds
              : orderedIds.length > 0
                ? orderedIds
                : [fullscreenId]
          }
          currentUser={user}
          onClose={handleCloseFullscreen}
          onSelectId={setFullscreenId}
        />
      )}

      {/* Modal rápido para escolher prestador e tipo de documento */}
      {termPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="term-picker-title"
          className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-lg bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] shadow-[var(--shadow-elevated)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-default)] flex items-center justify-between">
              <h2
                id="term-picker-title"
                className="font-display text-base font-bold text-[var(--text-primary)]"
              >
                Selecionar documento e prestador
              </h2>
              <button
                type="button"
                onClick={() => setTermPickerOpen(false)}
                aria-label="Fechar seleção"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 border-b border-[var(--border-default)] space-y-3">
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Tipo de documento
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setTermPickerDocType('desconto')}
                    className={`px-3 py-2 rounded-[8px] border text-left text-xs font-semibold transition-colors ${
                      termPickerDocType === 'desconto'
                        ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]'
                        : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    Termo de Desconto
                  </button>
                  {CONTRACT_LIST.map((def) => (
                    <button
                      key={def.id}
                      type="button"
                      onClick={() => setTermPickerDocType(def.id)}
                      className={`px-3 py-2 rounded-[8px] border text-left text-xs font-semibold transition-colors ${
                        termPickerDocType === def.id
                          ? 'border-[#229A9A] bg-[#229A9A]/15 text-[#1b8181] dark:text-[#5eead4]'
                          : 'border-[var(--border-default)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {def.shortTitle}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="search"
                value={termPickerSearch}
                onChange={(e) => setTermPickerSearch(e.target.value)}
                placeholder="Buscar prestador por nome, CPF ou CNPJ..."
                className="w-full h-10 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)]"
              />
            </div>
            <ul className="max-h-80 overflow-y-auto divide-y divide-[var(--border-default)]">
              {pickerMatches.map((rec) => (
                <li key={rec.id}>
                  <button
                    type="button"
                    onClick={() => {
                      const chosenType = termPickerDocType;
                      setTermPickerOpen(false);
                      setTermPickerSearch('');
                      if (chosenType === 'desconto') {
                        setQuickTermRecord(rec);
                      } else {
                        setQuickContractModal({ contractId: chosenType, registration: rec });
                      }
                    }}
                    className="w-full px-5 py-3 text-left hover:bg-[var(--surface-hover)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {rec.fullName}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                        CNPJ: {rec.cnpj || 'Não informado'}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#229A9A] shrink-0">
                      Selecionar
                    </span>
                  </button>
                </li>
              ))}
              {pickerMatches.length === 0 && (
                <li className="p-6 text-center text-xs text-[var(--text-muted)]">
                  Nenhum prestador encontrado.
                </li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Janela de geração rápida de termo */}
      {quickTermRecord && (
        <DiscountTermModal
          registration={quickTermRecord}
          currentUser={user}
          onClose={() => setQuickTermRecord(null)}
          onTermCreated={() => {}}
        />
      )}

      {/* Janela de geração de contrato (Equipamento ou EPI) */}
      {quickContractModal && (
        <ContractModal
          contractId={quickContractModal.contractId}
          registration={quickContractModal.registration}
          currentUser={user}
          onClose={() => setQuickContractModal(null)}
          onContractCreated={() => {}}
        />
      )}

      {/* Confirmação de exclusão de registro em Termos gerados (somente Admin) */}
      {confirmDeleteContrato && user.role === 'admin' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-delete-contrato-title"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-md bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-elevated)]">
            <h2
              id="dashboard-delete-contrato-title"
              className="font-display text-lg font-bold text-[var(--text-primary)]"
            >
              Excluir registro do histórico
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">
              Deseja excluir este registro de{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {getContractDefinition(confirmDeleteContrato.tipo).title}
              </strong>
              ? Esta ação não pode ser desfeita.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deletingContratoId !== null}
                onClick={() => setConfirmDeleteContrato(null)}
                className="inline-flex h-10 items-center px-4 rounded-[10px] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingContratoId !== null}
                onClick={() => void handleDeleteContrato()}
                className="inline-flex h-10 items-center gap-2 px-4 rounded-[10px] bg-[var(--status-error)] hover:opacity-90 text-xs font-semibold text-white disabled:opacity-60"
              >
                {deletingContratoId ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <span>Confirmar exclusão</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
