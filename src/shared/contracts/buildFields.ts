import type { AmetaCompanyInfo } from '../ametaCompany.ts';
import { formatLocalDatePtBR } from '../numberToWordsPt.ts';
import type { ContractorRegistrationDetail } from '../schema.ts';
import { formatCEP, formatCNPJ, formatCPF, onlyDigits } from '../validators.ts';
import type {
  EpiEstado,
  EpiRowInput,
  EpiTermFormInput,
  EquipmentContractFormInput,
} from './schema.ts';

export const BLANK_EQUIPMENT_OTHERS_TEXT = '____________________________';
export const BLANK_EPI_CA = '____';
export const BLANK_EPI_QTD = '____';
export const BLANK_EPI_ESTADO = '☐ Bom   ☐ Regular';
export const BLANK_EPI_OUTROS_DESC = 'Outros: ________________';
export const BLANK_EPI_COMODANTE_SIGNER = '__________________________________';

export const EPI_FIXED_DESCRIPTIONS: readonly string[] = [
  'Capacete c/ jugular',
  'Óculos de proteção',
  'Luvas de proteção',
  'Botina de segurança',
  'Protetor auricular',
  'Cinturão paraquedista',
  'Talabarte / Trava-quedas',
  'Outros:',
];

export const EQUIPMENT_TYPE_SUGGESTIONS = ['Notebook', 'Celular', 'Tablet'] as const;

export function createDefaultEpiRows(): EpiRowInput[] {
  return Array.from({ length: 8 }, (_, idx) => ({
    ca: '',
    qtd: '',
    estado: 'blank' as EpiEstado,
    ...(idx === 7 ? { desc: '' } : {}),
  }));
}

export function buildDefaultContractorAddress(
  cadastro: Pick<ContractorRegistrationDetail, 'companyAddress' | 'companyCep'>
): string {
  const formattedCep = formatCEP(cadastro.companyCep) || cadastro.companyCep.trim();
  const baseAddress = cadastro.companyAddress.trim();
  if (!baseAddress) return formattedCep ? `CEP: ${formattedCep}` : '';
  return formattedCep ? `${baseAddress} - CEP: ${formattedCep}` : baseAddress;
}

export function formatEpiEstadoField(estado: EpiEstado): string {
  if (estado === 'bom') return '☒ Bom   ☐ Regular';
  if (estado === 'regular') return '☐ Bom   ☒ Regular';
  return BLANK_EPI_ESTADO;
}

export function formatEpiOutrosDescField(rawDesc?: string): string {
  const clean = (rawDesc ?? '').trim().replace(/^outros\s*:?\s*/i, '').trim();
  return clean ? `Outros: ${clean}` : BLANK_EPI_OUTROS_DESC;
}

export function buildEquipmentContractFields(
  cadastro: Pick<
    ContractorRegistrationDetail,
    'fullName' | 'cpf' | 'cnpj' | 'companyAddress' | 'companyCep'
  >,
  ametaCompany: AmetaCompanyInfo,
  formData: EquipmentContractFormInput,
  date = new Date()
): Record<string, string> {
  const rawCnpj = formData.contratadaCnpj.trim() || cadastro.cnpj;
  const cnpjDigits = onlyDigits(rawCnpj);
  const contratadaCnpj =
    cnpjDigits.length === 14 ? formatCNPJ(cnpjDigits) : rawCnpj.trim();

  const rawCpf = formData.representanteCpf.trim() || cadastro.cpf;
  const cpfDigits = onlyDigits(rawCpf);
  const representanteCpf = cpfDigits.length === 11 ? formatCPF(cpfDigits) : rawCpf.trim();

  const contratadaEndereco =
    formData.contratadaEndereco.trim() || buildDefaultContractorAddress(cadastro);

  const outrosTexto = formData.acessOutrosTexto.trim();

  return {
    CONTRATANTE_RAZAO_SOCIAL: ametaCompany.razaoSocial,
    CONTRATANTE_CNPJ: ametaCompany.cnpj,
    CONTRATANTE_ENDERECO: ametaCompany.endereco,
    CONTRATADA_RAZAO_SOCIAL: formData.contratadaRazaoSocial.trim(),
    CONTRATADA_CNPJ: contratadaCnpj,
    REPRESENTANTE_NOME: formData.representanteNome.trim() || cadastro.fullName.trim(),
    REPRESENTANTE_CPF: representanteCpf,
    CONTRATADA_ENDERECO: contratadaEndereco,
    EQUIP_TIPO: formData.equipTipo.trim(),
    EQUIP_MARCA_MODELO: formData.equipMarcaModelo.trim(),
    EQUIP_SERIE: formData.equipSerie.trim(),
    ACESS_CARREGADOR: formData.acessCarregador ? '☒' : '☐',
    ACESS_MOCHILA: formData.acessMochila ? '☒' : '☐',
    ACESS_MOUSE: formData.acessMouse ? '☒' : '☐',
    ACESS_OUTROS: formData.acessOutros ? '☒' : '☐',
    ACESS_OUTROS_TEXTO: outrosTexto || BLANK_EQUIPMENT_OTHERS_TEXT,
    LOCAL_DATA: formData.localData.trim() || formatLocalDatePtBR(date),
  };
}

export function buildEpiTermFields(
  cadastro: Pick<ContractorRegistrationDetail, 'fullName' | 'cpf' | 'cnpj' | 'role'>,
  ametaCompany: AmetaCompanyInfo,
  formData: EpiTermFormInput,
  date = new Date()
): Record<string, string> {
  const rawCnpj = formData.prestadoraCnpj.trim() || cadastro.cnpj;
  const cnpjDigits = onlyDigits(rawCnpj);
  const prestadoraCnpj =
    cnpjDigits.length === 14 ? formatCNPJ(cnpjDigits) : rawCnpj.trim();

  const rawCpf = formData.colabCpf.trim() || cadastro.cpf;
  const cpfDigits = onlyDigits(rawCpf);
  const colabCpf = cpfDigits.length === 11 ? formatCPF(cpfDigits) : rawCpf.trim();

  const colabNome = formData.colabNome.trim() || cadastro.fullName.trim();
  const colabFuncao = formData.colabFuncao.trim() || cadastro.role.trim();
  const assinComodante = formData.assinComodanteNome.trim();

  const fields: Record<string, string> = {
    COMODANTE_RAZAO_SOCIAL: ametaCompany.razaoSocial,
    COMODANTE_CNPJ: ametaCompany.cnpj,
    PRESTADORA_RAZAO_SOCIAL: formData.prestadoraRazaoSocial.trim(),
    PRESTADORA_CNPJ: prestadoraCnpj,
    COLAB_NOME: colabNome,
    COLAB_CPF: colabCpf,
    COLAB_FUNCAO: colabFuncao,
    LOCAL_DATA: formData.localData.trim() || formatLocalDatePtBR(date),
    ASSIN_COLAB_NOME: colabNome,
    ASSIN_COMODANTE_NOME: assinComodante || BLANK_EPI_COMODANTE_SIGNER,
  };

  for (let i = 0; i < 8; i++) {
    const row = formData.itens[i] ?? { ca: '', qtd: '', estado: 'blank' as EpiEstado };
    const idx = i + 1;
    fields[`EPI${idx}_CA`] = row.ca.trim() || BLANK_EPI_CA;
    fields[`EPI${idx}_QTD`] = row.qtd.trim() || BLANK_EPI_QTD;
    fields[`EPI${idx}_ESTADO`] = formatEpiEstadoField(row.estado);
    if (idx === 8) {
      fields.EPI8_DESC = formatEpiOutrosDescField(row.desc);
    }
  }

  return fields;
}
