import { useEffect, useState } from 'react';
import { PAYMENT_SAMPLES, PAYMENT_SQL_SAMPLES, type PaymentEvidence, type PaymentPlanRequest, type PaymentPlanRevision, type PaymentReconciliationRow, type PaymentSqlComparison, type PaymentSqlTarget } from '../../../shared/types.ts';
import { paymentEvidenceForRevision } from '../../../shared/payment-evidence.ts';
import { api } from '../api.ts';

const BASE = '/api/teams/requests';
const INITIAL_GOAL = 'Conferir se o lote corresponde aos pagamentos esperados.';

const verdictLabels: Record<PaymentEvidence['verdict'], string> = {
  conforme: 'Lote conforme',
  bloqueado: 'Lote bloqueado',
  indisponivel: 'Entrada indisponível',
};

const reasonLabels: Record<PaymentReconciliationRow['reason'], string> = {
  ok: 'Conforme',
  ausente: 'Pagamento ausente',
  duplicado: 'Pagamento duplicado',
  inesperado: 'Pagamento inesperado',
  valor_divergente: 'Valor divergente',
};

const schemaLabels: Record<PaymentEvidence['schema']['status'], string> = {
  compativel: 'Esquema compatível',
  incompativel: 'Esquema incompatível',
  indisponivel: 'Entrada indisponível',
};

const sqlLabels: Record<PaymentSqlComparison['status'], string> = {
  enviando: 'Envio aguardando confirmação',
  pendente: 'Consulta em andamento',
  coincide: 'Resultado SQL coincide com a conferência local',
  diverge: 'Resultado SQL diverge da conferência local',
  indisponivel: 'Comparação SQL indisponível',
};

function SqlResult({ comparison }: { comparison: PaymentSqlComparison }) {
  return (
    <div>
      <p role="status"><strong>{sqlLabels[comparison.status]}</strong></p>
      {comparison.detail && <p>{comparison.detail}</p>}
      <p className="muted small">
        Warehouse {comparison.target.warehouseId}
        {comparison.statementId && <> · Consulta <code>{comparison.statementId}</code></>}
      </p>
    </div>
  );
}

function revisionStatus(revision: PaymentPlanRevision, evidence?: PaymentEvidence): string {
  if (evidence) return verdictLabels[evidence.verdict];
  if (revision.evidence) return 'Evidência incompatível com a versão';
  if (revision.reservation) return 'Execução reservada';
  return revision.authorizedAt !== undefined ? 'Autorizado para conferência' : 'Aguardando autorização';
}

function PaymentReport({ evidence }: { evidence: PaymentEvidence }) {
  const { schema, reconciliation } = evidence;
  const cents = (value: number | null) => value === null ? '—' : value.toLocaleString('pt-BR');
  const schemaLabel = schemaLabels[schema.status];
  return (
    <div>
      <p><strong>{schemaLabel}</strong></p>
      {schema.issues.length > 0 && <ul>{schema.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
      {reconciliation ? (
        <>
          <p>Total em centavos · Esperado {cents(reconciliation.expectedTotalCents)} · Recebido {cents(reconciliation.observedTotalCents)}</p>
          <div className="payment-table-scroll">
            <table className="table payment-evidence-table" aria-label="Reconciliação por pagamento">
              <thead>
                <tr><th scope="col">Pagamento</th><th scope="col">Linhas</th><th scope="col">Esperado (centavos)</th><th scope="col">Recebido (centavos)</th><th scope="col">Resultado</th></tr>
              </thead>
              <tbody>
                {reconciliation.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.key}</th><td>{row.lines.join(', ') || '—'}</td><td>{cents(row.expectedCents)}</td>
                    <td>{cents(row.observedCents)}</td><td>{reasonLabels[row.reason]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : <p>Reconciliação bloqueada na etapa de esquema.</p>}
      <p className="muted small">
        Versão {evidence.revision} · Tentativa {evidence.attemptId} · Entrada <span title={evidence.inputDigest}>{evidence.inputDigest.slice(0, 12)}</span>
        {' · '}{evidence.verifier} · <time dateTime={new Date(evidence.checkedAt).toISOString()}>{new Date(evidence.checkedAt).toLocaleString('pt-BR')}</time>
      </p>
    </div>
  );
}

function PaymentOutcome({ evidence }: { evidence: PaymentEvidence }) {
  const { reconciliation } = evidence;
  const matched = reconciliation?.rows.filter((row) => row.reason === 'ok').length ?? 0;
  const divergent = reconciliation ? reconciliation.rows.length - matched : 0;
  return (
    <section aria-label="Resultado da conferência local">
      <h4>O que foi verificado</h4>
      <ul>
        <li>{schemaLabels[evidence.schema.status]}.</li>
        {reconciliation ? (
          <li>
            {matched} de {reconciliation.rows.length} chaves conferem por ocorrência e valor.
            {divergent > 0 && ` ${divergent} com divergência.`}
          </li>
        ) : <li>Reconciliação bloqueada na etapa de esquema.</li>}
      </ul>
      {evidence.verdict !== 'conforme' && <p>Revise o resultado abaixo e salve uma nova versão para conferir outro lote.</p>}
      <details>
        <summary>Ver evidência da versão {evidence.revision}</summary>
        <PaymentReport evidence={evidence} />
      </details>
    </section>
  );
}

export function PaymentPlans() {
  const [requests, setRequests] = useState<PaymentPlanRequest[]>([]);
  const [selected, setSelected] = useState('');
  const [goal, setGoal] = useState(INITIAL_GOAL);
  const [sample, setSample] = useState<PaymentPlanRevision['sample']>('duplicata');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sql, setSql] = useState<{ target: PaymentSqlTarget; queryDigest: string } | null>(null);
  const request = requests.find((item) => item.id === selected);
  const revision = request?.revisions.at(-1);
  const dirty = !revision || revision.plan.goal !== goal.trim() || revision.sample !== sample;
  const evidence = revision && paymentEvidenceForRevision(revision);
  const comparison = evidence && revision?.sqlComparison?.attemptId === evidence.attemptId ? revision.sqlComparison : undefined;
  const canCompare = Boolean(sql && revision && evidence?.reconciliation && PAYMENT_SQL_SAMPLES.some((item) => item === revision.sample));

  useEffect(() => {
    let mounted = true;
    api<PaymentPlanRequest[]>(BASE).then((value) => {
      if (mounted) setRequests((current) => [...current, ...value.filter((item) => !current.some((saved) => saved.id === item.id))]);
    }).catch((err: Error) => { if (mounted) setError(err.message); });
    api<typeof sql>(BASE + '/databricks').then((value) => { if (mounted) setSql(value); }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  function select(item?: PaymentPlanRequest) {
    const latest = item?.revisions.at(-1);
    setSelected(item?.id ?? '');
    setGoal(latest?.plan.goal ?? INITIAL_GOAL);
    setSample(latest?.sample ?? 'duplicata');
  }

  async function submit(action: 'save' | 'authorize' | 'start' | 'databricks') {
    setBusy(true);
    setError('');
    try {
      const url = request ? `${BASE}/${request.id}/${action === 'save' ? 'revisions' : action}` : BASE;
      const version = revision?.version;
      let body: object = { version };
      if (action === 'save') body = { version, goal, sample };
      if (action === 'databricks') body = { version, ...sql?.target, queryDigest: sql?.queryDigest };
      const saved = await api<PaymentPlanRequest>(url, { body });
      setRequests((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);
      select(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setBusy(true);
    setError('');
    try {
      const updated = await api<PaymentPlanRequest[]>(BASE);
      setRequests(updated);
      select(updated.find((item) => item.id === selected));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="team new-team" aria-label="Conferência de pagamentos">
      <h2>Conferência de pagamentos</h2>
      <div className="form">
        {requests.length > 0 && (
          <label>
            Pedido
            <select disabled={busy} value={selected} onChange={(e) => select(requests.find((item) => item.id === e.target.value))}>
              <option value="">Novo pedido</option>
              {requests.map((item) => <option key={item.id} value={item.id}>{item.revisions.at(-1)?.plan.goal} · {item.id.slice(0, 8)}</option>)}
            </select>
          </label>
        )}
        <label>Objetivo
          <textarea rows={3} maxLength={2_000} disabled={busy} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
        <label>Lote sintético
          <select disabled={busy} value={sample} onChange={(e) => setSample(e.target.value as PaymentPlanRevision['sample'])}>
            {Object.entries(PAYMENT_SAMPLES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="row wrap">
          <button className="btn" disabled={busy || !goal.trim() || (!dirty && revision?.authorizedAt === undefined)} onClick={() => submit('save')}>
            {revision ? 'Salvar nova versão' : 'Preparar plano'}
          </button>
          {error && <button className="btn ghost" disabled={busy} onClick={reload}>Atualizar pedidos</button>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {revision && (
        <>
          <h3>Versão {revision.version} · {PAYMENT_SAMPLES[revision.sample]}</h3>
          <p role="status">{dirty ? 'Salve a edição antes de autorizar ou conferir.' : revisionStatus(revision, evidence)}</p>
          <ol>
            {revision.plan.tasks.map((task) => (
              <li key={task.id}>{task.title}. {task.description}{task.dependsOn.length > 0 && ` Depende de ${task.dependsOn.join(', ')}.`}</li>
            ))}
          </ol>
          <p>{revision.plan.acceptance.join(' ')}</p>
          <p className="muted small">
            Contrato {revision.scope.contract} · Leitura local de dados fictícios · {revision.scope.maxAttempts} tentativa · US$ {revision.scope.maxBudgetUSD}
          </p>
          {!dirty && !revision.evidence && (
            <div className="row wrap">
              {revision.authorizedAt === undefined ? (
                <button className="btn primary" disabled={busy} onClick={() => submit('authorize')}>Autorizar versão {revision.version}</button>
              ) : (
                <button className="btn primary" disabled={busy} onClick={() => submit('start')}>
                  {busy ? 'Aguarde…' : revision.reservation ? 'Conferir execução reservada' : 'Conferir lote'}
                </button>
              )}
            </div>
          )}
          {!dirty && revision.evidence && !evidence && <p>Salve uma nova versão e autorize a conferência.</p>}
          {!dirty && evidence && <PaymentOutcome evidence={evidence} />}
          {!dirty && (canCompare || comparison) && (
            <div>
              <h4>Comparação com Databricks SQL</h4>
              {!comparison && sql && (
                <p className="muted small">A consulta usa dados fictícios e consome a cota do warehouse {sql.target.warehouseId} em {sql.target.host}.</p>
              )}
              {comparison && <SqlResult comparison={comparison} />}
              {(!comparison || comparison.status === 'enviando' || (comparison.status === 'pendente' && canCompare)) && (
                <button className="btn" disabled={busy} onClick={() => submit('databricks')}>
                  {comparison ? 'Consultar comparação' : 'Comparar no Databricks SQL'}
                </button>
              )}
            </div>
          )}
          {!dirty && revision.reservation && !revision.evidence && <p className="muted small">Reserva {revision.reservation.id} · Conferência pendente</p>}
          {request && request.revisions.length > 1 && (
            <details>
              <summary>Versões anteriores</summary>
              <ul>{request.revisions.slice(0, -1).map((old) => (
                <li key={old.version}>
                  {old.evidence ? (
                    <details>
                      <summary>Versão {old.version} · {verdictLabels[old.evidence.verdict]} · Evidência histórica</summary>
                      <PaymentReport evidence={old.evidence} />
                      {old.sqlComparison && <SqlResult comparison={old.sqlComparison} />}
                    </details>
                  ) : <>Versão {old.version} · {PAYMENT_SAMPLES[old.sample]} · {old.reservation ? 'Reserva histórica' : 'Versão substituída'}</>}
                </li>
              ))}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
