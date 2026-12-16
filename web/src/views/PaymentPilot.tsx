import { useState } from 'react';
import { PAYMENT_PILOT_EXECUTORS, PAYMENT_SAMPLES, type PaymentPilotAttempt, type PaymentPilotExecutor, type PaymentPlanRevision } from '../../../shared/types.ts';

const labels: Record<PaymentPilotExecutor, string> = { copilot: 'GitHub Copilot', codex: 'Codex' };

export function PaymentPilotEvidence({ attempts }: { attempts: PaymentPilotAttempt[] }) {
  return (
    <ul>
      {attempts.map(({ id, executor, evidence }) => (
        <li key={id}>
          <strong>{labels[executor]}</strong> · {evidence ? evidence.result === 'passed' ? 'Entrega aprovada' : 'Entrega reprovada' : 'Aguardando commit'}
          {evidence && (
            <details>
              <summary>Ver evidência da tentativa</summary>
              <p>{evidence.detail}</p>
              <p className="small">Commit <code>{evidence.commit}</code></p>
              <p className="small">Tentativa <code>{id}</code></p>
              {evidence.cases && <ul>{evidence.cases.map((item) => (
                <li key={item.sample}>
                  {PAYMENT_SAMPLES[item.sample as keyof typeof PAYMENT_SAMPLES]} · {item.matched ? 'Resultado esperado confirmado' : 'Resultado divergente'}
                  {' · lote '}{item.verdict === 'conforme' ? 'conforme' : 'bloqueado'}
                </li>
              ))}</ul>}
              {evidence.notes && <p>Observação informada pelo executor<br />{evidence.notes}</p>}
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

function SubmitPilot({ attempt, busy, submit }: {
  attempt: PaymentPilotAttempt;
  busy: boolean;
  submit: (attemptId: string, commit: string, notes: string) => Promise<void>;
}) {
  const [commit, setCommit] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <div className="form">
      <p>Abra esta pasta no {labels[attempt.executor]}, siga o arquivo <code>TASK.md</code> e traga o commit da entrega.</p>
      <code>{attempt.worktree}</code>
      <label>SHA completo do commit do {labels[attempt.executor]}
        <input className="mono" value={commit} disabled={busy} onChange={(e) => setCommit(e.target.value)} maxLength={40} />
      </label>
      <label>Observação do executor (opcional)
        <input value={notes} disabled={busy} onChange={(e) => setNotes(e.target.value)} maxLength={1_000} />
      </label>
      <button className="btn" disabled={busy || !/^[a-f0-9]{40}$/.test(commit.trim())}
        onClick={() => void submit(attempt.id, commit.trim(), notes)}>Conferir entrega do {labels[attempt.executor]}</button>
    </div>
  );
}

export function PaymentPilot({ revision, busy, action }: {
  revision: PaymentPlanRevision;
  busy: boolean;
  action: (endpoint: 'pilot/prepare' | 'pilot/submit', fields: object) => Promise<void>;
}) {
  const pilot = revision.pilot;
  return (
    <details open={pilot ? true : undefined}>
      <summary>Piloto Databricks com Copilot e Codex</summary>
      <p>Os dois executores recebem a mesma tarefa SQL. A Fábrica confere o diff e os resultados em lotes sintéticos antes de liberar a conferência de referência.</p>
      {pilot && (
        <>
          <p className="small">Commit-base <code>{pilot.baseCommit}</code></p>
          <p className="small">Contrato <code>{pilot.contractDigest}</code></p>
          <p role="status">{pilot.releasedBy ? 'Conferência de referência liberada.' : 'Conferência de referência bloqueada até o aceite.'}</p>
          <PaymentPilotEvidence attempts={pilot.attempts} />
        </>
      )}
      {revision.authorizedAt === undefined ? <p>Autorize esta versão para preparar uma área de trabalho.</p> : (
        PAYMENT_PILOT_EXECUTORS.map((executor) => {
          const attempt = pilot?.attempts.find((entry) => entry.executor === executor);
          if (attempt?.evidence) return null;
          if (attempt) return <SubmitPilot key={attempt.id} attempt={attempt} busy={busy}
            submit={(attemptId, commit, notes) => action('pilot/submit', { attemptId, commit, notes })} />;
          return <button key={executor} className="btn" disabled={busy}
            onClick={() => void action('pilot/prepare', { executor })}>Preparar para {labels[executor]}</button>;
        })
      )}
    </details>
  );
}
