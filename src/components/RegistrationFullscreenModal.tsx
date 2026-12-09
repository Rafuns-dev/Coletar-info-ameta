import { zodResolver } from '@hookform/resolvers/zod';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  History,
  Loader2,
  Paperclip,
  Pencil,
  Save,
  ScrollText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Controller, useForm } from 'react-hook-form';
import {
  deleteCadastroDocumento,
  deleteCadastroWithCascade,
  deleteContratoGeradoWithAudit,
  extractFriendlyFirestoreMessage,
  getCadastroById,
  markCadastroUnseen,
  markCadastroViewed,
  recordContratoRedownloadAudit,
  recordTermRedownloadAudit,
  subscribeToAuditoriaByCadastro,
  subscribeToContratosGeradosByCadastro,
  subscribeToDocumentosByCadastro,
  subscribeToTermosByCadastro,
  subscribeToValidadesByCadastro,
  updateCadastroFull,
  updateCadastroNotes,
  updateCadastroStatus,
  upsertCadastroDocumento,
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
import {
  contractorRegistrationSchema,
  type AuditLogItem,
  type ContractorRegistrationDetail,
  type ContractorRegistrationInput,
  type DiscountTermHistoryItem,
  type PanelUserProfile,
  type RegistrationDocumentAttachment,
  type RegistrationDocumentType,
} from '../shared/schema.ts';
import {
  formatCEP,
  formatCNPJ,
  formatCPF,
  formatDateBR,
  formatDateTimeBR,
  formatPhone,
} from '../shared/validators.ts';
import { exportDiscountTermToDocx } from '../utils/discountTermDocx.ts';
import { exportDiscountTermToPdf } from '../utils/discountTermPdf.ts';
import {
  buildAttachmentDataUrl,
  COORDINATOR_DOCUMENT_SLOTS,
  downloadAttachmentFile,
  formatBytesLabel,
  formatPdfCompressionToast,
  prepareAttachmentFile,
  REGISTRATION_DOCUMENT_SLOTS,
  type PdfCompressionSummary,
} from '../utils/documentUpload.ts';
import {
  addMonthsToDateString,
  calculateDocumentValidityStatus,
  calculateValidityFromIssueDate,
  formatValidityDisplayLabel,
  isValidValidityDateInput,
  parseDateOnly,
  DOCUMENT_VALIDITY_MONTHS,
} from '../shared/documentValidity.ts';
import {
  exportRegistrationToPdf,
  formatRegistrationAsText,
} from '../utils/pdfExport.ts';
import {
  buildContractFileName,
  exportContractToDocx,
  fetchContractTemplateBuffer,
  triggerBlobDownload,
} from '../utils/contractDocx.ts';
import { renderContractPdf } from '../utils/contractPdf.ts';
import { exportRegistrationToDocx } from '../utils/registrationDocx.ts';
import { ContractModal } from './ContractModal.tsx';
import { DiscountTermModal } from './DiscountTermModal.tsx';
import { useToast } from './ToastProvider.tsx';

interface RegistrationFullscreenModalProps {
  registrationId: string;
  orderedIds: string[];
  currentUser: PanelUserProfile;
  onClose: () => void;
  onSelectId: (id: string) => void;
}

interface FieldBlockItem {
  key: keyof ContractorRegistrationInput;
  label: string;
  mono?: boolean;
  isDate?: boolean;
}

const FIELD_BLOCKS: Array<{ title: string; fields: FieldBlockItem[] }> = [
  {
    title: 'Dados pessoais',
    fields: [
      { key: 'registrationDate', label: 'Data da Cadastro', mono: true, isDate: true },
      { key: 'role', label: 'Qual será a sua função na empresa' },
      { key: 'fullName', label: 'Nome Completo' },
      { key: 'cpf', label: 'Informe seu CPF', mono: true },
      { key: 'rg', label: 'Informe seu RG', mono: true },
      { key: 'birthPlace', label: 'Informe sua Naturalidade' },
      { key: 'nationality', label: 'Informe sua Nacionalidade' },
      { key: 'maritalStatus', label: 'Estado Civil' },
      { key: 'birthDate', label: 'DATA DE NASCIMENTO', mono: true, isDate: true },
    ],
  },
  {
    title: 'Empresa',
    fields: [
      { key: 'cnpj', label: 'Informe o CNPJ de sua empresa', mono: true },
      { key: 'companyAddress', label: 'Informe endereço da sua empresa' },
      { key: 'companyCep', label: 'Informe o CEP da sua empresa', mono: true },
    ],
  },
  {
    title: 'Filiação',
    fields: [
      { key: 'fatherName', label: 'Nome completo do Pai' },
      { key: 'motherName', label: 'Nome completo da Mãe' },
    ],
  },
  {
    title: 'Contato',
    fields: [
      { key: 'email', label: 'Informe seu Email' },
      { key: 'phone', label: 'Informe o seu Telefone com DDD', mono: true },
    ],
  },
];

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

function getStatusPillStyle(status: RegistrationStatus): string {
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

export function RegistrationFullscreenModal({
  registrationId,
  orderedIds,
  currentUser,
  onClose,
  onSelectId,
}: RegistrationFullscreenModalProps) {
  const { showToast } = useToast();

  const [record, setRecord] = useState<ContractorRegistrationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedFieldKey, setCopiedFieldKey] = useState<string | null>(null);

  const [statusValue, setStatusValue] = useState<RegistrationStatus>('Novo');
  const [notesValue, setNotesValue] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSavedMessage, setMetaSavedMessage] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [saveEditError, setSaveEditError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [termModalOpen, setTermModalOpen] = useState(false);
  const [contractMenuOpen, setContractMenuOpen] = useState(false);
  const contractMenuRef = useRef<HTMLDivElement>(null);
  const [activeContractId, setActiveContractId] = useState<ContractDocumentId | null>(null);
  const [terms, setTerms] = useState<DiscountTermHistoryItem[]>([]);
  const [contratos, setContratos] = useState<ContratoGeradoHistoryItem[]>([]);
  const [expandedTermIds, setExpandedTermIds] = useState<Record<string, boolean>>({});
  const [attachments, setAttachments] = useState<RegistrationDocumentAttachment[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(true);
  const [uploadingDocType, setUploadingDocType] = useState<RegistrationDocumentType | null>(null);
  const [uploadingDocProgress, setUploadingDocProgress] = useState<string | null>(null);
  const [deletingDocType, setDeletingDocType] = useState<RegistrationDocumentType | null>(null);
  const [previewDoc, setPreviewDoc] = useState<RegistrationDocumentAttachment | null>(null);
  const [coordinatorDocsOpen, setCoordinatorDocsOpen] = useState(false);
  const [validades, setValidades] = useState<DocumentValidadeRecord[]>([]);
  const [loadingValidades, setLoadingValidades] = useState(true);
  const [coordinatorUploadModal, setCoordinatorUploadModal] = useState<{
    slot: (typeof COORDINATOR_DOCUMENT_SLOTS)[number];
    docItem?: RegistrationDocumentAttachment;
    valItem?: DocumentValidadeRecord;
  } | null>(null);
  const [coordinatorModalFile, setCoordinatorModalFile] = useState<File | null>(null);
  const [coordinatorModalIssueDate, setCoordinatorModalIssueDate] = useState<string>('');
  const [coordinatorModalValidity, setCoordinatorModalValidity] = useState<string>('');
  const [coordinatorModalError, setCoordinatorModalError] = useState<string | null>(null);
  const [coordinatorModalProgress, setCoordinatorModalProgress] = useState<string | null>(null);
  const [coordinatorModalSubmitting, setCoordinatorModalSubmitting] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingTerms, setLoadingTerms] = useState(true);
  const [loadingContratos, setLoadingContratos] = useState(true);
  const [redownloadingKey, setRedownloadingKey] = useState<string | null>(null);
  const [confirmDeleteContrato, setConfirmDeleteContrato] =
    useState<ContratoGeradoHistoryItem | null>(null);
  const [deletingContratoId, setDeletingContratoId] = useState<string | null>(null);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const currentIndex = orderedIds.indexOf(registrationId);
  const prevId = currentIndex > 0 ? orderedIds[currentIndex - 1] : null;
  const nextId =
    currentIndex >= 0 && currentIndex < orderedIds.length - 1
      ? orderedIds[currentIndex + 1]
      : null;

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContractorRegistrationInput>({
    resolver: zodResolver(contractorRegistrationSchema),
  });

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsEditing(false);
    setMetaSavedMessage(null);

    try {
      const reg = await getCadastroById(registrationId);
      if (!reg) {
        setRecord(null);
        setError('Cadastro não encontrado.');
        return;
      }

      setRecord(reg);
      setStatusValue(reg.status);
      setNotesValue(reg.internalNotes || '');
      reset({
        registrationDate: reg.registrationDate,
        role: reg.role,
        fullName: reg.fullName,
        cpf: reg.cpf,
        rg: reg.rg,
        birthPlace: reg.birthPlace,
        nationality: reg.nationality,
        maritalStatus: reg.maritalStatus,
        birthDate: reg.birthDate,
        cnpj: reg.cnpj,
        companyAddress: reg.companyAddress,
        companyCep: reg.companyCep,
        fatherName: reg.fatherName,
        motherName: reg.motherName,
        email: reg.email,
        phone: reg.phone,
      });

      void markCadastroViewed(reg.id, reg.viewed, currentUserRef.current).catch(() => {});
    } catch (err) {
      setError(extractFriendlyFirestoreMessage(err, 'Erro ao carregar cadastro.'));
    } finally {
      setLoading(false);
    }
  }, [registrationId, reset]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  useEffect(() => {
    setLoadingTerms(true);
    const unsubTermos = subscribeToTermosByCadastro(
      registrationId,
      (list) => {
        setTerms(list);
        setLoadingTerms(false);
      },
      () => {
        setLoadingTerms(false);
      }
    );

    setLoadingContratos(true);
    const unsubContratos = subscribeToContratosGeradosByCadastro(
      registrationId,
      (list) => {
        setContratos(list);
        setLoadingContratos(false);
      },
      () => {
        setLoadingContratos(false);
      }
    );

    setLoadingAttachments(true);
    const unsubDocumentos = subscribeToDocumentosByCadastro(
      registrationId,
      (docsList) => {
        setAttachments(docsList);
        setLoadingAttachments(false);
      },
      () => {
        setLoadingAttachments(false);
      }
    );

    setLoadingValidades(true);
    const unsubValidades = subscribeToValidadesByCadastro(
      registrationId,
      (valList) => {
        setValidades(valList);
        setLoadingValidades(false);
      },
      () => {
        setLoadingValidades(false);
      }
    );

    let unsubAuditoria = () => {};
    if (currentUser.role === 'admin') {
      unsubAuditoria = subscribeToAuditoriaByCadastro(
        registrationId,
        (logs) => {
          setAuditLogs(logs);
        },
        () => {}
      );
    } else {
      setAuditLogs([]);
    }

    return () => {
      unsubTermos();
      unsubContratos();
      unsubDocumentos();
      unsubValidades();
      unsubAuditoria();
    };
  }, [registrationId, currentUser.role]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contractMenuRef.current && !contractMenuRef.current.contains(e.target as Node)) {
        setContractMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contractMenuOpen) {
          setContractMenuOpen(false);
          return;
        }
        if (confirmDeleteContrato) {
          setConfirmDeleteContrato(null);
          return;
        }
        if (activeContractId) {
          setActiveContractId(null);
          return;
        }
        if (coordinatorUploadModal) {
          setCoordinatorUploadModal(null);
          return;
        }
        if (previewDoc) {
          setPreviewDoc(null);
          return;
        }
        if (termModalOpen) {
          setTermModalOpen(false);
          return;
        }
        if (confirmDeleteOpen) {
          setConfirmDeleteOpen(false);
          return;
        }
        onClose();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (isTyping || isEditing || termModalOpen || activeContractId || coordinatorUploadModal) return;

      if (e.key === 'ArrowLeft' && prevId) {
        e.preventDefault();
        onSelectId(prevId);
      } else if (e.key === 'ArrowRight' && nextId) {
        e.preventDefault();
        onSelectId(nextId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    onClose,
    prevId,
    nextId,
    onSelectId,
    isEditing,
    confirmDeleteOpen,
    termModalOpen,
    activeContractId,
    contractMenuOpen,
    confirmDeleteContrato,
    previewDoc,
    coordinatorUploadModal,
  ]);

  const handleUploadAttachment = async (
    tipo: RegistrationDocumentType,
    file: File | null,
    alreadyExists: boolean
  ) => {
    if (!file || !record) return;
    setUploadingDocType(tipo);
    setUploadingDocProgress(null);
    const compressionRef: { current: PdfCompressionSummary | null } = { current: null };
    try {
      const prepared = await prepareAttachmentFile(file, tipo, {
        onProgress: (msg) => setUploadingDocProgress(msg),
        onCompressionComplete: (summary) => {
          compressionRef.current = summary;
        },
      });
      setUploadingDocProgress('Enviando...');
      await upsertCadastroDocumento({
        cadastroId: record.id,
        attachment: prepared,
        alreadyExists,
        actor: currentUser,
      });
      if (compressionRef.current) {
        showToast(
          formatPdfCompressionToast(compressionRef.current, formatBytesLabel),
          compressionRef.current.usedRasterization ? 'info' : 'success'
        );
      }
      showToast(alreadyExists ? 'Documento atualizado.' : 'Documento anexado ao cadastro.');
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, 'Não foi possível salvar o documento.'),
        'error'
      );
    } finally {
      setUploadingDocType((curr) => (curr === tipo ? null : curr));
      setUploadingDocProgress(null);
    }
  };

  const handleOpenCoordinatorUploadModal = (
    slot: (typeof COORDINATOR_DOCUMENT_SLOTS)[number],
    docItem?: RegistrationDocumentAttachment,
    valItem?: DocumentValidadeRecord
  ) => {
    setCoordinatorUploadModal({ slot, docItem, valItem });
    setCoordinatorModalFile(null);
    setCoordinatorModalIssueDate('');
    setCoordinatorModalValidity('');
    setCoordinatorModalError(null);
    setCoordinatorModalProgress(null);
  };

  const handleCloseCoordinatorUploadModal = () => {
    if (coordinatorModalSubmitting) return;
    setCoordinatorUploadModal(null);
    setCoordinatorModalFile(null);
    setCoordinatorModalIssueDate('');
    setCoordinatorModalValidity('');
    setCoordinatorModalError(null);
    setCoordinatorModalProgress(null);
  };

  const handleSubmitCoordinatorModal = async () => {
    if (!coordinatorUploadModal || !record) return;
    const { slot, docItem, valItem } = coordinatorUploadModal;
    const isCTPS = slot.type === 'ctps';

    if (!coordinatorModalFile) {
      setCoordinatorModalError('Selecione um arquivo PDF para enviar.');
      return;
    }

    if (!isCTPS) {
      if (!coordinatorModalValidity.trim()) {
        setCoordinatorModalError('Informe a data de validade do documento.');
        return;
      }
      if (!isValidValidityDateInput(coordinatorModalValidity)) {
        setCoordinatorModalError(
          `Data de validade inválida. Informe uma data válida entre 2000 e ${new Date().getUTCFullYear() + 10}.`
        );
        return;
      }
    }

    setCoordinatorModalSubmitting(true);
    setCoordinatorModalError(null);
    setCoordinatorModalProgress(null);
    const compressionRef: { current: PdfCompressionSummary | null } = { current: null };

    try {
      const prepared = await prepareAttachmentFile(coordinatorModalFile, slot.type, {
        onProgress: (msg) => setCoordinatorModalProgress(msg),
        onCompressionComplete: (summary) => {
          compressionRef.current = summary;
        },
      });
      setCoordinatorModalProgress('Enviando...');
      await upsertCadastroDocumento({
        cadastroId: record.id,
        attachment: prepared,
        validityDate: isCTPS ? null : coordinatorModalValidity.trim(),
        alreadyExists: Boolean(docItem),
        valAlreadyExists: Boolean(valItem),
        actor: currentUser,
      });

      if (compressionRef.current) {
        showToast(
          formatPdfCompressionToast(compressionRef.current, formatBytesLabel),
          compressionRef.current.usedRasterization ? 'info' : 'success'
        );
      }
      showToast(
        docItem
          ? `${slot.title} atualizado com sucesso.`
          : `${slot.title} anexado com sucesso.`
      );
      setCoordinatorUploadModal(null);
      setCoordinatorModalFile(null);
      setCoordinatorModalIssueDate('');
      setCoordinatorModalValidity('');
      setCoordinatorModalError(null);
      setCoordinatorModalProgress(null);
    } catch (err) {
      const msg = extractFriendlyFirestoreMessage(err, 'Erro ao enviar documento.');
      setCoordinatorModalError(msg);
      showToast(msg, 'error');
    } finally {
      setCoordinatorModalSubmitting(false);
      setCoordinatorModalProgress(null);
    }
  };

  const handleDeleteAttachment = async (attachment: RegistrationDocumentAttachment) => {
    if (!record || !isAdmin) return;
    setDeletingDocType(attachment.tipo);
    try {
      await deleteCadastroDocumento({
        cadastroId: record.id,
        tipo: attachment.tipo,
        fileName: attachment.nomeArquivo,
        actor: currentUser,
      });
      if (previewDoc?.tipo === attachment.tipo) {
        setPreviewDoc(null);
      }
      showToast('Documento excluído do cadastro.');
    } catch (err) {
      showToast(
        extractFriendlyFirestoreMessage(err, 'Erro ao excluir documento.'),
        'error'
      );
    } finally {
      setDeletingDocType((curr) => (curr === attachment.tipo ? null : curr));
    }
  };

  const handleCopyAll = async () => {
    if (!record) return;
    await copyText(formatRegistrationAsText(record));
    setCopiedAll(true);
    showToast('Todos os dados do cadastro foram copiados.');
    window.setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleCopyField = async (key: string, label: string, value: string) => {
    await copyText(value);
    setCopiedFieldKey(key);
    showToast(`${label} copiado.`);
    window.setTimeout(() => setCopiedFieldKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const handleStatusChange = async (newStatus: RegistrationStatus) => {
    if (!record) return;
    const prev = record.status;
    setStatusValue(newStatus);
    setSavingMeta(true);
    setMetaSavedMessage(null);
    try {
      await updateCadastroStatus(record.id, prev, newStatus, currentUser);
      setRecord({ ...record, status: newStatus });
      setMetaSavedMessage('Status atualizado');
      showToast(`Status alterado para "${newStatus}".`);
    } catch {
      setStatusValue(prev);
      showToast('Não foi possível alterar o status.', 'error');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!record) return;
    setSavingMeta(true);
    setMetaSavedMessage(null);
    try {
      await updateCadastroNotes(record.id, notesValue, currentUser);
      setRecord({ ...record, internalNotes: notesValue });
      setMetaSavedMessage('Observações salvas');
      showToast('Observações internas salvas.');
    } catch {
      showToast('Erro ao salvar observações.', 'error');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleMarkUnseen = async () => {
    if (!record) return;
    setSavingMeta(true);
    try {
      await markCadastroUnseen(record.id, currentUser);
      showToast('Cadastro marcado como não visto.', 'info');
      onClose();
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveEdit = async (data: ContractorRegistrationInput) => {
    if (!record) return;
    setSaveEditError(null);
    try {
      await updateCadastroFull(record.id, data, currentUser);
      const refreshed = await getCadastroById(record.id);
      if (refreshed) {
        setRecord(refreshed);
      }
      setIsEditing(false);
      showToast('Alterações cadastrais salvas com sucesso.');
    } catch (err) {
      setSaveEditError(extractFriendlyFirestoreMessage(err, 'Erro ao salvar alterações.'));
    }
  };

  const handleRedownloadDocx = async (term: DiscountTermHistoryItem) => {
    setRedownloadingKey(`${term.id}:docx`);
    try {
      await exportDiscountTermToDocx(
        term.templateFields,
        term.contractorCompanyName || record?.fullName,
        term.selectedDocuments
      );
      await recordTermRedownloadAudit({
        cadastroId: registrationId,
        termoId: term.id,
        format: 'docx',
        actor: currentUser,
      });
      showToast('Termo em Word (.docx) baixado novamente.');
    } finally {
      setRedownloadingKey(null);
    }
  };

  const handleRedownloadPdf = async (term: DiscountTermHistoryItem) => {
    setRedownloadingKey(`${term.id}:pdf`);
    try {
      exportDiscountTermToPdf(
        term.templateFields,
        term.contractorCompanyName || record?.fullName,
        term.selectedDocuments
      );
      await recordTermRedownloadAudit({
        cadastroId: registrationId,
        termoId: term.id,
        format: 'pdf',
        actor: currentUser,
      });
      showToast('Termo em PDF baixado novamente.');
    } finally {
      setRedownloadingKey(null);
    }
  };

  const handleRedownloadContrato = async (
    item: ContratoGeradoHistoryItem,
    format: 'docx' | 'pdf'
  ) => {
    const def = getContractDefinition(item.tipo);
    const nameHint =
      item.camposTemplate.CONTRATADA_RAZAO_SOCIAL ||
      item.camposTemplate.PRESTADORA_RAZAO_SOCIAL ||
      record?.fullName ||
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
        cadastroId: registrationId,
        contratoId: item.id,
        tipo: item.tipo,
        format,
        actor: currentUser,
        razaoSocialHint: nameHint,
      }).catch(() => {});
      showToast(
        `${def.shortTitle} em ${format === 'docx' ? 'Word (.docx)' : 'PDF'} baixado novamente.`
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
    if (!confirmDeleteContrato || currentUser.role !== 'admin') return;
    setDeletingContratoId(confirmDeleteContrato.id);
    try {
      await deleteContratoGeradoWithAudit({
        contratoId: confirmDeleteContrato.id,
        cadastroId: registrationId,
        tipo: confirmDeleteContrato.tipo,
        actor: currentUser,
      });
      showToast('Registro removido do histórico.', 'info');
      setConfirmDeleteContrato(null);
    } catch (err) {
      showToast(extractFriendlyFirestoreMessage(err, 'Não foi possível excluir o registro.'), 'error');
    } finally {
      setDeletingContratoId(null);
    }
  };

  const handleDelete = async () => {
    if (!record || currentUser.role !== 'admin') return;
    setIsDeleting(true);
    try {
      await deleteCadastroWithCascade(record.id, record.fullName, currentUser);
      showToast(`Cadastro de ${record.fullName} excluído.`, 'info');
      if (nextId) {
        onSelectId(nextId);
      } else if (prevId) {
        onSelectId(prevId);
      } else {
        onClose();
      }
    } catch (err) {
      setError(extractFriendlyFirestoreMessage(err, 'Erro ao excluir cadastro.'));
    } finally {
      setIsDeleting(false);
      setConfirmDeleteOpen(false);
    }
  };

  const editInputClass =
    'w-full h-11 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15';

  const isAdmin = currentUser.role === 'admin';

  const content = (
    <>
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visualização completa do cadastro"
      className="fixed inset-0 z-50 bg-[var(--surface-bg)] text-[var(--text-primary)] overflow-y-auto flex flex-col animate-modal-expand"
    >
      {/* Cabeçalho fixo */}
      <header className="sticky top-0 z-20 bg-[var(--surface-card)]/95 backdrop-blur-sm border-b border-[var(--border-default)] px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar visualização (Esc)"
              title="Fechar (Esc)"
              className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Fechar</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!prevId}
                onClick={() => prevId && onSelectId(prevId)}
                title="Cadastro anterior (Seta esquerda)"
                aria-label="Cadastro anterior"
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              {currentIndex >= 0 && (
                <span className="px-2 text-xs tabular-nums font-medium text-[var(--text-secondary)] whitespace-nowrap">
                  {currentIndex + 1} de {orderedIds.length}
                </span>
              )}

              <button
                type="button"
                disabled={!nextId}
                onClick={() => nextId && onSelectId(nextId)}
                title="Próximo cadastro (Seta direita)"
                aria-label="Próximo cadastro"
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <span className="hidden sm:inline">Próximo</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {record && !isEditing && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTermModalOpen(true)}
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-4 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white shadow-sm whitespace-nowrap"
              >
                <ScrollText className="h-3.5 w-3.5 text-[#5eead4]" aria-hidden="true" />
                <span>Gerar Termo de Autorização de Desconto</span>
              </button>

              <div ref={contractMenuRef} className="relative">
                <button
                  type="button"
                  aria-expanded={contractMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setContractMenuOpen((prev) => !prev)}
                  className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3.5 rounded-[10px] border border-[#229A9A]/60 bg-[#229A9A]/10 hover:bg-[#229A9A]/20 text-xs font-semibold text-[#1b8181] dark:text-[#5eead4] whitespace-nowrap"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gerar contrato</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      contractMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {contractMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-64 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] shadow-[var(--shadow-elevated)] py-1.5 z-30"
                  >
                    {CONTRACT_LIST.map((def) => (
                      <button
                        key={def.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setContractMenuOpen(false);
                          setActiveContractId(def.id);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <span className="block text-xs font-semibold text-[var(--text-primary)]">
                          {def.shortTitle}
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                          {def.description}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopyAll}
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
              >
                {copiedAll ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>Copiar dados</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  exportRegistrationToPdf(record);
                  showToast('PDF da ficha gerado.');
                }}
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span className="hidden sm:inline">Exportar PDF</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  exportRegistrationToDocx(record);
                  showToast('Word (.docx) da ficha gerado.');
                }}
                className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#1F2E85] dark:text-[#8fa2ff]" aria-hidden="true" />
                <span className="hidden sm:inline">Exportar Word</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="hidden md:inline">Editar</span>
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="ameta-btn-interactive inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--status-error-border)] bg-[var(--surface-card)] text-xs font-medium text-[var(--status-error)] hover:bg-[var(--status-error-bg)] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Excluir</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {loading ? (
          <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-8 animate-pulse space-y-4">
            <div className="h-7 w-72 bg-[var(--surface-subtle)] rounded" />
            <div className="h-4 w-52 bg-[var(--surface-subtle)] rounded" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="h-14 bg-[var(--surface-subtle)] rounded-[10px]" />
              ))}
            </div>
          </div>
        ) : error || !record ? (
          <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-10 text-center">
            <p className="text-sm text-[var(--status-error)]">
              {error || 'Cadastro não encontrado.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 inline-flex h-10 items-center px-4 rounded-[10px] bg-[#1F2E85] text-white text-xs font-semibold"
            >
              Voltar à lista
            </button>
          </div>
        ) : isEditing ? (
          <form
            onSubmit={handleSubmit(handleSaveEdit)}
            className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 sm:p-8 space-y-5 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[var(--border-default)]">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Editar Ficha Cadastral
              </h2>
              <button
                type="button"
                onClick={() => {
                  reset();
                  setSaveEditError(null);
                  setIsEditing(false);
                }}
                className="inline-flex h-10 items-center gap-1.5 px-3 rounded-[10px] border border-[var(--border-default)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancelar</span>
              </button>
            </div>

            {saveEditError && (
              <div className="rounded-[10px] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error)]">
                {saveEditError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Data da Cadastro
                </label>
                <input
                  type="date"
                  className={`${editInputClass} tabular-nums`}
                  {...register('registrationDate')}
                />
                {errors.registrationDate && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.registrationDate.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Qual será a sua função na empresa{' '}
                  <span className="font-normal text-[var(--text-muted)]">(opcional)</span>
                </label>
                <select className={editInputClass} {...register('role')}>
                  <option value="">Selecionar sua resposta (opcional)</option>
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {errors.role && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.role.message}</p>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Nome Completo
                </label>
                <input type="text" className={editInputClass} {...register('fullName')} />
                {errors.fullName && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe seu CPF
                </label>
                <Controller
                  name="cpf"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="text"
                      maxLength={14}
                      className={`${editInputClass} tabular-nums`}
                      value={field.value}
                      onChange={(e) => field.onChange(formatCPF(e.target.value))}
                    />
                  )}
                />
                {errors.cpf && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.cpf.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe seu RG
                </label>
                <input
                  type="text"
                  className={`${editInputClass} tabular-nums`}
                  {...register('rg')}
                />
                {errors.rg && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.rg.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe sua Naturalidade
                </label>
                <input type="text" className={editInputClass} {...register('birthPlace')} />
                {errors.birthPlace && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.birthPlace.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe sua Nacionalidade
                </label>
                <input type="text" className={editInputClass} {...register('nationality')} />
                {errors.nationality && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.nationality.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Estado Civil
                </label>
                <select className={editInputClass} {...register('maritalStatus')}>
                  <option value="">Selecionar sua resposta</option>
                  {MARITAL_STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {errors.maritalStatus && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.maritalStatus.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  DATA DE NASCIMENTO
                </label>
                <input
                  type="date"
                  className={`${editInputClass} tabular-nums`}
                  {...register('birthDate')}
                />
                {errors.birthDate && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.birthDate.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe o CNPJ de sua empresa{' '}
                  <span className="font-normal text-[var(--text-muted)]">(opcional)</span>
                </label>
                <Controller
                  name="cnpj"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="text"
                      maxLength={18}
                      className={`${editInputClass} tabular-nums`}
                      value={field.value}
                      onChange={(e) => field.onChange(formatCNPJ(e.target.value))}
                    />
                  )}
                />
                {errors.cnpj && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.cnpj.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe o CEP da sua empresa
                </label>
                <Controller
                  name="companyCep"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="text"
                      maxLength={9}
                      className={`${editInputClass} tabular-nums`}
                      value={field.value}
                      onChange={(e) => field.onChange(formatCEP(e.target.value))}
                    />
                  )}
                />
                {errors.companyCep && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.companyCep.message}
                  </p>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe endereço da sua empresa
                </label>
                <input type="text" className={editInputClass} {...register('companyAddress')} />
                {errors.companyAddress && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.companyAddress.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Nome completo do Pai
                </label>
                <input type="text" className={editInputClass} {...register('fatherName')} />
                {errors.fatherName && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.fatherName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Nome completo da Mãe
                </label>
                <input type="text" className={editInputClass} {...register('motherName')} />
                {errors.motherName && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">
                    {errors.motherName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe seu Email
                </label>
                <input type="email" className={editInputClass} {...register('email')} />
                {errors.email && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.email.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Informe o seu Telefone com DDD
                </label>
                <Controller
                  name="phone"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="tel"
                      maxLength={15}
                      className={`${editInputClass} tabular-nums`}
                      value={field.value}
                      onChange={(e) => field.onChange(formatPhone(e.target.value))}
                    />
                  )}
                />
                {errors.phone && (
                  <p className="mt-1 text-xs text-[var(--status-error)]">{errors.phone.message}</p>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border-default)] flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  reset();
                  setSaveEditError(null);
                  setIsEditing(false);
                }}
                className="inline-flex h-11 items-center px-4 rounded-[10px] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="ameta-btn-interactive inline-flex h-11 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salvar alterações</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            {/* Cartão resumo do prestador + seletor de status em 1 clique */}
            <div className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-5 sm:p-6 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                    {record.fullName}
                  </h1>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-[6px] border text-[11px] font-semibold ${getStatusPillStyle(
                      statusValue
                    )}`}
                  >
                    {statusValue}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  {record.role && (
                    <>
                      <span className="font-semibold text-[#229A9A]">{record.role}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="tabular-nums">
                    Data da Cadastro: {formatDateBR(record.registrationDate)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Enviado em {formatDateTimeBR(record.createdAt)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="fullscreen-status-select"
                    className="text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap"
                  >
                    Status
                  </label>
                  <select
                    id="fullscreen-status-select"
                    value={statusValue}
                    disabled={savingMeta}
                    onChange={(e) => void handleStatusChange(e.target.value as RegistrationStatus)}
                    className="h-11 px-3 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15"
                  >
                    {REGISTRATION_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={() => void handleMarkUnseen()}
                  className="ameta-btn-interactive inline-flex h-11 items-center gap-1.5 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Marcar não visto</span>
                </button>
              </div>
            </div>

            {/* Layout 2 colunas no desktop */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Coluna principal: 4 blocos de campos com cópia individual */}
              <div className="lg:col-span-7 space-y-5">
                {FIELD_BLOCKS.map((block) => (
                  <section
                    key={block.title}
                    className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]"
                  >
                    <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rotate-45 bg-[#229A9A] rounded-[1px]"
                      />
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {block.title}
                      </h2>
                    </div>

                    <dl
                      className={
                        block.title === 'Dados pessoais'
                          ? 'grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-[var(--border-default)]'
                          : 'divide-y divide-[var(--border-default)]'
                      }
                    >
                      {block.fields.map((field) => {
                        const rawValue = record[field.key];
                        const displayValue = field.isDate ? formatDateBR(rawValue) : rawValue;
                        const isFieldCopied = copiedFieldKey === field.key;

                        return (
                          <div
                            key={field.key}
                            className="bg-[var(--surface-card)] px-5 py-3.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <dt className="text-xs font-medium text-[var(--text-muted)]">
                                {field.label}
                              </dt>
                              <dd
                                className={`mt-1 text-sm text-[var(--text-primary)] break-words ${
                                  field.mono ? 'font-mono tabular-nums' : 'font-medium'
                                }`}
                              >
                                {displayValue || (
                                  <span className="text-[var(--text-muted)] font-normal">
                                    Não informado
                                  </span>
                                )}
                              </dd>
                            </div>

                            <button
                              type="button"
                              disabled={!displayValue}
                              onClick={() =>
                                void handleCopyField(field.key, field.label, displayValue)
                              }
                              aria-label={`Copiar ${field.label}`}
                              title={`Copiar ${field.label}`}
                              className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] transition-colors shrink-0"
                            >
                              {isFieldCopied ? (
                                <Check
                                  className="h-3.5 w-3.5 text-[var(--status-success)]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </dl>
                  </section>
                ))}

                {/* Documentos opcionais anexados (RG, CNH, Certificado MEI) */}
                <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
                  <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Paperclip className="h-4 w-4 text-[#229A9A]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        Documentos anexados (RG, CNH, Certificado MEI)
                      </h2>
                    </div>
                    <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                      {attachments.length} de {REGISTRATION_DOCUMENT_SLOTS.length} enviados
                    </span>
                  </div>

                  {loadingAttachments ? (
                    <div className="p-5 text-xs text-[var(--text-muted)] flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Carregando documentos anexados...</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-default)]">
                      {REGISTRATION_DOCUMENT_SLOTS.map((slot) => {
                        const docItem = attachments.find((a) => a.tipo === slot.type);
                        const isUploading = uploadingDocType === slot.type;
                        const isDeletingDoc = deletingDocType === slot.type;
                        const inputId = `admin-doc-upload-${record.id}-${slot.type}`;
                        const isImage = docItem?.mimeType.startsWith('image/');

                        return (
                          <div
                            key={slot.type}
                            className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              {docItem ? (
                                isImage ? (
                                  <img
                                    src={buildAttachmentDataUrl(docItem)}
                                    alt={slot.title}
                                    className="h-11 w-11 rounded-[8px] object-cover border border-[var(--border-default)] shrink-0"
                                  />
                                ) : (
                                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] bg-[#EEF1FC] dark:bg-[#1F2E85]/25 text-[#1F2E85] dark:text-[#8fa2ff] shrink-0">
                                    <FileText className="h-5 w-5" aria-hidden="true" />
                                  </span>
                                )
                              ) : (
                                <span className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] bg-[var(--surface-subtle)] border border-[var(--border-default)] text-[var(--text-muted)] shrink-0">
                                  <Paperclip className="h-4 w-4" aria-hidden="true" />
                                </span>
                              )}

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                                    {slot.title}
                                  </span>
                                  {docItem ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[10.5px] font-semibold text-[var(--status-success)]">
                                      Anexado
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-[var(--text-muted)]">
                                      Não enviado (opcional)
                                    </span>
                                  )}
                                </div>

                                {docItem ? (
                                  <p
                                    className="mt-0.5 text-xs text-[var(--text-secondary)] truncate"
                                    title={docItem.nomeArquivo}
                                  >
                                    {docItem.nomeArquivo} ·{' '}
                                    <span className="tabular-nums">
                                      {formatBytesLabel(docItem.tamanhoBytes)}
                                    </span>{' '}
                                    · {formatDateTimeBR(docItem.atualizadoEm)}
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                    {slot.description}
                                  </p>
                                )}

                                {isUploading && (
                                  <p className="mt-1 text-xs font-medium text-[#229A9A] flex items-center gap-1.5">
                                    <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                                    <span>{uploadingDocProgress || 'Enviando...'}</span>
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {docItem && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewDoc(docItem)}
                                    className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                                  >
                                    <Eye className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
                                    <span>Visualizar</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      downloadAttachmentFile(docItem);
                                      showToast(`Download de ${slot.title} iniciado.`);
                                    }}
                                    className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                                  >
                                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Baixar</span>
                                  </button>
                                </>
                              )}

                              <div className="relative inline-flex">
                                <label
                                  htmlFor={inputId}
                                  className={`inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors ${
                                    isUploading ? 'opacity-60 pointer-events-none' : ''
                                  }`}
                                >
                                  {isUploading ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>{docItem ? 'Substituir' : 'Anexar'}</span>
                                </label>

                                <input
                                  id={inputId}
                                  type="file"
                                  accept={slot.accept}
                                  disabled={isUploading || isDeletingDoc}
                                  className="sr-only"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] ?? null;
                                    e.target.value = '';
                                    void handleUploadAttachment(slot.type, file, Boolean(docItem));
                                  }}
                                />
                              </div>

                              {docItem && isAdmin && (
                                <button
                                  type="button"
                                  disabled={isDeletingDoc || isUploading}
                                  onClick={() => void handleDeleteAttachment(docItem)}
                                  title={`Excluir ${slot.title}`}
                                  aria-label={`Excluir ${slot.title}`}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--status-error-border)] bg-[var(--surface-card)] text-[var(--status-error)] hover:bg-[var(--status-error-bg)] disabled:opacity-50 transition-colors"
                                >
                                  {isDeletingDoc ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Documentos do colaborador (10 documentos técnicos, recolhido por padrão) */}
                <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
                  {(() => {
                    const stats = COORDINATOR_DOCUMENT_SLOTS.reduce(
                      (acc, slot) => {
                        const docItem = attachments.find((a) => a.tipo === slot.type);
                        if (!docItem) {
                          acc.pendentes++;
                          return acc;
                        }
                        acc.enviados++;
                        if (slot.type === 'ctps') {
                          acc.indeterminado++;
                          return acc;
                        }
                        const valItem = validades.find((v) => v.tipo === slot.type);
                        const info = calculateDocumentValidityStatus(slot.type, valItem?.validade);
                        if (info.status === 'vencido') {
                          acc.vencidos++;
                        } else if (info.status === 'vence_em_breve') {
                          acc.aVencer++;
                        } else if (info.status === 'em_dia') {
                          acc.emDia++;
                        }
                        return acc;
                      },
                      { enviados: 0, pendentes: 0, vencidos: 0, aVencer: 0, emDia: 0, indeterminado: 0 }
                    );

                    return (
                      <button
                        type="button"
                        onClick={() => setCoordinatorDocsOpen((prev) => !prev)}
                        className="w-full px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <Paperclip className="h-4 w-4 text-[#229A9A] shrink-0" aria-hidden="true" />
                          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            Documentos do colaborador
                          </h2>
                          <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums shrink-0">
                            {stats.enviados} de {COORDINATOR_DOCUMENT_SLOTS.length} enviados
                          </span>
                          {stats.vencidos > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-red-500/40 bg-red-500/15 text-[10.5px] font-bold text-red-700 dark:text-red-300 tabular-nums">
                              {stats.vencidos} vencido(s)
                            </span>
                          )}
                          {stats.aVencer > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-amber-500/40 bg-amber-500/20 text-[10.5px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                              {stats.aVencer} a vencer
                            </span>
                          )}
                          {stats.emDia > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[10.5px] font-semibold text-[var(--status-success)] tabular-nums">
                              {stats.emDia} em dia
                            </span>
                          )}
                        </div>
                        <ChevronDown
                          className={`h-4 w-4 text-[var(--text-muted)] transition-transform duration-200 shrink-0 ${
                            coordinatorDocsOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })()}

                  {coordinatorDocsOpen &&
                    (loadingAttachments || loadingValidades ? (
                      <div className="p-5 text-xs text-[var(--text-muted)] flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Carregando documentos e validades do colaborador...</span>
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border-default)]">
                        {COORDINATOR_DOCUMENT_SLOTS.map((slot) => {
                          const docItem = attachments.find((a) => a.tipo === slot.type);
                          const valItem = validades.find((v) => v.tipo === slot.type);
                          const isDeletingDoc = deletingDocType === slot.type;
                          const isUploadingCoord =
                            coordinatorModalSubmitting && coordinatorUploadModal?.slot.type === slot.type;
                          const valStatus = calculateDocumentValidityStatus(slot.type, valItem?.validade);

                          return (
                            <div
                              key={slot.type}
                              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <span className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] bg-[#EEF1FC] dark:bg-[#1F2E85]/25 text-[#1F2E85] dark:text-[#8fa2ff] shrink-0">
                                  <FileText className="h-5 w-5" aria-hidden="true" />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                                      {slot.title}
                                    </span>

                                    {!docItem ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[10.5px] font-medium text-[var(--text-muted)]">
                                        Pendente (PDF)
                                      </span>
                                    ) : slot.type === 'ctps' ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-slate-400/30 bg-slate-500/10 text-slate-700 dark:text-slate-300 text-[10.5px] font-semibold">
                                        Validade indeterminada
                                      </span>
                                    ) : valItem?.validade ? (
                                      valStatus.status === 'vencido' ? (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300 text-[10.5px] font-bold">
                                          Vencido há {valStatus.diasAtraso === 0 ? 'hoje' : `${valStatus.diasAtraso} dia(s)`} ({formatDateBR(valItem.validade)})
                                        </span>
                                      ) : valStatus.status === 'vence_em_breve' ? (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10.5px] font-bold">
                                          Vence em {valStatus.diasRestantes === 0 ? 'hoje' : `${valStatus.diasRestantes} dia(s)`} ({formatDateBR(valItem.validade)})
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[10.5px] font-semibold text-[var(--status-success)]">
                                          Em dia (válido até {formatDateBR(valItem.validade)})
                                        </span>
                                      )
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10.5px] font-semibold">
                                        Validade não informada
                                      </span>
                                    )}
                                  </div>

                                  {docItem ? (
                                    <p
                                      className="mt-0.5 text-xs text-[var(--text-secondary)] truncate"
                                      title={docItem.nomeArquivo}
                                    >
                                      {docItem.nomeArquivo} ·{' '}
                                      <span className="tabular-nums">
                                        {formatBytesLabel(docItem.tamanhoBytes)}
                                      </span>{' '}
                                      · {formatDateTimeBR(docItem.atualizadoEm)}
                                    </p>
                                  ) : (
                                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                      {slot.description}
                                    </p>
                                  )}

                                  {isUploadingCoord && (
                                    <p className="mt-1 text-xs font-medium text-[#229A9A] flex items-center gap-1.5">
                                      <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                                      <span>{coordinatorModalProgress || 'Enviando...'}</span>
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {docItem && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setPreviewDoc(docItem)}
                                      className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                                    >
                                      <Eye className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
                                      <span>Visualizar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        downloadAttachmentFile(docItem);
                                        showToast(`Download de ${slot.title} iniciado.`);
                                      }}
                                      className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                                    >
                                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Baixar</span>
                                    </button>
                                  </>
                                )}

                                <button
                                  type="button"
                                  disabled={isUploadingCoord || isDeletingDoc}
                                  onClick={() => handleOpenCoordinatorUploadModal(slot, docItem, valItem)}
                                  className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-60 transition-colors"
                                >
                                  {isUploadingCoord ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>{docItem ? 'Substituir' : 'Enviar'}</span>
                                </button>

                                {docItem && isAdmin && (
                                  <button
                                    type="button"
                                    disabled={isDeletingDoc || isUploadingCoord}
                                    onClick={() => void handleDeleteAttachment(docItem)}
                                    title={`Excluir ${slot.title}`}
                                    aria-label={`Excluir ${slot.title}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--status-error-border)] bg-[var(--surface-card)] text-[var(--status-error)] hover:bg-[var(--status-error-bg)] disabled:opacity-50 transition-colors"
                                  >
                                    {isDeletingDoc ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                </section>
              </div>

              {/* Coluna lateral: Observações internas, Termos gerados, Linha do tempo */}
              <div className="lg:col-span-5 space-y-5">
                {/* Observações internas */}
                <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-5 shadow-[var(--shadow-card)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <label
                      htmlFor="internal-notes-textarea"
                      className="text-sm font-semibold text-[var(--text-primary)]"
                    >
                      Observações internas
                    </label>
                    {metaSavedMessage && (
                      <span className="text-xs font-semibold text-[var(--status-success)]">
                        {metaSavedMessage}
                      </span>
                    )}
                  </div>
                  <textarea
                    id="internal-notes-textarea"
                    rows={4}
                    value={notesValue}
                    onChange={(e) => {
                      setNotesValue(e.target.value);
                      setMetaSavedMessage(null);
                    }}
                    placeholder="Anotações internas da equipe sobre conferência, contato ou encaminhamento..."
                    className="w-full p-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15"
                  />
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={() => void handleSaveNotes()}
                      className="ameta-btn-interactive inline-flex h-10 items-center gap-2 px-4 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white disabled:opacity-60"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salvar observações</span>
                    </button>
                  </div>
                </section>

                {/* Histórico de termos e contratos gerados */}
                <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
                  <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <ScrollText className="h-4 w-4 text-[#229A9A] shrink-0" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        Histórico de termos
                      </h2>
                      <span className="text-xs tabular-nums text-[var(--text-muted)]">
                        ({terms.length + contratos.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTermModalOpen(true)}
                      className="ameta-btn-interactive inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                    >
                      <ScrollText className="h-3.5 w-3.5 text-[#229A9A]" aria-hidden="true" />
                      <span>Novo termo</span>
                    </button>
                  </div>

                  {loadingTerms || loadingContratos ? (
                    <div className="p-5 text-xs text-[var(--text-muted)] flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Carregando histórico...</span>
                    </div>
                  ) : terms.length === 0 && contratos.length === 0 ? (
                    <div className="p-5 text-xs text-[var(--text-muted)]">
                      Nenhum termo ou contrato gerado para este prestador até o momento.
                    </div>
                  ) : (
                    <ul className="divide-y divide-[var(--border-default)]">
                      {[
                        ...terms.map((t) => ({ kind: 'termo' as const, sortDate: t.createdAt, data: t })),
                        ...contratos.map((c) => ({ kind: 'contrato' as const, sortDate: c.criadoEm, data: c })),
                      ]
                        .sort((a, b) => (b.sortDate || '').localeCompare(a.sortDate || ''))
                        .map((entry) => {
                          if (entry.kind === 'termo') {
                            const term = entry.data;
                            const paymentSummary =
                              term.paymentMode === 'integral'
                                ? 'Integral em nota única'
                                : term.paymentMode === 'parcelado'
                                  ? `Parcelado (${term.installmentsCount || '—'}x${
                                      term.installmentValueDisplay
                                        ? ` de R$ ${term.installmentValueDisplay}`
                                        : ''
                                    })`
                                  : 'Em branco (manual)';

                            const isDocxLoading = redownloadingKey === `${term.id}:docx`;
                            const isPdfLoading = redownloadingKey === `${term.id}:pdf`;
                            const docsList = term.selectedDocuments ?? [];
                            const isDocsExpanded = Boolean(expandedTermIds[term.id]);

                            return (
                              <li key={`termo-${term.id}`} className="p-4 space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--status-info-bg)] text-[10px] font-bold text-[#1F2E85] dark:text-[#8fa2ff]">
                                        Desconto
                                      </span>
                                      <p className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                                        {term.totalValueDisplay
                                          ? `R$ ${term.totalValueDisplay}`
                                          : 'Valor em branco'}
                                      </p>
                                    </div>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                      {paymentSummary}
                                      {term.startMonthYear ? ` · Início ${term.startMonthYear}` : ''}
                                    </p>
                                  </div>
                                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                                    {formatDateTimeBR(term.createdAt)}
                                  </span>
                                </div>

                                <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                                  Por <strong className="text-[var(--text-secondary)]">{term.generatedByName}</strong>
                                  {term.contractorCompanyName ? ` · ${term.contractorCompanyName}` : ''}
                                </p>

                                {docsList.length > 0 && (
                                  <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-subtle)]">
                                    <button
                                      type="button"
                                      aria-expanded={isDocsExpanded}
                                      onClick={() =>
                                        setExpandedTermIds((prev) => ({
                                          ...prev,
                                          [term.id]: !prev[term.id],
                                        }))
                                      }
                                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-[11.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] rounded-[8px] transition-colors"
                                    >
                                      <span className="tabular-nums">
                                        Documentos incluídos ({docsList.length})
                                      </span>
                                      <ChevronDown
                                        className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                                          isDocsExpanded ? 'rotate-180' : ''
                                        }`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                    {isDocsExpanded && (
                                      <ul className="px-3 pb-2.5 pt-1 border-t border-[var(--border-default)] list-disc pl-6 space-y-1 text-[11.5px] text-[var(--text-secondary)]">
                                        {docsList.map((docLabel, idx) => (
                                          <li key={`${term.id}-doc-${idx}`}>{docLabel}</li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    disabled={redownloadingKey !== null}
                                    onClick={() => void handleRedownloadDocx(term)}
                                    className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors whitespace-nowrap"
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
                                    onClick={() => void handleRedownloadPdf(term)}
                                    className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors whitespace-nowrap"
                                  >
                                    {isPdfLoading ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                    <span>PDF</span>
                                  </button>
                                </div>
                              </li>
                            );
                          }

                          const contrato = entry.data;
                          const def = getContractDefinition(contrato.tipo);
                          const isDocxLoading = redownloadingKey === `${contrato.id}:docx`;
                          const isPdfLoading = redownloadingKey === `${contrato.id}:pdf`;
                          const subtitle =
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
                              : contrato.camposTemplate.PRESTADORA_RAZAO_SOCIAL ||
                                contrato.camposTemplate.COLAB_FUNCAO ||
                                'Termo de Entrega e Devolução de EPI';

                          return (
                            <li key={`contrato-${contrato.id}`} className="p-4 space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[#229A9A]/15 text-[10px] font-bold text-[#1b8181] dark:text-[#5eead4]">
                                      {def.filterLabel}
                                    </span>
                                    <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                                      {def.shortTitle}
                                    </p>
                                  </div>
                                  {subtitle && (
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                                      {subtitle}
                                    </p>
                                  )}
                                </div>
                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                                  {formatDateTimeBR(contrato.criadoEm)}
                                </span>
                              </div>

                              <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                                Por{' '}
                                <strong className="text-[var(--text-secondary)]">
                                  {contrato.geradoPorNome}
                                </strong>{' '}
                                · Gerado originalmente em {contrato.formato.toUpperCase()}
                              </p>

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <button
                                  type="button"
                                  disabled={redownloadingKey !== null}
                                  onClick={() => void handleRedownloadContrato(contrato, 'docx')}
                                  className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors whitespace-nowrap"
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
                                  className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors whitespace-nowrap"
                                >
                                  {isPdfLoading ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>PDF</span>
                                </button>

                                {isAdmin && (
                                  <button
                                    type="button"
                                    disabled={deletingContratoId === contrato.id}
                                    onClick={() => setConfirmDeleteContrato(contrato)}
                                    title="Excluir registro do histórico"
                                    aria-label="Excluir registro do histórico"
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--status-error-border)] bg-[var(--surface-card)] text-[var(--status-error)] hover:bg-[var(--status-error-bg)] disabled:opacity-50 transition-colors"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </section>

                {/* Linha do tempo / Auditoria (somente admin) */}
                {isAdmin && (
                  <section className="bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-card)]">
                    <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center gap-2">
                      <History className="h-4 w-4 text-[var(--brand-royal)] dark:text-[#8fa2ff]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        Linha do tempo (Auditoria)
                      </h2>
                    </div>

                    {auditLogs.length === 0 ? (
                      <div className="p-5 text-xs text-[var(--text-muted)]">
                        Nenhum evento registrado ainda.
                      </div>
                    ) : (
                      <ul className="p-4 space-y-3 max-h-80 overflow-y-auto">
                        {auditLogs.map((log) => {
                          const actionLabel =
                            log.acao === 'ALTEROU_STATUS'
                              ? `Alterou status (${log.detalhes?.statusAnterior || ''} → ${log.detalhes?.statusNovo || ''})`
                              : formatAuditActionLabel(log.acao);
                          return (
                            <li key={log.id} className="relative pl-5 text-xs">
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-[#229A9A]"
                              />
                              <p className="text-[var(--text-primary)]">
                                <strong className="font-semibold">{log.nome}</strong>{' '}
                                <span className="text-[var(--text-secondary)]">— {actionLabel}</span>
                                {log.detalhes?.valorTotal ? ` · R$ ${log.detalhes.valorTotal}` : ''}
                              </p>
                              {log.detalhes?.resumo && (
                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 break-words">
                                  {log.detalhes.resumo}
                                </p>
                              )}
                              <p className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                                {formatDateTimeBR(log.criadoEm)}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>

      {termModalOpen && record && (
        <DiscountTermModal
          registration={record}
          currentUser={currentUser}
          lastTermDocuments={loadingTerms ? undefined : (terms[0]?.selectedDocuments ?? [])}
          onClose={() => setTermModalOpen(false)}
          onTermCreated={() => {}}
        />
      )}

      {activeContractId && record && (
        <ContractModal
          contractId={activeContractId}
          registration={record}
          currentUser={currentUser}
          onClose={() => setActiveContractId(null)}
          onContractCreated={() => {}}
        />
      )}

      {confirmDeleteContrato && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-contrato-title"
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-md bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-elevated)]">
            <h2
              id="delete-contrato-title"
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

      {confirmDeleteOpen && record && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="fullscreen-delete-title"
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-md bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-elevated)]">
            <h2
              id="fullscreen-delete-title"
              className="font-display text-lg font-bold text-[var(--text-primary)]"
            >
              Excluir cadastro
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">
              Tem certeza que deseja excluir permanentemente a ficha de{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {record.fullName}
              </strong>
              ? Esta ação também removerá o histórico de termos vinculado e não pode ser desfeita.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="inline-flex h-10 items-center px-4 rounded-[10px] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleDelete()}
                className="inline-flex h-10 items-center gap-2 px-4 rounded-[10px] bg-[var(--status-error)] hover:opacity-90 text-xs font-semibold text-white disabled:opacity-60"
              >
                {isDeleting ? (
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

      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-doc-title"
          className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-4xl max-h-[90vh] flex flex-col bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] overflow-hidden shadow-[var(--shadow-elevated)]">
            <div className="px-5 py-3.5 border-b border-[var(--border-default)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="preview-doc-title"
                  className="font-display text-sm font-bold text-[var(--text-primary)] truncate"
                >
                  {REGISTRATION_DOCUMENT_SLOTS.find((s) => s.type === previewDoc.tipo)?.title ||
                    COORDINATOR_DOCUMENT_SLOTS.find((s) => s.type === previewDoc.tipo)?.title ||
                    previewDoc.tipo}{' '}
                  — {previewDoc.nomeArquivo}
                </h2>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {formatBytesLabel(previewDoc.tamanhoBytes)} · {previewDoc.mimeType}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadAttachmentFile(previewDoc)}
                  className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[8px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Baixar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label="Fechar visualização"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[var(--surface-bg)] p-4 flex items-center justify-center min-h-[360px]">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  src={buildAttachmentDataUrl(previewDoc)}
                  title={previewDoc.nomeArquivo}
                  className="w-full h-[70vh] rounded-[8px] border border-[var(--border-default)] bg-white"
                />
              ) : (
                <img
                  src={buildAttachmentDataUrl(previewDoc)}
                  alt={previewDoc.nomeArquivo}
                  className="max-w-full max-h-[70vh] rounded-[8px] object-contain border border-[var(--border-default)]"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de envio / substituição de documentos do colaborador com controle de validade */}
      {coordinatorUploadModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="coord-upload-modal-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-[1px]"
        >
          <div className="animate-modal-expand w-full max-w-lg bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[12px] p-6 shadow-[var(--shadow-elevated)] space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] pb-3.5">
              <div>
                <h2
                  id="coord-upload-modal-title"
                  className="font-display text-base font-bold text-[var(--text-primary)]"
                >
                  {coordinatorUploadModal.docItem ? 'Substituir' : 'Enviar'} {coordinatorUploadModal.slot.title}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {coordinatorUploadModal.slot.description}
                </p>
              </div>
              <button
                type="button"
                disabled={coordinatorModalSubmitting}
                onClick={handleCloseCoordinatorUploadModal}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {coordinatorModalError && (
              <div className="rounded-[8px] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--status-error)] leading-relaxed">
                {coordinatorModalError}
              </div>
            )}

            {/* Arquivo PDF */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                Arquivo (somente PDF) *
              </label>
              <div className="flex items-center gap-3">
                <label
                  className={`relative inline-flex h-10 items-center gap-2 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors shrink-0 ${
                    coordinatorModalSubmitting ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{coordinatorModalFile ? 'Trocar arquivo' : 'Selecionar PDF'}</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={coordinatorModalSubmitting}
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setCoordinatorModalFile(f);
                      setCoordinatorModalError(null);
                    }}
                  />
                </label>
                <span className="text-xs text-[var(--text-secondary)] truncate">
                  {coordinatorModalFile
                    ? `${coordinatorModalFile.name} (${formatBytesLabel(coordinatorModalFile.size)})`
                    : coordinatorUploadModal.docItem
                      ? `Atual: ${coordinatorUploadModal.docItem.nomeArquivo}`
                      : 'Nenhum arquivo selecionado'}
                </span>
              </div>
              {coordinatorModalSubmitting && coordinatorModalProgress ? (
                <p className="mt-1.5 text-xs font-medium text-[#229A9A] flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>{coordinatorModalProgress}</span>
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Limite final: 700 KB (PDFs maiores serão comprimidos automaticamente).
                </p>
              )}
            </div>

            {/* Campo de validade */}
            {coordinatorUploadModal.slot.type === 'ctps' ? (
              <div className="rounded-[10px] border border-blue-500/20 bg-blue-500/10 p-3.5 text-xs text-blue-700 dark:text-blue-300">
                <p className="font-semibold">Validade Indeterminada</p>
                <p className="mt-0.5 text-[11.5px] opacity-90">
                  A CTPS (Carteira de Trabalho) não possui prazo de validade (indeterminado).
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <label
                        htmlFor="coord-modal-issue-date"
                        className="text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Data do documento
                      </label>
                      <span className="text-[11px] text-[#229A9A] font-medium whitespace-nowrap">
                        +{DOCUMENT_VALIDITY_MONTHS[coordinatorUploadModal.slot.type] === 24 ? '2 anos' : '1 ano'}
                      </span>
                    </div>
                    <input
                      id="coord-modal-issue-date"
                      type="date"
                      value={coordinatorModalIssueDate}
                      onChange={(e) => {
                        const nextIssue = e.target.value;
                        setCoordinatorModalIssueDate(nextIssue);
                        setCoordinatorModalError(null);
                        if (!nextIssue) {
                          return;
                        }
                        const computed = calculateValidityFromIssueDate(
                          coordinatorUploadModal.slot.type,
                          nextIssue
                        );
                        if (computed) {
                          setCoordinatorModalValidity(computed);
                        }
                      }}
                      className="w-full h-11 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15 tabular-nums"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <label
                        htmlFor="coord-modal-validity-date"
                        className="text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Data de validade *
                      </label>
                      <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                        Prazo padrão: {DOCUMENT_VALIDITY_MONTHS[coordinatorUploadModal.slot.type] === 24 ? '2 anos' : '1 ano'}
                      </span>
                    </div>
                    <input
                      id="coord-modal-validity-date"
                      type="date"
                      value={coordinatorModalValidity}
                      onChange={(e) => {
                        setCoordinatorModalValidity(e.target.value);
                        setCoordinatorModalError(null);
                      }}
                      className="w-full h-11 px-3.5 rounded-[10px] border border-[var(--border-default)] bg-[var(--surface-bg)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-royal)] focus:ring-2 focus:ring-[var(--brand-royal)]/15 tabular-nums"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-[var(--text-muted)]">
                  Informe a data do documento para calcular automaticamente {DOCUMENT_VALIDITY_MONTHS[coordinatorUploadModal.slot.type] === 24 ? '2 anos' : '1 ano'} a partir dela, ou ajuste a data de validade diretamente.
                </p>

                {coordinatorUploadModal.valItem?.validade && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Validade atual registrada: <strong>{formatDateBR(coordinatorUploadModal.valItem.validade)}</strong>
                  </p>
                )}

                {/* Avisos suaves de data */}
                {(() => {
                  if (!coordinatorModalValidity || !/^\d{4}-\d{2}-\d{2}$/.test(coordinatorModalValidity)) {
                    return null;
                  }
                  const info = calculateDocumentValidityStatus(
                    coordinatorUploadModal.slot.type,
                    coordinatorModalValidity
                  );
                  const standardMonths = DOCUMENT_VALIDITY_MONTHS[coordinatorUploadModal.slot.type] || 12;
                  const parsed = parseDateOnly(coordinatorModalValidity);

                  const baseDateStr =
                    coordinatorModalIssueDate && parseDateOnly(coordinatorModalIssueDate)
                      ? coordinatorModalIssueDate
                      : undefined;
                  const standardLimitStr = baseDateStr
                    ? addMonthsToDateString(baseDateStr, standardMonths)
                    : null;
                  const limitDate = standardLimitStr
                    ? parseDateOnly(standardLimitStr)
                    : (() => {
                        const now = new Date();
                        return new Date(
                          Date.UTC(
                            now.getUTCFullYear(),
                            now.getUTCMonth() + standardMonths,
                            now.getUTCDate()
                          )
                        );
                      })();

                  const isPast = info.status === 'vencido';
                  const isAboveStandard = parsed && limitDate ? parsed > limitDate : false;

                  return (
                    <div className="mt-2 space-y-1">
                      {baseDateStr && (
                        <p className="text-xs font-medium text-[#229A9A]">
                          Válido até {formatDateBR(coordinatorModalValidity)} ({standardMonths === 24 ? '+2 anos' : '+1 ano'} a partir de {formatDateBR(baseDateStr)}).
                        </p>
                      )}
                      {isPast && (
                        <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                          <span>⚠️</span>
                          <span>Este documento já está vencido.</span>
                        </p>
                      )}
                      {!isPast && isAboveStandard && (
                        <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
                          <span>ℹ️</span>
                          <span>Acima do prazo padrão de {standardMonths} meses.</span>
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border-default)] flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={coordinatorModalSubmitting}
                onClick={handleCloseCoordinatorUploadModal}
                className="h-10 px-4 rounded-[10px] border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  coordinatorModalSubmitting ||
                  !coordinatorModalFile ||
                  (coordinatorUploadModal.slot.type !== 'ctps' && !coordinatorModalValidity.trim())
                }
                onClick={() => void handleSubmitCoordinatorModal()}
                className="ameta-btn-interactive inline-flex h-10 items-center gap-2 px-5 rounded-[10px] bg-[#1F2E85] hover:bg-[#2536A8] text-xs font-semibold text-white disabled:opacity-50"
              >
                {coordinatorModalSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>{coordinatorModalProgress || 'Enviando...'}</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Confirmar e Enviar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (typeof document === 'undefined') {
    return content;
  }

  return createPortal(content, document.body);
}
