import { useEffect, useState } from 'react';
import type { VolumeChange, VolumeReview } from '../../../shared/types.ts';
import { api } from '../api.ts';

interface SyncResponse {
  sync: { pending: number; changes: VolumeChange[]; errors: string[] } | null;
  review?: VolumeReview;
}

export function VolumeSync({ agentKey }: { agentKey: string }) {
  const endpoint = `/api/agents/${encodeURIComponent(agentKey)}/sync`;
  const [sync, setSync] = useState<SyncResponse['sync']>(null);
  const [review, setReview] = useState<VolumeReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await api<SyncResponse>(endpoint);
        if (alive) setSync(response.sync);
      } catch {
        // O painel tenta novamente no próximo ciclo.
      }
    };
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => { alive = false; clearInterval(timer); };
  }, [endpoint]);

  async function act(path: string, action: 'retry' | 'review' | 'apply') {
    if (action === 'apply' && !confirm(`Aplicar ao Volume o estado local de "${path}"? Isso pode substituir ou excluir o arquivo remoto revisado.`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<SyncResponse>(endpoint, { body: { path, action, reviewId: review?.id } });
      setSync(result.sync);
      setReview(result.review ?? null);
    } catch (err) {
      setReview(null);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!sync?.pending && !sync?.errors.length && !error) return null;
  return (
    <section className="drawer-detail volume-sync" aria-label="Sincronização do Volume">
      <strong>{sync?.pending ? `${sync.pending} ${sync.pending === 1 ? 'alteração pendente' : 'alterações pendentes'} no Volume` : 'Sincronização do Volume'}</strong>
      {!!sync?.errors.length && <p className="error small">{sync.errors.at(-1)}</p>}
      {!!error && <p role="alert" className="error small">{error}</p>}
      {sync?.changes.map(({ path, kind, message }) => (
        <div key={path} className="volume-change">
          <code>{path}</code>
          <div className="small">{kind === 'conflict' ? 'Conflito. ' : ''}{message}</div>
          <div className="row">
            <button type="button" className="btn small" disabled={busy} onClick={() => void act(path, 'retry')}>Tentar novamente</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => void act(path, 'review')}>Conferir versão remota</button>
          </div>
          {review?.path === path && (
            <div className="volume-review small">
              <p>{review.copy ? <>A cópia remota está em <code>{review.copy}</code> dentro do espelho. Use o terminal para comparar ou conciliar.</> : 'O arquivo está ausente no Volume.'}</p>
              <button type="button" className="btn small primary" disabled={busy} onClick={() => void act(path, 'apply')}>Aplicar estado local</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
