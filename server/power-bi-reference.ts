import { normalizePowerBIDecimal, type PowerBIInventory } from '../shared/power-bi-migration.ts';

const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function executePowerBIDax(
  source: NonNullable<PowerBIInventory['origem_remota']>, query: string, token: string, transport = fetch,
): Promise<unknown[]> {
  if (!source || !id.test(source.workspace) || !id.test(source.dataset) || !token.trim()) {
    throw new Error('Configure o workspace, o modelo e a credencial do Power BI.');
  }
  const response = await transport('https://api.powerbi.com/v1.0/myorg/groups/' + source.workspace +
    '/datasets/' + source.dataset + '/executeQueries', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries: [{ query }], serializerSettings: { includeNulls: true } }),
  });
  if (!response.ok) throw new Error('Power BI Execute Queries retornou HTTP ' + response.status);
  const body = await response.json();
  const results = body?.results;
  const entry = results?.[0];
  const table = entry?.tables?.[0];
  if (body?.error || !Array.isArray(results) || results.length !== 1 || entry?.error ||
      !Array.isArray(entry?.tables) || entry.tables.length !== 1 || table?.error || !Array.isArray(table?.rows)) {
    throw new Error('Power BI Execute Queries retornou um resultado incompleto.');
  }
  return table.rows;
}

export async function queryPowerBIReference(
  source: PowerBIInventory['origem_remota'],
  measure: string,
  token: string | undefined,
  transport = fetch,
): Promise<{ valor?: string; origem: string }> {
  if (!source || !id.test(source.workspace) || !id.test(source.dataset) || !token) {
    return { origem: 'Consulta Power BI indisponível. Configure o token da API ou informe uma captura.' };
  }
  if (!/^[\p{L}\p{N} _().,%/\-]{1,120}$/u.test(measure)) {
    return { origem: 'Nome da medida exige captura manual para este piloto.' };
  }
  const ref = '[' + measure + ']';
  const query = 'EVALUATE ROW("valor", IF(ISBLANK(' + ref + '), BLANK(), CONVERT(' + ref + ', STRING)))';
  try {
    const rows = await executePowerBIDax(source, query, token, transport);
    const raw = (rows[0] as { '[valor]'?: unknown } | undefined)?.['[valor]'];
    if (rows.length === 1 && typeof raw === 'string') {
      const value = normalizePowerBIDecimal(raw.trim().replace(',', '.'));
      if (value !== null) return { valor: value, origem: 'Power BI Execute Queries · medida no contexto da credencial' };
    }
    return { origem: 'Power BI não retornou um valor decimal escalar comparável.' };
  } catch (error) {
    if (error instanceof Error && /^Power BI Execute Queries retornou HTTP [0-9]{3}$/.test(error.message)) {
      return { origem: error.message };
    }
    return { origem: 'A consulta de referência ao Power BI não foi concluída.' };
  }
}
