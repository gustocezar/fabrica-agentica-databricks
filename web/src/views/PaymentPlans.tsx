import { useEffect, useState } from 'react';
import { PAYMENT_SAMPLES, type PaymentPlanRequest, type PaymentPlanRevision } from '../../../shared/types.ts';
import { api } from '../api.ts';

const BASE = '/api/teams/requests';
const INITIAL_GOAL = 'Conferir se o lote corresponde aos pagamentos esperados.';

function revisionStatus(revision: PaymentPlanRevision): string {
  if (revision.reservation) return 'Execução reservada';
  return revision.authorizedAt !== undefined ? 'Autorizado para reserva' : 'Aguardando autorização';
}

export function PaymentPlans() {
  const [requests, setRequests] = useState<PaymentPlanRequest[]>([]);
  const [selected, setSelected] = useState('');
  const [goal, setGoal] = useState(INITIAL_GOAL);
  const [sample, setSample] = useState<PaymentPlanRevision['sample']>('duplicata');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = requests.find((item) => item.id === selected);
  const revision = request?.revisions.at(-1);
  const dirty = !revision || revision.plan.goal !== goal.trim() || revision.sample !== sample;

  useEffect(() => {
    let mounted = true;
    api<PaymentPlanRequest[]>(BASE).then((value) => {
      if (mounted) setRequests((current) => [...current, ...value.filter((item) => !current.some((saved) => saved.id === item.id))]);
    }).catch((err: Error) => { if (mounted) setError(err.message); });
    return () => { mounted = false; };
  }, []);

  function select(item?: PaymentPlanRequest) {
    const latest = item?.revisions.at(-1);
    setSelected(item?.id ?? '');
    setGoal(latest?.plan.goal ?? INITIAL_GOAL);
    setSample(latest?.sample ?? 'duplicata');
  }

  async function submit(action: 'save' | 'authorize' | 'start') {
    setBusy(true);
    setError('');
    try {
      const url = request ? `${BASE}/${request.id}/${action === 'save' ? 'revisions' : action}` : BASE;
      const version = revision?.version;
      const body = action === 'save' ? { version, goal, sample } : { version };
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
          <button className="btn" disabled={busy || !dirty || !goal.trim()} onClick={() => submit('save')}>
            {revision ? 'Salvar nova versão' : 'Preparar plano'}
          </button>
          {error && <button className="btn ghost" disabled={busy} onClick={reload}>Atualizar pedidos</button>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {revision && (
        <>
          <h3>Versão {revision.version} · {PAYMENT_SAMPLES[revision.sample]}</h3>
          <p role="status">{dirty ? 'Salve a edição antes de autorizar ou reservar.' : revisionStatus(revision)}</p>
          <ol>
            {revision.plan.tasks.map((task) => (
              <li key={task.id}>{task.title}. {task.description}{task.dependsOn.length > 0 && ` Depende de ${task.dependsOn.join(', ')}.`}</li>
            ))}
          </ol>
          <p className="muted small">
            Contrato {revision.scope.contract} · Leitura local de dados fictícios · {revision.scope.maxAttempts} tentativa · US$ {revision.scope.maxBudgetUSD}
          </p>
          <div className="row wrap">
            <button className="btn" disabled={busy || dirty || revision.authorizedAt !== undefined} onClick={() => submit('authorize')}>Autorizar esta versão</button>
            <button className="btn primary" disabled={busy || dirty || revision.authorizedAt === undefined || Boolean(revision.reservation)} onClick={() => submit('start')}>Reservar execução</button>
          </div>
          {revision.reservation && <p className="muted small">Reserva {revision.reservation.id} · Conferência pendente</p>}
          {request && request.revisions.length > 1 && (
            <details>
              <summary>Versões anteriores</summary>
              <ul>{request.revisions.slice(0, -1).map((old) => (
                <li key={old.version}>
                  Versão {old.version} · {PAYMENT_SAMPLES[old.sample]} · {old.reservation ? 'Reserva histórica' : 'Versão substituída'}
                </li>
              ))}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
