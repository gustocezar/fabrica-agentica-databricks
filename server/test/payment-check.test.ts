import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { checkPaymentSample, paymentInputDigest } from '../payment-check.ts';

type Sample = Parameters<typeof checkPaymentSample>[0];

test('reconciliação local coincide com o exemplo SQL e informa as linhas das duplicatas', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const sql = readFileSync(new URL('../../docs/exemplos/pagamentos.sql', import.meta.url), 'utf8');
    const rows = db.prepare(sql).all();
    for (const sample of ['saudavel', 'duplicata', 'compensado', 'chave_extra', 'vazio'] as const) {
      const evidence = checkPaymentSample(sample, 2, 'tentativa');
      const equivalent = rows.filter((row) => row.lote === sample);
      assert.ok(equivalent.length > 0);
      assert.equal(evidence.verdict, equivalent[0].decisao_lote);
      assert.deepEqual(evidence.reconciliation?.rows.map((row) => ({
        key: row.key,
        count: row.lines.length,
        expected: row.expectedCents,
        observed: row.observedCents,
        reason: row.reason,
      })), equivalent.map((row) => ({
        key: row.pagamento_id,
        count: row.ocorrencias,
        expected: row.esperado_centavos,
        observed: row.recebido_centavos,
        reason: row.motivo,
      })));
    }
    const duplicate = checkPaymentSample('duplicata', 2, 'tentativa');
    assert.deepEqual(duplicate.reconciliation?.rows[0].lines, [1, 2]);
    const compensated = checkPaymentSample('compensado', 2, 'tentativa');
    assert.equal(compensated.reconciliation?.expectedTotalCents, compensated.reconciliation?.observedTotalCents);
    assert.equal(compensated.verdict, 'bloqueado');
  } finally {
    db.close();
  }
});

test('esquema incompatível bloqueia a reconciliação e entrada indisponível é distinta de lote vazio', () => {
  const state: Partial<Record<Sample, [string, string, RegExp]>> = {
    esquema_invalido: ['incompativel', 'bloqueado', /centavos/],
    tipo_incompativel: ['incompativel', 'bloqueado', /Linha 1/],
    indisponivel: ['indisponivel', 'indisponivel', /entrada.*indisponível/],
  };
  for (const [sample, [schema, verdict, issue]] of Object.entries(state)) {
    const evidence = checkPaymentSample(sample as Sample, 1, 'tentativa');
    assert.equal(evidence.schema.status, schema);
    assert.equal(evidence.verdict, verdict);
    assert.match(evidence.schema.issues[0], issue);
    assert.equal(evidence.reconciliation, undefined);
  }
  const empty = checkPaymentSample('vazio', 1, 'tentativa');
  assert.equal(empty.schema.status, 'compativel');
  assert.equal(empty.reconciliation?.observedTotalCents, 0);
  assert.equal(empty.verdict, 'bloqueado');
  assert.equal(checkPaymentSample('coluna_opcional', 1, 'tentativa').verdict, 'conforme');
  assert.notEqual(paymentInputDigest('saudavel'), paymentInputDigest('coluna_opcional'));
  assert.match(paymentInputDigest('indisponivel'), /^[a-f0-9]{64}$/);
});
