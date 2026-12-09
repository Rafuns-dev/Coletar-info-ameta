import type { AuditAction } from './schema.ts';

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN: 'Login no painel',
  LOGOUT: 'Saída do painel',
  LOGOUT_INATIVIDADE: 'Saída por inatividade',
  ABRIU_CADASTRO: 'Abriu o cadastro',
  EDITOU_CADASTRO: 'Editou o cadastro',
  ALTEROU_STATUS: 'Alterou status',
  SALVOU_OBSERVACOES: 'Atualizou observações internas',
  EXCLUIU_CADASTRO: 'Excluiu cadastro',
  GEROU_TERMO_DOCX: 'Gerou Termo de Desconto (Word .docx)',
  GEROU_TERMO_PDF: 'Gerou Termo de Desconto (PDF)',
  REBAIXOU_TERMO_DOCX: 'Baixou novamente Termo de Desconto (Word .docx)',
  REBAIXOU_TERMO_PDF: 'Baixou novamente Termo de Desconto (PDF)',
  GEROU_CONTRATO_EQUIPAMENTO_DOCX: 'Gerou Contrato de Equipamento (Word .docx)',
  GEROU_CONTRATO_EQUIPAMENTO_PDF: 'Gerou Contrato de Equipamento (PDF)',
  GEROU_TERMO_EPI_DOCX: 'Gerou Termo de EPI (Word .docx)',
  GEROU_TERMO_EPI_PDF: 'Gerou Termo de EPI (PDF)',
  REBAIXOU_CONTRATO_DOCX: 'Baixou novamente Contrato/EPI (Word .docx)',
  REBAIXOU_CONTRATO_PDF: 'Baixou novamente Contrato/EPI (PDF)',
  CRIOU_USUARIO: 'Criou usuário do painel',
  ATUALIZOU_USUARIO: 'Atualizou usuário do painel',
  REMOVEU_USUARIO: 'Removeu usuário do painel',
  ANEXOU_DOCUMENTO: 'Anexou/atualizou documento',
  EXCLUIU_DOCUMENTO: 'Excluiu documento',
};

export function formatAuditActionLabel(acao: AuditAction | string): string {
  return (AUDIT_ACTION_LABELS as Record<string, string>)[acao] || acao;
}
