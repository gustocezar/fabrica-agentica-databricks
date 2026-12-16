import { sealTeamsPrompt } from '../../server/teams-handoff.ts';

export function dashboardUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.databricksapps.com') ||
      url.username || url.password || url.port || url.search || url.hash || url.pathname !== '/') {
    throw new Error('FABRICA_TEAMS_DASHBOARD_URL deve apontar para a raiz HTTPS do Databricks App.');
  }
  return url.href;
}

export async function handleTeamsMessage({ activity, send }, { tenantId, dashboard, key }) {
  const conversation = activity.conversation;
  const activityTenant = conversation?.tenantId || activity.channelData?.tenant?.id;
  if (activity.channelId !== 'msteams' || (typeof activityTenant !== 'string' || activityTenant.toLowerCase() !== tenantId)) return;
  if (conversation?.conversationType !== 'personal') {
    await send('Abra um chat privado com a Fábrica para pedir o relatório.');
    return;
  }

  const text = typeof activity.text === 'string' ? activity.text.trim() : '';
  if (!text) {
    await send('Descreva em texto o que quer analisar, com a medida, o agrupamento e, se necessário, o período.');
    return;
  }

  const url = new URL(dashboard);
  if (text.length <= 1600) url.hash = 'teams?' + new URLSearchParams({ solicitacao: sealTeamsPrompt(text, key) });
  if (!url.hash || url.href.length > 2000) {
    await send('Encurte o pedido e tente novamente. Inclua a métrica, o agrupamento e as datas necessárias.');
    return;
  }
  await send({
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.2',
        body: [
          { type: 'TextBlock', text: 'Pedido de dashboard recebido', weight: 'Bolder', wrap: true },
          { type: 'TextBlock', text: 'Entre no Databricks e autorize a consulta para gerar seu dashboard. O link expira em 30 minutos.', wrap: true },
        ],
        actions: [{ type: 'Action.OpenUrl', title: 'Abrir dashboard autenticado', url: url.href }],
      },
    }],
  });
}
