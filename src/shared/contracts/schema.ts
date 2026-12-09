import { z } from 'zod';
import type { ContractDocumentId } from './registry.ts';

export const contractDocumentIdSchema = z.enum(['contrato_equipamento', 'termo_epi']);

export const epiEstadoSchema = z.enum(['blank', 'bom', 'regular']);
export type EpiEstado = z.infer<typeof epiEstadoSchema>;

export const epiRowInputSchema = z.object({
  ca: z.string().max(40, 'O CA pode ter no máximo 40 caracteres.'),
  qtd: z.string().max(20, 'A quantidade pode ter no máximo 20 caracteres.'),
  estado: epiEstadoSchema,
  desc: z.string().max(120, 'A descrição pode ter no máximo 120 caracteres.').optional(),
});

export type EpiRowInput = z.infer<typeof epiRowInputSchema>;

export const equipmentContractFormSchema = z.object({
  contratadaRazaoSocial: z
    .string()
    .trim()
    .min(1, 'Informe a Razão Social / Nome Empresarial da Contratada.')
    .max(250, 'A Razão Social pode ter no máximo 250 caracteres.'),
  contratadaCnpj: z
    .string()
    .trim()
    .min(1, 'Informe o CNPJ da Contratada.')
    .max(40, 'O CNPJ pode ter no máximo 40 caracteres.'),
  representanteNome: z
    .string()
    .trim()
    .min(1, 'Informe o nome do Representante Legal.')
    .max(150, 'O nome do representante pode ter no máximo 150 caracteres.'),
  representanteCpf: z
    .string()
    .trim()
    .min(1, 'Informe o CPF do Representante.')
    .max(30, 'O CPF pode ter no máximo 30 caracteres.'),
  contratadaEndereco: z
    .string()
    .trim()
    .min(1, 'Informe o endereço da Contratada.')
    .max(350, 'O endereço pode ter no máximo 350 caracteres.'),
  equipTipo: z
    .string()
    .trim()
    .min(1, 'Informe o tipo do equipamento (ex.: Notebook, Celular, Tablet).')
    .max(120, 'O tipo do equipamento pode ter no máximo 120 caracteres.'),
  equipMarcaModelo: z
    .string()
    .trim()
    .min(1, 'Informe a marca e o modelo do equipamento.')
    .max(200, 'A marca/modelo pode ter no máximo 200 caracteres.'),
  equipSerie: z
    .string()
    .trim()
    .min(1, 'Informe o número de série do equipamento.')
    .max(120, 'O número de série pode ter no máximo 120 caracteres.'),
  acessCarregador: z.boolean(),
  acessMochila: z.boolean(),
  acessMouse: z.boolean(),
  acessOutros: z.boolean(),
  acessOutrosTexto: z
    .string()
    .max(200, 'O campo Outros acessórios pode ter no máximo 200 caracteres.'),
  localData: z
    .string()
    .trim()
    .min(1, 'Informe o local e data.')
    .max(180, 'O local e data pode ter no máximo 180 caracteres.'),
});

export type EquipmentContractFormInput = z.infer<typeof equipmentContractFormSchema>;

export const epiTermFormSchema = z.object({
  prestadoraRazaoSocial: z
    .string()
    .trim()
    .min(1, 'Informe a Razão Social da Empresa Prestadora (PJ).')
    .max(250, 'A Razão Social pode ter no máximo 250 caracteres.'),
  prestadoraCnpj: z
    .string()
    .trim()
    .min(1, 'Informe o CNPJ da Empresa Prestadora (PJ).')
    .max(40, 'O CNPJ pode ter no máximo 40 caracteres.'),
  colabNome: z
    .string()
    .trim()
    .min(1, 'Informe o nome do responsável técnico / colaborador.')
    .max(150, 'O nome pode ter no máximo 150 caracteres.'),
  colabCpf: z
    .string()
    .trim()
    .min(1, 'Informe o CPF do colaborador.')
    .max(30, 'O CPF pode ter no máximo 30 caracteres.'),
  colabFuncao: z
    .string()
    .trim()
    .min(1, 'Informe a função do colaborador.')
    .max(120, 'A função pode ter no máximo 120 caracteres.'),
  assinComodanteNome: z
    .string()
    .max(150, 'O nome do representante da Ameta pode ter no máximo 150 caracteres.'),
  localData: z
    .string()
    .trim()
    .min(1, 'Informe o local e data.')
    .max(180, 'O local e data pode ter no máximo 180 caracteres.'),
  itens: z
    .array(epiRowInputSchema)
    .length(8, 'A relação de EPIs deve conter exatamente 8 linhas.'),
});

export type EpiTermFormInput = z.infer<typeof epiTermFormSchema>;

export const contratoGeradoRecordSchema = z.object({
  tipo: contractDocumentIdSchema,
  cadastroId: z.string().trim().min(1).max(128),
  camposTemplate: z
    .record(z.string().min(1).max(64), z.string().max(500))
    .refine((obj) => Object.keys(obj).length >= 1 && Object.keys(obj).length <= 60, {
      message: 'Mapa de campos do contrato inválido.',
    }),
  formato: z.enum(['docx', 'pdf']),
});

export type ContratoGeradoCreateInput = z.infer<typeof contratoGeradoRecordSchema>;

export interface ContratoGeradoHistoryItem {
  id: string;
  tipo: ContractDocumentId;
  cadastroId: string;
  camposTemplate: Record<string, string>;
  formato: 'docx' | 'pdf';
  geradoPorUid: string;
  geradoPorNome: string;
  geradoPorEmail: string;
  criadoEm: string;
}
