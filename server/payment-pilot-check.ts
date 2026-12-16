// Executado em um processo descartável, com prazo imposto pelo chamador.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, constants } from 'node:sqlite';
import { PAYMENT_SQL_SAMPLES } from '../shared/types.ts';
import { checkPaymentSample, paymentSqlFixture } from './payment-check.ts';

const sql = readFileSync(0, 'utf8');
const allowedFunctions = new Set(['count', 'sum', 'coalesce', 'ifnull', 'min', 'max', 'abs']);
const allowedTables = new Set(['esperado', 'recebido']);

function evaluate(expected: readonly (readonly [string, number])[], received: readonly (readonly [string, number])[]) {
  using db = new DatabaseSync(':memory:');
  assert.equal(typeof db.setAuthorizer, 'function', 'O piloto requer SQLite com controle de operações (Node 24 atualizado).');
  db.exec(`
    PRAGMA trusted_schema = OFF;
    CREATE TABLE esperado (pagamento_id TEXT NOT NULL, centavos INTEGER NOT NULL);
    CREATE TABLE recebido (pagamento_id TEXT NOT NULL, centavos INTEGER NOT NULL);
  `);
  for (const [table, rows] of [['esperado', expected], ['recebido', received]] as const) {
    const insert = db.prepare(`INSERT INTO ${table} VALUES (?, ?)`);
    for (const row of rows) insert.run(...row);
  }
  db.exec('PRAGMA query_only = ON');
  db.setAuthorizer((action, first, second) => {
    if (action === constants.SQLITE_SELECT ||
        (action === constants.SQLITE_READ && allowedTables.has(first ?? '')) ||
        (action === constants.SQLITE_FUNCTION && allowedFunctions.has(second?.toLowerCase() ?? ''))) {
      return constants.SQLITE_OK;
    }
    return constants.SQLITE_DENY;
  });
  const statement = db.prepare(sql);
  const rest = sql.slice(statement.sourceSQL.length).replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim();
  assert.equal(rest, '', 'Entregue uma única consulta SQL.');
  assert.deepEqual(statement.columns().map((column) => column.name).sort(), ['motivo', 'pagamento_id']);
  return [...statement.iterate()].map((row) => [row.pagamento_id, row.motivo]).sort();
}

try {
  const cases = PAYMENT_SQL_SAMPLES.map((sample) => {
    const proof = checkPaymentSample(sample, 1, 'piloto');
    const fixture = paymentSqlFixture(sample);
    const expected = proof.reconciliation!.rows.map((row) => [row.key, row.reason]).sort();
    const mapped = fixture.expected.map(([key, value], index) => [`P-${index}-${key}`, value + 13] as const);
    const keys = new Map(fixture.expected.map(([key], index) => [key, mapped[index][0]]));
    const received = fixture.received.map(([key, value]) => [keys.get(key) ?? `extra-${key}`, value + 13] as const);
    const remapped = expected.map(([key, reason]) => [keys.get(key) ?? `extra-${key}`, reason]).sort();
    const isEqual = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
    return {
      sample,
      matched: isEqual(evaluate(fixture.expected, fixture.received), expected) &&
        isEqual(evaluate(mapped, received), remapped),
      verdict: proof.verdict,
    };
  });
  process.stdout.write(JSON.stringify({ cases }));
} catch {
  process.stdout.write(JSON.stringify({ detail: 'A consulta precisa ser um SELECT local válido e retornar pagamento_id e motivo.' }));
}
