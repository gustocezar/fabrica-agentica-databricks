import { App } from '@microsoft/teams.apps';
import { teamsHandoffKey } from '../../server/teams-handoff.ts';
import { dashboardUrl, handleTeamsMessage } from './message.mjs';

const clientId = process.env.CLIENT_ID?.trim();
const clientSecret = process.env.CLIENT_SECRET;
const tenantId = process.env.TENANT_ID?.trim().toLowerCase();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
if (!clientId || !uuid.test(clientId) || !clientSecret || !tenantId || !uuid.test(tenantId)) {
  throw new Error('Configure CLIENT_ID, CLIENT_SECRET e TENANT_ID do registro single-tenant no Azure Bot.');
}
const key = teamsHandoffKey(process.env.FABRICA_TEAMS_HANDOFF_KEY);
if (!key) throw new Error('Configure FABRICA_TEAMS_HANDOFF_KEY com 32 bytes em base64url.');
const dashboard = dashboardUrl(process.env.FABRICA_TEAMS_DASHBOARD_URL ?? '');

const app = new App({ clientId, clientSecret, tenantId });
app.on('message', (context) => handleTeamsMessage(context, { tenantId, dashboard, key }));
await app.start(process.env.PORT ?? 3978);
