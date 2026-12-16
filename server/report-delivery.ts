export function reportDelivery({ onApps, catalog, teams }: { onApps: boolean; catalog: boolean; teams: boolean }) {
  if (onApps && catalog) return {
    target: 'apps',
    reason: 'A sessão do Databricks Apps recebeu OAuth e a galeria tem uma fonte habilitada. A consulta ainda confirma o acesso ao warehouse e à tabela.',
  };
  if (teams) return {
    target: 'external',
    reason: 'Para abrir pelo Microsoft Teams, use React com um backend autenticado em HTTPS. A publicação e o acesso do destinatário dependem de configuração no tenant.',
  };
  return {
    target: 'local',
    reason: onApps
      ? 'A sessão do Apps ainda não tem uma fonte disponível. O React local é uma alternativa se você configurar OAuth e acesso ao warehouse.'
      : catalog
        ? 'A Fábrica local tem uma fonte e um warehouse configurados. A consulta confirma as permissões sobre os dados.'
        : 'O React local já pode abrir exemplos. Configure uma sessão OAuth, uma fonte autorizada e um warehouse para usar dados reais.',
  };
}
