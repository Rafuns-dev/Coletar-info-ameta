import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addMonthsToDateString,
  calculateDocumentValidityStatus,
  calculateValidityFromIssueDate,
  DIAS_ALERTA_VENCIMENTO,
  DOCUMENT_VALIDITY_MONTHS,
  isValidValidityDateInput,
} from '../src/shared/documentValidity.ts';

test('DOCUMENT_VALIDITY_MONTHS define os prazos corretos para os 10 documentos', () => {
  assert.equal(DOCUMENT_VALIDITY_MONTHS['pgr'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['pcmso'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['aso'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['os'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['ficha_epi'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['integracao'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['nr10'], 24);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['nr35'], 24);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['nr7'], 12);
  assert.equal(DOCUMENT_VALIDITY_MONTHS['ctps'], null);
  assert.equal(DIAS_ALERTA_VENCIMENTO, 30);
});

test('calculateDocumentValidityStatus calcula status corretamente (hoje, ontem, 30 dias, 31 dias)', () => {
  const refDate = '2026-06-15';

  // Indeterminado (CTPS)
  assert.equal(calculateDocumentValidityStatus('ctps', null, refDate).status, 'indeterminado');
  assert.equal(calculateDocumentValidityStatus('ctps', '2026-01-01', refDate).status, 'indeterminado');

  // Pendente
  assert.equal(calculateDocumentValidityStatus('aso', null, refDate).status, 'pendente');

  // Vencido (ontem)
  const vencido = calculateDocumentValidityStatus('aso', '2026-06-14', refDate);
  assert.equal(vencido.status, 'vencido');
  assert.equal(vencido.diasAtraso, 1);

  // Vence hoje
  const hoje = calculateDocumentValidityStatus('aso', '2026-06-15', refDate);
  assert.equal(hoje.status, 'vence_em_breve');
  assert.equal(hoje.diasRestantes, 0);

  // Vence em 30 dias (limite do alerta)
  const emBreve = calculateDocumentValidityStatus('aso', '2026-07-15', refDate);
  assert.equal(emBreve.status, 'vence_em_breve');
  assert.equal(emBreve.diasRestantes, 30);

  // Em dia (31 dias)
  const emDia = calculateDocumentValidityStatus('aso', '2026-07-16', refDate);
  assert.equal(emDia.status, 'em_dia');
  assert.equal(emDia.diasRestantes, 31);
});

test('calculateDocumentValidityStatus lida com virada de ano e ano bissexto', () => {
  // Ano bissexto 2024: fevereiro tem 29 dias
  const refLeap = '2024-02-25';
  const leapTest = calculateDocumentValidityStatus('aso', '2024-03-01', refLeap);
  assert.equal(leapTest.status, 'vence_em_breve');
  assert.equal(leapTest.diasRestantes, 5); // 26, 27, 28, 29, 1 (5 dias)

  // Virada de ano
  const refNewYear = '2026-12-25';
  const newYearTest = calculateDocumentValidityStatus('aso', '2027-01-05', refNewYear);
  assert.equal(newYearTest.status, 'vence_em_breve');
  assert.equal(newYearTest.diasRestantes, 11);
});

test('isValidValidityDateInput valida formatos YYYY-MM-DD e limites de ano', () => {
  assert.equal(isValidValidityDateInput('2026-05-10'), true);
  assert.equal(isValidValidityDateInput('1999-12-31'), false); // antes de 2000
  assert.equal(isValidValidityDateInput('2050-01-01'), false); // muito no futuro
  assert.equal(isValidValidityDateInput('2026-02-30'), false); // data inválida no calendário
  assert.equal(isValidValidityDateInput('invalid'), false);
});

test('calculateValidityFromIssueDate calcula 1 ano ou 2 anos a partir da data informada', () => {
  assert.equal(calculateValidityFromIssueDate('pgr', '2026-03-10'), '2027-03-10');
  assert.equal(calculateValidityFromIssueDate('aso', '2025-12-05'), '2026-12-05');
  assert.equal(calculateValidityFromIssueDate('nr10', '2026-03-10'), '2028-03-10');
  assert.equal(calculateValidityFromIssueDate('nr35', '2026-01-15'), '2028-01-15');
  assert.equal(calculateValidityFromIssueDate('ctps', '2026-03-10'), null);

  // Ano bissexto: 29/02/2024 + 12 meses = 28/02/2025 (sem estourar para março)
  assert.equal(addMonthsToDateString('2024-02-29', 12), '2025-02-28');
  assert.equal(addMonthsToDateString('2024-02-29', 24), '2026-02-28');
});
