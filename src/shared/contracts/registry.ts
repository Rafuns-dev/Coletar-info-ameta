import type { AuditAction } from '../schema.ts';

export type ContractDocumentId = 'contrato_equipamento' | 'termo_epi';

export interface ContractDefinition {
  id: ContractDocumentId;
  title: string;
  shortTitle: string;
  filterLabel: string;
  description: string;
  templateUrl: string;
  filePrefix: string;
  auditActions: {
    generateDocx: AuditAction;
    generatePdf: AuditAction;
    redownloadDocx: AuditAction;
    redownloadPdf: AuditAction;
  };
}

export const CONTRACT_REGISTRY: Record<ContractDocumentId, ContractDefinition> = {
  contrato_equipamento: {
    id: 'contrato_equipamento',
    title: 'Contrato de Responsabilidade e Uso de Equipamento',
    shortTitle: 'Contrato de Equipamento',
    filterLabel: 'Equipamento',
    description:
      'Cessão temporária de uso de equipamento (notebook, celular, tablet ou outro) para colaborador PJ.',
    templateUrl: '/templates/Modelo_Contrato_Equipamento_com_campos.docx',
    filePrefix: 'contrato-equipamento',
    auditActions: {
      generateDocx: 'GEROU_CONTRATO_EQUIPAMENTO_DOCX',
      generatePdf: 'GEROU_CONTRATO_EQUIPAMENTO_PDF',
      redownloadDocx: 'REBAIXOU_CONTRATO_DOCX',
      redownloadPdf: 'REBAIXOU_CONTRATO_PDF',
    },
  },
  termo_epi: {
    id: 'termo_epi',
    title: 'Termo de Entrega e Devolução de EPI',
    shortTitle: 'Termo de EPI',
    filterLabel: 'EPI',
    description:
      'Relação de Equipamentos de Proteção Individual entregues ao responsável técnico / colaborador PJ.',
    templateUrl: '/templates/Modelo_Termo_EPI_com_campos.docx',
    filePrefix: 'termo-epi',
    auditActions: {
      generateDocx: 'GEROU_TERMO_EPI_DOCX',
      generatePdf: 'GEROU_TERMO_EPI_PDF',
      redownloadDocx: 'REBAIXOU_CONTRATO_DOCX',
      redownloadPdf: 'REBAIXOU_CONTRATO_PDF',
    },
  },
};

export const CONTRACT_LIST: ContractDefinition[] = [
  CONTRACT_REGISTRY.contrato_equipamento,
  CONTRACT_REGISTRY.termo_epi,
];

export function getContractDefinition(id: ContractDocumentId): ContractDefinition {
  return CONTRACT_REGISTRY[id];
}
