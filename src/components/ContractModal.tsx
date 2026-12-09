import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  HardHat,
  Laptop,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  createContratoGeradoWithAudit,
  extractFriendlyFirestoreMessage,
  lookupCnpjBrasilApiClient,
} from '../services/firestoreService.ts';
import { AMETA_COMPANY } from '../shared/ametaCompany.ts';
import {
  buildDefaultContractorAddress,
  buildEpiTermFields,
  buildEquipmentContractFields,
  createDefaultEpiRows,
  EPI_FIXED_DESCRIPTIONS,
  EQUIPMENT_TYPE_SUGGESTIONS,
} from '../shared/contracts/buildFields.ts';
import { getContractDefinition, type ContractDocumentId } from '../shared/contracts/registry.ts';
import {
  epiTermFormSchema,
  equipmentContractFormSchema,
  type EpiEstado,
  type EpiRowInput,
} from '../shared/contracts/schema.ts';
import { formatLocalDatePtBR } from '../shared/numberToWordsPt.ts';
import type { ContractorRegistrationDetail, PanelUserProfile } from '../shared/schema.ts';
import { formatCNPJ, formatCPF, onlyDigits } from '../shared/validators.ts';
import {
  buildContractFileName,
  exportContractToDocx,
  fetchContractTemplateBuffer,
  triggerBlobDownload,
} from '../utils/contractDocx.ts';
import { renderContractPdf } from '../utils/contractPdf.ts';
import { AmetaLogo } from './AmetaLogo.tsx';
import { useToast } from './ToastProvider.tsx';

interface ContractModalProps {
  contractId: ContractDocumentId;
  registration: ContractorRegistrationDetail;
  currentUser: PanelUserProfile;
  onClose: () => void;
  onContractCreated?: () => void;
}

export function ContractModal({
  contractId,
  registration,
  currentUser,
  onClose,
  onContractCreated,
}: ContractModalProps) {
  const { showToast } = useToast();
  const definition = getContractDefinition(contractId);
  const isEquipment = contractId === 'contrato_equipamento';

  const initialCnpj = formatCNPJ(registration.cnpj) || registration.cnpj || '';
  const initialCpf = formatCPF(registration.cpf) || registration.cpf || '';
  const initialAddress = buildDefaultContractorAddress(registration);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [showMobilePreview, setShowMobilePreview] = useState(false);

  // Dados compartilhados da empresa / colaborador
  const [companyRazaoSocial, setCompanyRazaoSocial] = useState('');
  const [companyCnpj, setCompanyCnpj] = useState(initialCnpj);
  const [cnpjLookupStatus, setCnpjLookupStatus] = useState<'loading' | 'found' | 'not_found'>(
    onlyDigits(initialCnpj).length === 14 ? 'loading' : 'not_found'
  );
  const [personName, setPersonName] = useState(registration.fullName || '');
  const [personCpf, setPersonCpf] = useState(initialCpf);
  const [companyAddress, setCompanyAddress] = useState(initialAddress);
  const [personRole, setPersonRole] = useState(registration.role || '');

  // Campos exclusivos de Contrato de Equipamento
  const [equipTipo, setEquipTipo] = useState('Notebook');
  const [equipMarcaModelo, setEquipMarcaModelo] = useState('');
  const [equipSerie, setEquipSerie] = useState('');
  const [acessCarregador, setAcessCarregador] = useState(false);
  const [acessMochila, setAcessMochila] = useState(false);
  const [acessMouse, setAcessMouse] = useState(false);
  const [acessOutros, setAcessOutros] = useState(false);
  const [acessOutrosTexto, setAcessOutrosTexto] = useState('');

  // Campos exclusivos de Termo de EPI
  const [epiRows, setEpiRows] = useState<EpiRowInput[]>(() => createDefaultEpiRows());
  const [assinComodanteNome, setAssinComodanteNome] = useState('');

  // Local e data
  const [localData, setLocalData] = useState(() => formatLocalDatePtBR());

  const [validationError, setValidationError] = useState<string | null>(null);
  const [generatingFormat, setGeneratingFormat] = useState<'docx' | 'pdf' | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchRazaoSocialByCnpj = async () => {
    const digits = onlyDigits(companyCnpj);
    if (digits.length !== 14) {
      setCnpjLookupStatus('not_found');
      return;
    }
    setCnpjLookupStatus('loading');
    const response = await lookupCnpjBrasilApiClient(digits);
    if (response.found && response.razaoSocial) {
      setCompanyRazaoSocial(response.razaoSocial);
      setCnpjLookupStatus('found');
      showToast('Razão Social localizada pelo CNPJ.', 'info');
    } else {
      setCnpjLookupStatus('not_found');
    }
  };

  useEffect(() => {
    let active = true;
    const digits = onlyDigits(registration.cnpj);
    if (digits.length !== 14) {
      setCnpjLookupStatus('not_found');
      return;
    }

    setCnpjLookupStatus('loading');
    void lookupCnpjBrasilApiClient(digits).then((response) => {
      if (!active) return;
      if (response.found && response.razaoSocial) {
        setCompanyRazaoSocial(response.razaoSocial);
        setCnpjLookupStatus('found');
      } else {
        setCnpjLookupStatus('not_found');
      }
    });

    return () => {
      active = false;
    };
  }, [registration.cnpj]);

  const updateEpiRow = (index: number, patch: Partial<EpiRowInput>) => {
    setEpiRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setValidationError(null);
  };

  const previewFields = useMemo(() => {
    if (isEquipment) {
      return buildEquipmentContractFields(registration, AMETA_COMPANY, {
        contratadaRazaoSocial: companyRazaoSocial,
        contratadaCnpj: companyCnpj,
        representanteNome: personName,
        representanteCpf: personCpf,
        contratadaEndereco: companyAddress,
        equipTipo,
        equipMarcaModelo,
        equipSerie,
        acessCarregador,
        acessMochila,
        acessMouse,
        acessOutros,
        acessOutrosTexto,
        localData,
      });
    }

    return buildEpiTermFields(registration, AMETA_COMPANY, {
      prestadoraRazaoSocial: companyRazaoSocial,
      prestadoraCnpj: companyCnpj,
      colabNome: personName,
      colabCpf: personCpf,
      colabFuncao: personRole,
      assinComodanteNome,
      localData,
      itens: epiRows,
    });
  }, [
    isEquipment,
    registration,
    companyRazaoSocial,
    companyCnpj,
    personName,
    personCpf,
    companyAddress,
    equipTipo,
    equipMarcaModelo,
    equipSerie,
    acessCarregador,
    acessMochila,
    acessMouse,
    acessOutros,
    acessOutrosTexto,
    personRole,
    assinComodanteNome,
    localData,
    epiRows,
  ]);

  const validateAndBuildFields = (): Record<string, string> | null => {
    if (isEquipment) {
      const parsed = equipmentContractFormSchema.safeParse({
        contratadaRazaoSocial: companyRazaoSocial,
        contratadaCnpj: companyCnpj,
        representanteNome: personName,
        representanteCpf: personCpf,
        contratadaEndereco: companyAddress,
        equipTipo,
        equipMarcaModelo,
        equipSerie,
        acessCarregador,
        acessMochila,
        acessMouse,
        acessOutros,
        acessOutrosTexto,
        localData,
      });

      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const fieldName = String(firstIssue?.path?.[0] ?? '');
        if (
          [
            'contratadaRazaoSocial',
            'contratadaCnpj',
            'representanteNome',
            'representanteCpf',
            'contratadaEndereco',
          ].includes(fieldName)
        ) {
          setStep(1);
        } else if (['equipTipo', 'equipMarcaModelo', 'equipSerie'].includes(fieldName)) {
          setStep(2);
        } else {
          setStep(3);
        }
        setValidationError(firstIssue?.message || 'Confira os campos obrigatórios.');
        return null;
      }

      return buildEquipmentContractFields(registration, AMETA_COMPANY, parsed.data);
    }

    const parsed = epiTermFormSchema.safeParse({
      prestadoraRazaoSocial: companyRazaoSocial,
      prestadoraCnpj: companyCnpj,
      colabNome: personName,
      colabCpf: personCpf,
      colabFuncao: personRole,
      assinComodanteNome,
      localData,
      itens: epiRows,
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const fieldName = String(firstIssue?.path?.[0] ?? '');
      if (
        [
          'prestadoraRazaoSocial',
          'prestadoraCnpj',
          'colabNome',
          'colabCpf',
          'colabFuncao',
        ].includes(fieldName)
      ) {
        setStep(1);
      } else if (fieldName === 'itens') {
        setStep(2);
      } else {
        setStep(3);
      }
      setValidationError(firstIssue?.message || 'Confira os campos obrigatórios.');
      return null;
    }

    return buildEpiTermFields(registration, AMETA_COMPANY, parsed.data);
  };

  const handleGenerate = async (format: 'docx' | 'pdf') => {
    setValidationError(null);
    setSuccessMessage(null);

    const fields = validateAndBuildFields();
    if (!fields) return;

    setGeneratingFormat(format);
    const nameHint =
      companyRazaoSocial.trim() || personName.trim() || registration.fullName;

    try {
      if (format === 'docx') {
        await createContratoGeradoWithAudit({
          cadastroId: registration.id,
          tipo: contractId,
          camposTemplate: fields,
          formato: 'docx',
          actor: currentUser,
          razaoSocialHint: nameHint,
        });
        await exportContractToDocx(contractId, fields, nameHint);
        onContractCreated?.();
        const msg = `${definition.shortTitle} em Word (.docx) gerado, salvo no histórico e baixado.`;
        setSuccessMessage(msg);
        showToast(msg, 'success');
      } else {
        const templateBuffer = await fetchContractTemplateBuffer(definition.templateUrl);
        const pdfBlob = await renderContractPdf(templateBuffer, fields);
        await createContratoGeradoWithAudit({
          cadastroId: registration.id,
          tipo: contractId,
          camposTemplate: fields,
          formato: 'pdf',
          actor: currentUser,
          razaoSocialHint: nameHint,
        });
        triggerBlobDownload(pdfBlob, buildContractFileName(contractId, nameHint, 'pdf'));
        onContractCreated?.();
        const msg = `${definition.shortTitle} em PDF gerado, salvo no histórico e baixado.`;
        setSuccessMessage(msg);
        showToast(msg, 'success');
      }
    } catch (err) {
      const msg = extractFriendlyFirestoreMessage(
        err,
        `Não foi possível gerar ${definition.shortTitle}.`
      );
      setValidationError(msg);
      showToast(msg, 'error');
    } finally {
      setGeneratingFormat(null);
    }
  };

  const inputClass =
    'w-full h-11 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15 transition-colors';

  const compactInputClass =
    'w-full h-9 px-2.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15 transition-colors';

  const previewCard = (
    <div className="rounded-[12px] border border-[var(--border-default)] bg-white text-[#1B2340] p-5 shadow-sm text-[11.5px] leading-relaxed space-y-3">
      <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#229A9A]">
        <AmetaLogo size="sm" className="!h-7" />
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#229A9A]">
          Prévia do Documento
        </span>
      </div>

      <h4 className="text-center font-display text-[12.5px] font-bold uppercase tracking-wide text-[#172554]">
        {definition.title}
      </h4>

      <div className="rounded-[8px] border border-[#CBD5E1] overflow-hidden">
        <div className="bg-[#0F2942] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
          {isEquipment ? 'Contratante (Ameta)' : 'Empresa / Comodante (Ameta)'}
        </div>
        <div className="p-2.5 space-y-1 bg-[#F8FAFC] text-[11px]">
          <p>
            <strong>Razão Social:</strong> {AMETA_COMPANY.razaoSocial}
          </p>
          <p>
            <strong>CNPJ:</strong> <span className="font-mono">{AMETA_COMPANY.cnpj}</span>
          </p>
          {isEquipment && (
            <p>
              <strong>Endereço:</strong> {AMETA_COMPANY.endereco}
            </p>
          )}
        </div>
      </div>

      <div className="rounded-[8px] border border-[#CBD5E1] overflow-hidden">
        <div className="bg-[#0F2942] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
          {isEquipment ? 'Contratada (Colaborador PJ)' : 'Prestadora (PJ) e Colaborador'}
        </div>
        <div className="p-2.5 space-y-1 bg-white text-[11px]">
          <p>
            <strong>Razão Social:</strong>{' '}
            <span className="text-[#1F2E85] font-semibold">
              {(isEquipment
                ? previewFields.CONTRATADA_RAZAO_SOCIAL
                : previewFields.PRESTADORA_RAZAO_SOCIAL) || '—'}
            </span>
          </p>
          <p>
            <strong>CNPJ:</strong>{' '}
            <span className="font-mono">
              {(isEquipment ? previewFields.CONTRATADA_CNPJ : previewFields.PRESTADORA_CNPJ) ||
                '—'}
            </span>
          </p>
          {isEquipment ? (
            <>
              <p>
                <strong>Representante:</strong> {previewFields.REPRESENTANTE_NOME} ·{' '}
                <span className="font-mono">{previewFields.REPRESENTANTE_CPF}</span>
              </p>
              <p>
                <strong>Endereço:</strong> {previewFields.CONTRATADA_ENDERECO || '—'}
              </p>
            </>
          ) : (
            <>
              <p>
                <strong>Colaborador:</strong> {previewFields.COLAB_NOME} ·{' '}
                <span className="font-mono">{previewFields.COLAB_CPF}</span>
              </p>
              <p>
                <strong>Função:</strong> {previewFields.COLAB_FUNCAO || '—'}
              </p>
            </>
          )}
        </div>
      </div>

      {isEquipment ? (
        <div className="rounded-[8px] border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-1 text-[11px]">
          <p className="font-bold text-[#172554] text-[10.5px] uppercase tracking-wider mb-1">
            Equipamento Cedido
          </p>
          <p>
            <strong>Tipo:</strong> {previewFields.EQUIP_TIPO || '—'}
          </p>
          <p>
            <strong>Marca / Modelo:</strong> {previewFields.EQUIP_MARCA_MODELO || '—'}
          </p>
          <p>
            <strong>Nº Série:</strong>{' '}
            <span className="font-mono">{previewFields.EQUIP_SERIE || '—'}</span>
          </p>
          <p className="pt-1">
            <strong>Acessórios:</strong> {previewFields.ACESS_CARREGADOR} Carregador ·{' '}
            {previewFields.ACESS_MOCHILA} Mochila · {previewFields.ACESS_MOUSE} Mouse ·{' '}
            {previewFields.ACESS_OUTROS} Outros:{' '}
            <span className="font-mono text-[10.5px]">{previewFields.ACESS_OUTROS_TEXTO}</span>
          </p>
        </div>
      ) : (
        <div className="rounded-[8px] border border-[#CBD5E1] overflow-hidden">
          <div className="bg-[#0F2942] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
            Relação de EPIs Entregues (8 itens)
          </div>
          <div className="divide-y divide-[#E2E8F0] text-[10.5px]">
            {EPI_FIXED_DESCRIPTIONS.map((label, idx) => {
              const n = idx + 1;
              const desc = idx === 7 ? previewFields.EPI8_DESC : label;
              return (
                <div
                  key={n}
                  className={`px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                    idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'
                  }`}
                >
                  <span className="truncate font-medium">
                    {n}. {desc}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-[#475569]">
                    CA {previewFields[`EPI${n}_CA`]} · Qtd {previewFields[`EPI${n}_QTD`]} ·{' '}
                    {previewFields[`EPI${n}_ESTADO`]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-[11px] text-[#475569] pt-1">
        <span>
          <strong>Local e Data:</strong> {previewFields.LOCAL_DATA}
        </span>
      </div>

      {!isEquipment && (
        <div className="rounded-[8px] bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-[10.5px] space-y-0.5">
          <p>
            <strong>Assin. Colaborador:</strong> {previewFields.ASSIN_COLAB_NOME}
          </p>
          <p>
            <strong>Assin. Comodante:</strong> {previewFields.ASSIN_COMODANTE_NOME}
          </p>
        </div>
      )}

      <div className="pt-2 border-t border-dashed border-[#CBD5E1] text-center text-[10px] text-[#64748B]">
        Cabeçalho, marca d&apos;água, cláusulas e rodapé oficial (Página 1 de N) aplicados automaticamente do modelo .docx.
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contract-modal-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-[2px]"
    >
      <div className="animate-modal-expand w-full max-w-6xl max-h-[92vh] bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] shadow-[var(--shadow-elevated)] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-default)] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-10 w-10 rounded-[10px] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff] flex items-center justify-center shrink-0">
              {isEquipment ? (
                <Laptop className="h-5 w-5" aria-hidden="true" />
              ) : (
                <HardHat className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <h2
                id="contract-modal-title"
                className="font-display text-lg font-bold text-[var(--text-primary)] truncate"
              >
                {definition.title}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                Prestador:{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  {registration.fullName}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobilePreview((prev) => !prev)}
              className="lg:hidden inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-semibold text-[var(--text-primary)]"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showMobilePreview ? 'Formulário' : 'Prévia'}</span>
            </button>
            <button
              type="button"
              disabled={generatingFormat !== null}
              onClick={onClose}
              aria-label="Fechar janela de geração de documento"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50 transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Barra de etapas */}
        <div className="px-5 sm:px-6 py-3 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center gap-2 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`inline-flex h-9 items-center gap-2 px-3.5 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap ${
              step === 1
                ? 'bg-[#1F2E85] text-white shadow-sm'
                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              className={`h-5 w-5 rounded-[6px] text-[11px] font-bold flex items-center justify-center ${
                step === 1 ? 'bg-[#229A9A] text-white' : 'bg-[var(--surface-subtle)]'
              }`}
            >
              1
            </span>
            <span>Ameta e Colaborador</span>
          </button>

          <span className="text-[var(--text-muted)] text-xs" aria-hidden="true">
            →
          </span>

          <button
            type="button"
            onClick={() => setStep(2)}
            className={`inline-flex h-9 items-center gap-2 px-3.5 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap ${
              step === 2
                ? 'bg-[#1F2E85] text-white shadow-sm'
                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              className={`h-5 w-5 rounded-[6px] text-[11px] font-bold flex items-center justify-center ${
                step === 2 ? 'bg-[#229A9A] text-white' : 'bg-[var(--surface-subtle)]'
              }`}
            >
              2
            </span>
            <span>{isEquipment ? 'Equipamento e Acessórios' : 'Relação de EPIs'}</span>
          </button>

          <span className="text-[var(--text-muted)] text-xs" aria-hidden="true">
            →
          </span>

          <button
            type="button"
            onClick={() => setStep(3)}
            className={`inline-flex h-9 items-center gap-2 px-3.5 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap ${
              step === 3
                ? 'bg-[#1F2E85] text-white shadow-sm'
                : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              className={`h-5 w-5 rounded-[6px] text-[11px] font-bold flex items-center justify-center ${
                step === 3 ? 'bg-[#229A9A] text-white' : 'bg-[var(--surface-subtle)]'
              }`}
            >
              3
            </span>
            <span>Local e Data</span>
          </button>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {validationError && (
            <div
              role="alert"
              className="mb-5 rounded-[10px] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error)] flex items-start gap-2.5"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="mb-5 rounded-[10px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)] flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Formulário */}
            <div className={`lg:col-span-7 space-y-5 ${showMobilePreview ? 'hidden lg:block' : ''}`}>
              {step === 1 && (
                <section className="space-y-5">
                  {/* Seção 1: Dados da Ameta (somente leitura) */}
                  <div className="rounded-[12px] border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#229A9A]" aria-hidden="true" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2E85] dark:text-[#8fa2ff]">
                        Dados da Ameta (somente leitura)
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                      <div>
                        <span className="text-[var(--text-muted)] block">Razão Social</span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {AMETA_COMPANY.razaoSocial}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block">CNPJ</span>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {AMETA_COMPANY.cnpj}
                        </span>
                      </div>
                      {isEquipment && (
                        <div className="sm:col-span-2">
                          <span className="text-[var(--text-muted)] block">Endereço</span>
                          <span className="font-medium text-[var(--text-primary)]">
                            {AMETA_COMPANY.endereco}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Seção 2: Dados do colaborador / empresa (editáveis) */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2E85] dark:text-[#8fa2ff]">
                      Dados do colaborador / empresa (editáveis)
                    </h3>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="contract-razao-social"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {isEquipment
                          ? 'Razão Social / Nome Empresarial (Contratada) *'
                          : 'Razão Social da Empresa Prestadora (PJ) *'}
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="contract-razao-social"
                          type="text"
                          value={companyRazaoSocial}
                          onChange={(e) => {
                            setCompanyRazaoSocial(e.target.value);
                            setValidationError(null);
                          }}
                          placeholder={
                            cnpjLookupStatus === 'loading'
                              ? 'Buscando Razão Social na BrasilAPI...'
                              : 'Digite a Razão Social da empresa'
                          }
                          className={inputClass}
                        />
                        <button
                          type="button"
                          disabled={cnpjLookupStatus === 'loading'}
                          onClick={() => void fetchRazaoSocialByCnpj()}
                          title="Buscar Razão Social pelo CNPJ"
                          className="ameta-btn-interactive inline-flex h-11 items-center gap-1.5 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {cnpjLookupStatus === 'loading' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
                          )}
                          <span className="hidden sm:inline">Buscar CNPJ</span>
                        </button>
                      </div>
                      {cnpjLookupStatus === 'not_found' && !companyRazaoSocial && (
                        <p className="text-xs text-[var(--status-warning)]">
                          Informe o CNPJ e clique em Buscar CNPJ ou digite a Razão Social manualmente.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="contract-cnpj"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          CNPJ da Empresa (PJ) *
                        </label>
                        <input
                          id="contract-cnpj"
                          type="text"
                          value={companyCnpj}
                          onChange={(e) => {
                            setCompanyCnpj(formatCNPJ(e.target.value));
                            setValidationError(null);
                          }}
                          placeholder="00.000.000/0000-00"
                          className={`${inputClass} font-mono tabular-nums`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="contract-cpf"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          {isEquipment ? 'CPF do Representante *' : 'CPF do Colaborador *'}
                        </label>
                        <input
                          id="contract-cpf"
                          type="text"
                          value={personCpf}
                          onChange={(e) => {
                            setPersonCpf(formatCPF(e.target.value));
                            setValidationError(null);
                          }}
                          className={`${inputClass} font-mono tabular-nums`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="contract-person-name"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {isEquipment
                          ? 'Representante Legal *'
                          : 'Nome do Responsável Técnico / Colaborador *'}
                      </label>
                      <input
                        id="contract-person-name"
                        type="text"
                        value={personName}
                        onChange={(e) => {
                          setPersonName(e.target.value);
                          setValidationError(null);
                        }}
                        className={inputClass}
                      />
                    </div>

                    {isEquipment ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="contract-address"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          Endereço da Contratada (com CEP) *
                        </label>
                        <input
                          id="contract-address"
                          type="text"
                          value={companyAddress}
                          onChange={(e) => {
                            setCompanyAddress(e.target.value);
                            setValidationError(null);
                          }}
                          className={inputClass}
                        />
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="contract-role"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          Função do Colaborador *
                        </label>
                        <input
                          id="contract-role"
                          type="text"
                          value={personRole}
                          onChange={(e) => {
                            setPersonRole(e.target.value);
                            setValidationError(null);
                          }}
                          placeholder="Ex.: Técnico de Instalação"
                          className={inputClass}
                        />
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-white text-xs font-semibold"
                    >
                      <span>
                        {isEquipment ? 'Avançar para Equipamento' : 'Avançar para Relação de EPIs'}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}

              {step === 2 && isEquipment && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2E85] dark:text-[#8fa2ff]">
                      Equipamento e Acessórios
                    </h3>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar Partes</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="equip-tipo"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Tipo de equipamento *
                    </label>
                    <div className="flex flex-wrap gap-2 pb-1">
                      {EQUIPMENT_TYPE_SUGGESTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setEquipTipo(opt);
                            setValidationError(null);
                          }}
                          className={`inline-flex h-8 items-center px-3 rounded-[8px] border text-xs font-semibold transition-colors ${
                            equipTipo.trim().toLowerCase() === opt.toLowerCase()
                              ? 'border-[#1F2E85] bg-[var(--status-info-bg)] text-[#1F2E85] dark:text-[#8fa2ff]'
                              : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    <input
                      id="equip-tipo"
                      type="text"
                      value={equipTipo}
                      onChange={(e) => {
                        setEquipTipo(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="Ex.: Notebook, Celular, Tablet ou outro..."
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="equip-marca-modelo"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Marca / Modelo *
                    </label>
                    <input
                      id="equip-marca-modelo"
                      type="text"
                      value={equipMarcaModelo}
                      onChange={(e) => {
                        setEquipMarcaModelo(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="Ex.: Lenovo Core i5 8GB RAM SSD 256GB – B330S 14IKB"
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="equip-serie"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Número de Série *
                    </label>
                    <input
                      id="equip-serie"
                      type="text"
                      value={equipSerie}
                      onChange={(e) => {
                        setEquipSerie(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="Ex.: PE04EM7K"
                      className={`${inputClass} font-mono`}
                    />
                  </div>

                  <div className="rounded-[12px] border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 space-y-3">
                    <span className="block text-xs font-semibold text-[var(--text-primary)]">
                      Acessórios fornecidos (opcionais)
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {[
                        {
                          id: 'acess-carregador',
                          label: 'Carregador',
                          checked: acessCarregador,
                          onChange: setAcessCarregador,
                        },
                        {
                          id: 'acess-mochila',
                          label: 'Mochila',
                          checked: acessMochila,
                          onChange: setAcessMochila,
                        },
                        {
                          id: 'acess-mouse',
                          label: 'Mouse',
                          checked: acessMouse,
                          onChange: setAcessMouse,
                        },
                        {
                          id: 'acess-outros',
                          label: 'Outros',
                          checked: acessOutros,
                          onChange: setAcessOutros,
                        },
                      ].map((item) => (
                        <label
                          key={item.id}
                          htmlFor={item.id}
                          className="flex items-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 cursor-pointer text-xs font-medium text-[var(--text-primary)]"
                        >
                          <input
                            id={item.id}
                            type="checkbox"
                            checked={item.checked}
                            onChange={(e) => item.onChange(e.target.checked)}
                            className="h-4 w-4 accent-[#1F2E85]"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="equip-acess-outros-texto"
                        className="block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Descrição de outros acessórios (se vazio, mantém linha para preenchimento manual)
                      </label>
                      <input
                        id="equip-acess-outros-texto"
                        type="text"
                        value={acessOutrosTexto}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAcessOutrosTexto(val);
                          if (val.trim() && !acessOutros) {
                            setAcessOutros(true);
                          }
                        }}
                        placeholder="Ex.: Cabo HDMI, Adaptador RJ45..."
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-4 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Voltar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-white text-xs font-semibold"
                    >
                      <span>Avançar para Local e Data</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}

              {step === 2 && !isEquipment && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2E85] dark:text-[#8fa2ff]">
                        Relação de EPIs Entregues (8 itens fixos)
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        Campos vazios mantêm as marcações em branco para preenchimento manual após impressão.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar Partes</span>
                    </button>
                  </div>

                  <div className="rounded-[12px] border border-[var(--border-default)] overflow-hidden divide-y divide-[var(--border-default)] bg-[var(--surface-card)]">
                    {epiRows.map((row, idx) => {
                      const itemNumber = idx + 1;
                      const isOther = idx === 7;
                      return (
                        <div
                          key={itemNumber}
                          className={`p-3 space-y-2 ${
                            idx % 2 === 1 ? 'bg-[var(--surface-subtle)]' : 'bg-[var(--surface-card)]'
                          }`}
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                            <div className="sm:col-span-5">
                              {isOther ? (
                                <div className="space-y-1">
                                  <span className="text-[11px] font-bold text-[var(--text-muted)]">
                                    8. Outros (editável)
                                  </span>
                                  <input
                                    type="text"
                                    aria-label="Descrição do item 8 Outros"
                                    value={row.desc || ''}
                                    onChange={(e) => updateEpiRow(idx, { desc: e.target.value })}
                                    placeholder="Outros: especifique o EPI"
                                    className={compactInputClass}
                                  />
                                </div>
                              ) : (
                                <p className="text-xs font-semibold text-[var(--text-primary)]">
                                  <span className="text-[var(--text-muted)] tabular-nums mr-1.5">
                                    {itemNumber}.
                                  </span>
                                  {EPI_FIXED_DESCRIPTIONS[idx]}
                                </p>
                              )}
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-0.5">
                                CA
                              </label>
                              <input
                                type="text"
                                aria-label={`CA do item ${itemNumber}`}
                                value={row.ca}
                                onChange={(e) => updateEpiRow(idx, { ca: e.target.value })}
                                placeholder="____"
                                className={`${compactInputClass} font-mono`}
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-0.5">
                                Qtde
                              </label>
                              <input
                                type="text"
                                aria-label={`Quantidade do item ${itemNumber}`}
                                value={row.qtd}
                                onChange={(e) => updateEpiRow(idx, { qtd: e.target.value })}
                                placeholder="____"
                                className={`${compactInputClass} font-mono`}
                              />
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-0.5">
                                Estado
                              </label>
                              <select
                                aria-label={`Estado do item ${itemNumber}`}
                                value={row.estado}
                                onChange={(e) =>
                                  updateEpiRow(idx, { estado: e.target.value as EpiEstado })
                                }
                                className={compactInputClass}
                              >
                                <option value="blank">Em branco</option>
                                <option value="bom">Bom</option>
                                <option value="regular">Regular</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-4 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Voltar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-white text-xs font-semibold"
                    >
                      <span>Avançar para Local e Data</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}

              {step === 3 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2E85] dark:text-[#8fa2ff]">
                      Local, Data e Assinaturas
                    </h3>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-royal)] dark:text-[#8fa2ff] hover:underline"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isEquipment ? 'Editar Equipamento' : 'Editar EPIs'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="contract-local-data"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Local e data *
                    </label>
                    <input
                      id="contract-local-data"
                      type="text"
                      value={localData}
                      onChange={(e) => {
                        setLocalData(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="Ex.: São Paulo, 18 de novembro de 2026"
                      className={inputClass}
                    />
                  </div>

                  {!isEquipment && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="contract-assin-comodante"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Nome do representante da Ameta na assinatura (opcional)
                      </label>
                      <input
                        id="contract-assin-comodante"
                        type="text"
                        value={assinComodanteNome}
                        onChange={(e) => setAssinComodanteNome(e.target.value)}
                        placeholder="Se vazio, mantém linha em branco para assinatura manual"
                        className={inputClass}
                      />
                    </div>
                  )}

                  <div className="rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 text-xs text-[var(--text-secondary)] leading-relaxed">
                    Ao clicar em <strong>Baixar PDF</strong> ou <strong>Baixar Word (.docx)</strong>,
                    o documento será gerado diretamente a partir do modelo oficial da Ameta (com logo,
                    marca d&apos;água, cláusulas integrais e numeração de páginas) e registrado no
                    histórico e na auditoria.
                  </div>
                </section>
              )}
            </div>

            {/* Prévia */}
            <div
              className={`lg:col-span-5 ${
                showMobilePreview ? 'block' : 'hidden lg:block'
              } lg:sticky lg:top-0`}
            >
              {previewCard}
            </div>
          </div>
        </div>

        {/* Rodapé com ações */}
        <div className="px-5 sm:px-6 py-4 border-t border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={generatingFormat !== null}
            onClick={onClose}
            className="ameta-btn-interactive inline-flex h-11 items-center px-4 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 whitespace-nowrap"
          >
            Fechar
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={generatingFormat !== null}
              onClick={() => void handleGenerate('pdf')}
              className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] border border-[#229A9A] bg-[#229A9A]/10 hover:bg-[#229A9A]/20 text-xs font-bold text-[#1b8181] dark:text-[#34d399] disabled:opacity-50 whitespace-nowrap"
            >
              {generatingFormat === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{generatingFormat === 'pdf' ? 'Gerando PDF...' : 'Baixar PDF'}</span>
            </button>

            <button
              type="button"
              disabled={generatingFormat !== null}
              onClick={() => void handleGenerate('docx')}
              className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-bold text-white shadow-sm disabled:opacity-50 whitespace-nowrap"
            >
              {generatingFormat === 'docx' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Baixar Word (.docx)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
