import type { PowerBIInventory } from './power-bi-migration.ts';

export type PowerBIOpportunity = {
  area: 'Performance' | 'Governança' | 'Ontologia' | 'Segurança';
  prioridade: 'Alta' | 'Média';
  sinal: string;
  proposta: string;
  aceite: string;
};

export function planPowerBIOpportunities(inventory: PowerBIInventory): PowerBIOpportunity[] {
  const model = inventory.modelo;
  const visualCount = Math.max(0, ...inventory.paginas.map((page) => page.visuais.length));
  const joins = model?.relacionamentos.filter((rel) =>
    rel.crossFilteringBehavior === 'bothDirections' ||
    (rel.fromCardinality === 'many' && rel.toCardinality === 'many')).length ?? 0;
  const undocumented = model?.referencias_dax.filter((measure) => !measure.descricao?.trim()).length ?? 0;
  const connected = model?.tabelas.filter((table) => table.conectores.length) ?? [];
  const candidates = connected.filter((table) => table.objetos_uc_candidatos?.length).length;
  const hasPolicy = Boolean(model?.papeis.length || model?.regras?.some(({ tipo }) => tipo === 'RLS' || tipo === 'OLS'));
  const result: PowerBIOpportunity[] = [
    { area: 'Performance', prioridade: visualCount >= 12 || joins > 0 ? 'Alta' : 'Média',
      sinal: visualCount || joins ? `Até ${visualCount} visuais por página. ${joins} relações muitos-para-muitos ou bidirecionais detectadas.`
        : 'O inventário não mede latência de consulta ou renderização.',
      proposta: 'Meça a página e cada indicador crítico. Revise relações e volume de visuais. Teste agregação ou metric view quando o perfil de consultas justificar.',
      aceite: 'Compare tempo de execução e abertura separadamente, mantendo dados, filtros, perfil e regime de cache equivalentes.' },
    { area: 'Governança', prioridade: connected.length > candidates || !model ? 'Alta' : 'Média',
      sinal: connected.length ? `${connected.length} tabelas lógicas com conector Databricks. ${candidates} com candidato físico literal.`
        : 'O conector Databricks não foi observado nos metadados lidos.',
      proposta: 'Confirme catálogo, esquema, tabela e coluna. Registre proprietário, domínio, classificação e frequência de atualização na fonte governada.',
      aceite: 'Mapeie as fontes críticas à lista autorizada e reúna evidência de metadados e linhagem no Unity Catalog.' },
    { area: 'Ontologia', prioridade: undocumented ? 'Alta' : 'Média',
      sinal: model ? `${undocumented} medidas sem descrição observada.` : 'Modelo semântico indisponível.',
      proposta: 'Associe cada indicador a um termo de negócio, medida, unidade, granularidade, dimensões, calendário e proprietário. Reuse o mesmo contrato na criação e na migração.',
      aceite: 'Valide os conceitos e as definições com o responsável. Compare agregados e recortes antes de promover medidas a metric views.' },
    { area: 'Segurança', prioridade: hasPolicy || !model ? 'Alta' : 'Média',
      sinal: hasPolicy ? 'Papéis ou regras RLS/OLS detectados.' : 'Nenhuma política de acesso foi comprovada pelo inventário.',
      proposta: 'Use identidade individual e menor privilégio. Revise regras de linha, coluna e autorização para exportar capturas offline.',
      aceite: 'Teste o perfil autorizado e o restrito. Confira que o acesso esperado se mantém por destino.' },
  ];
  return result;
}

export function suggestPowerBITargets(inventory: PowerBIInventory, logicalTable: string, allowed: string[]): string[] {
  const table = inventory.modelo?.tabelas.find(({ nome }) => nome === logicalTable);
  const matched = new Set(table?.objetos_uc_candidatos?.map((name) => name.toLowerCase()));
  return allowed.filter((name) => matched.has(name.toLowerCase()));
}
