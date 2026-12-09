import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import PizZip from 'pizzip';
import { AMETA_COMPANY } from '../src/shared/ametaCompany.ts';
import {
  BLANK_EPI_CA,
  BLANK_EPI_COMODANTE_SIGNER,
  BLANK_EPI_ESTADO,
  BLANK_EPI_OUTROS_DESC,
  BLANK_EPI_QTD,
  BLANK_EQUIPMENT_OTHERS_TEXT,
  buildEpiTermFields,
  buildEquipmentContractFields,
  createDefaultEpiRows,
} from '../src/shared/contracts/buildFields.ts';
import { CONTRACT_REGISTRY } from '../src/shared/contracts/registry.ts';
import {
  contratoGeradoRecordSchema,
  epiTermFormSchema,
  equipmentContractFormSchema,
} from '../src/shared/contracts/schema.ts';
import { renderContractDocxUint8Array } from '../src/utils/contractDocx.ts';

function extractWordTemplateTags(docxPath: string): Set<string> {
  const bytes = fs.readFileSync(docxPath);
  const zip = new PizZip(bytes);
  const tags = new Set<string>();
  const xmlFiles = Object.keys(zip.files).filter(
    (name) => /^word\/(document|header\d+|footer\d+)\.xml$/.test(name)
  );

  for (const fileName of xmlFiles) {
    const rawXml = zip.file(fileName)?.asText() ?? '';
    const plainText = rawXml.replace(/<[^>]+>/g, '');
    for (const match of plainText.matchAll(/\{\{([A-Z0-9_]+)\}\}/g)) {
      tags.add(match[1]);
    }
  }
  return tags;
}

const SAMPLE_CADASTRO = {
  fullName: 'Rafael Pereira Araújo',
  cpf: '390.533.447-05',
  cnpj: '11.222.333/0001-81',
  role: 'Técnico de Instalação',
  companyAddress: 'Av. Paulista, 1000, Conjunto 42 - São Paulo/SP',
  companyCep: '01310-100',
};

test('AMETA_COMPANY mantém fonte única para Contratante/Comodante', () => {
  assert.equal(AMETA_COMPANY.razaoSocial, 'Ameta Prestação de Serviço Ltda');
  assert.equal(AMETA_COMPANY.cnpj, '13.010.191/0001-14');
  assert.equal(
    AMETA_COMPANY.endereco,
    'Rua Padre Benedito de Camargo, nº 356, conjunto 44 – Penha de Franca'
  );
});

test('buildEquipmentContractFields preenche dados completos e padrões em branco', () => {
  const fullFields = buildEquipmentContractFields(
    SAMPLE_CADASTRO,
    AMETA_COMPANY,
    {
      contratadaRazaoSocial: 'R. Araujo Telecomunicações LTDA',
      contratadaCnpj: '11222333000181',
      representanteNome: 'Rafael Pereira Araújo',
      representanteCpf: '39053344705',
      contratadaEndereco: 'Av. Paulista, 1000 - CEP: 01310-100',
      equipTipo: 'Notebook',
      equipMarcaModelo: 'Dell Latitude 5440',
      equipSerie: 'SN-998877',
      acessCarregador: true,
      acessMochila: false,
      acessMouse: true,
      acessOutros: false,
      acessOutrosTexto: '',
      localData: 'São Paulo, 8 de dezembro de 2026',
    },
    new Date('2026-12-08T12:00:00Z')
  );

  assert.equal(fullFields.CONTRATANTE_RAZAO_SOCIAL, AMETA_COMPANY.razaoSocial);
  assert.equal(fullFields.CONTRATANTE_CNPJ, AMETA_COMPANY.cnpj);
  assert.equal(fullFields.CONTRATANTE_ENDERECO, AMETA_COMPANY.endereco);
  assert.equal(fullFields.CONTRATADA_CNPJ, '11.222.333/0001-81');
  assert.equal(fullFields.REPRESENTANTE_CPF, '390.533.447-05');
  assert.equal(fullFields.ACESS_CARREGADOR, '☒');
  assert.equal(fullFields.ACESS_MOCHILA, '☐');
  assert.equal(fullFields.ACESS_MOUSE, '☒');
  assert.equal(fullFields.ACESS_OUTROS, '☐');
  assert.equal(fullFields.ACESS_OUTROS_TEXTO, BLANK_EQUIPMENT_OTHERS_TEXT);
  assert.equal(fullFields.LOCAL_DATA, 'São Paulo, 8 de dezembro de 2026');

  const withCustomOther = buildEquipmentContractFields(SAMPLE_CADASTRO, AMETA_COMPANY, {
    contratadaRazaoSocial: 'Empresa Teste',
    contratadaCnpj: '11.222.333/0001-81',
    representanteNome: 'Rafael',
    representanteCpf: '390.533.447-05',
    contratadaEndereco: 'Rua A, 10',
    equipTipo: 'Celular',
    equipMarcaModelo: 'Samsung A55',
    equipSerie: 'IMEI123',
    acessCarregador: false,
    acessMochila: false,
    acessMouse: false,
    acessOutros: true,
    acessOutrosTexto: 'Capa + Película',
    localData: '',
  });
  assert.equal(withCustomOther.ACESS_OUTROS, '☒');
  assert.equal(withCustomOther.ACESS_OUTROS_TEXTO, 'Capa + Película');
  assert.ok(withCustomOther.LOCAL_DATA.startsWith('São Paulo, '));
});

test('buildEpiTermFields gera 8 linhas preservando lacunas para preenchimento manual e marcações', () => {
  const rows = createDefaultEpiRows();
  rows[0] = { ca: '31469', qtd: '1', estado: 'bom' };
  rows[5] = { ca: '44556', qtd: '1', estado: 'regular' };
  rows[7] = { ca: '9988', qtd: '2', estado: 'bom', desc: 'Balaclava' };

  const fields = buildEpiTermFields(
    SAMPLE_CADASTRO,
    AMETA_COMPANY,
    {
      prestadoraRazaoSocial: 'R. Araujo Telecomunicações LTDA',
      prestadoraCnpj: '11.222.333/0001-81',
      colabNome: 'Rafael Pereira Araújo',
      colabCpf: '390.533.447-05',
      colabFuncao: 'Técnico de Instalação',
      assinComodanteNome: '',
      localData: 'São Paulo, 8 de dezembro de 2026',
      itens: rows,
    },
    new Date('2026-12-08T12:00:00Z')
  );

  assert.equal(fields.COMODANTE_RAZAO_SOCIAL, AMETA_COMPANY.razaoSocial);
  assert.equal(fields.COMODANTE_CNPJ, AMETA_COMPANY.cnpj);
  assert.equal(fields.ASSIN_COLAB_NOME, 'Rafael Pereira Araújo');
  assert.equal(fields.ASSIN_COMODANTE_NOME, BLANK_EPI_COMODANTE_SIGNER);

  // Linha 1 preenchida com Bom
  assert.equal(fields.EPI1_CA, '31469');
  assert.equal(fields.EPI1_QTD, '1');
  assert.equal(fields.EPI1_ESTADO, '☒ Bom   ☐ Regular');

  // Linha 2 em branco preserva exatamente as lacunas originais
  assert.equal(fields.EPI2_CA, BLANK_EPI_CA);
  assert.equal(fields.EPI2_QTD, BLANK_EPI_QTD);
  assert.equal(fields.EPI2_ESTADO, BLANK_EPI_ESTADO);

  // Linha 6 preenchida com Regular
  assert.equal(fields.EPI6_ESTADO, '☐ Bom   ☒ Regular');

  // Linha 8 preenchida
  assert.equal(fields.EPI8_DESC, 'Outros: Balaclava');

  // Linha 8 em branco usa texto padrão do modelo
  const emptyRows = createDefaultEpiRows();
  const emptyFields = buildEpiTermFields(SAMPLE_CADASTRO, AMETA_COMPANY, {
    prestadoraRazaoSocial: 'Empresa X',
    prestadoraCnpj: '11.222.333/0001-81',
    colabNome: 'João',
    colabCpf: '390.533.447-05',
    colabFuncao: 'Vistoriador',
    assinComodanteNome: 'Maria Gestora',
    localData: 'São Paulo, 8 de dezembro de 2026',
    itens: emptyRows,
  });
  assert.equal(emptyFields.EPI8_DESC, BLANK_EPI_OUTROS_DESC);
  assert.equal(emptyFields.ASSIN_COMODANTE_NOME, 'Maria Gestora');
});

test('schemas Zod exigem campos obrigatórios nos contratos de Equipamento e EPI', () => {
  const invalidEquip = equipmentContractFormSchema.safeParse({
    contratadaRazaoSocial: 'Empresa X',
    contratadaCnpj: '11.222.333/0001-81',
    representanteNome: 'João',
    representanteCpf: '390.533.447-05',
    contratadaEndereco: 'Rua Teste, 1',
    equipTipo: '',
    equipMarcaModelo: 'Dell',
    equipSerie: '123',
    acessCarregador: true,
    acessMochila: false,
    acessMouse: false,
    acessOutros: false,
    acessOutrosTexto: '',
    localData: 'São Paulo, 8 de dezembro de 2026',
  });
  assert.equal(invalidEquip.success, false);

  const invalidEpi = epiTermFormSchema.safeParse({
    prestadoraRazaoSocial: 'Empresa X',
    prestadoraCnpj: '11.222.333/0001-81',
    colabNome: 'João',
    colabCpf: '390.533.447-05',
    colabFuncao: '',
    assinComodanteNome: '',
    localData: 'São Paulo, 8 de dezembro de 2026',
    itens: createDefaultEpiRows(),
  });
  assert.equal(invalidEpi.success, false);

  const validRecord = contratoGeradoRecordSchema.safeParse({
    tipo: 'termo_epi',
    cadastroId: 'cad-1',
    camposTemplate: { COLAB_NOME: 'João' },
    formato: 'pdf',
  });
  assert.equal(validRecord.success, true);
});

test('Contrato de tags 1:1 com os modelos .docx reais e renderização sem sobras nem XML quebrado', () => {
  const equipTemplatePath = path.resolve(
    process.cwd(),
    'public',
    CONTRACT_REGISTRY.contrato_equipamento.templateUrl.replace(/^\//, '')
  );
  const epiTemplatePath = path.resolve(
    process.cwd(),
    'public',
    CONTRACT_REGISTRY.termo_epi.templateUrl.replace(/^\//, '')
  );

  const equipFields = buildEquipmentContractFields(SAMPLE_CADASTRO, AMETA_COMPANY, {
    contratadaRazaoSocial: 'Comércio & Serviços <Alfa> "LTDA"',
    contratadaCnpj: '11.222.333/0001-81',
    representanteNome: "João D'Ávila & Filho",
    representanteCpf: '390.533.447-05',
    contratadaEndereco: 'Rua dos Pinheiros, nº 100 & Conj. 2 - São Paulo/SP',
    equipTipo: 'Notebook',
    equipMarcaModelo: 'Lenovo ThinkPad <T14>',
    equipSerie: 'SN&123/45',
    acessCarregador: true,
    acessMochila: true,
    acessMouse: false,
    acessOutros: true,
    acessOutrosTexto: 'Adaptador USB-C & Cabo',
    localData: 'São Paulo, 8 de dezembro de 2026',
  });

  const equipTemplateTags = extractWordTemplateTags(equipTemplatePath);
  const equipFieldKeys = new Set(Object.keys(equipFields));
  assert.deepEqual(
    Array.from(equipTemplateTags).sort(),
    Array.from(equipFieldKeys).sort(),
    'As tags {{...}} do modelo de Equipamento devem bater 1:1 com buildEquipmentContractFields'
  );

  const renderedEquipBytes = renderContractDocxUint8Array(
    fs.readFileSync(equipTemplatePath),
    equipFields
  );
  const renderedEquipZip = new PizZip(renderedEquipBytes);
  const renderedEquipDocXml = renderedEquipZip.file('word/document.xml')?.asText() ?? '';
  assert.equal(renderedEquipDocXml.includes('{{'), false);
  assert.equal(renderedEquipDocXml.includes('undefined'), false);
  assert.equal(renderedEquipDocXml.includes('null'), false);
  assert.ok(renderedEquipDocXml.includes('Comércio &amp; Serviços &lt;Alfa&gt;'));

  const epiFields = buildEpiTermFields(SAMPLE_CADASTRO, AMETA_COMPANY, {
    prestadoraRazaoSocial: 'A&B Telecom <Serviços>',
    prestadoraCnpj: '11.222.333/0001-81',
    colabNome: 'Maria José da Conceição',
    colabCpf: '390.533.447-05',
    colabFuncao: 'Técnico de Manutenção',
    assinComodanteNome: 'Carlos Gestor',
    localData: 'São Paulo, 8 de dezembro de 2026',
    itens: createDefaultEpiRows(),
  });

  const epiTemplateTags = extractWordTemplateTags(epiTemplatePath);
  const epiFieldKeys = new Set(Object.keys(epiFields));
  assert.deepEqual(
    Array.from(epiTemplateTags).sort(),
    Array.from(epiFieldKeys).sort(),
    'As tags {{...}} do modelo de EPI devem bater 1:1 com buildEpiTermFields'
  );

  const renderedEpiBytes = renderContractDocxUint8Array(fs.readFileSync(epiTemplatePath), epiFields);
  const renderedEpiZip = new PizZip(renderedEpiBytes);
  const renderedEpiDocXml = renderedEpiZip.file('word/document.xml')?.asText() ?? '';
  assert.equal(renderedEpiDocXml.includes('{{'), false);
  assert.equal(renderedEpiDocXml.includes('undefined'), false);
  assert.equal(renderedEpiDocXml.includes('null'), false);
  assert.ok(renderedEpiDocXml.includes('A&amp;B Telecom &lt;Serviços&gt;'));
});
