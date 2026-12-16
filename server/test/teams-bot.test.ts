import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { openTeamsPrompt, sealTeamsPrompt, teamsHandoffKey } from '../teams-handoff.ts';
import { dashboardUrl, handleTeamsMessage } from '../../integrations/teams/message.mjs';

const key = randomBytes(32);
const tenantId = '6b147e47-4101-4eaa-8c28-da2dbad953d5';
const dashboard = 'https://fabrica-agentica-123.cloud.databricksapps.com/';
const text = 'Compare a quantidade de movimentos financeiros por tipo de movimento, de 2026-10-01 a 2026-10-31.';
const activity = { channelId: 'msteams', conversation: { tenantId, conversationType: 'personal' }, text };

test('recebe texto em chat privado e devolve um cartão com o pedido protegido', async () => {
  const messages: unknown[] = [];
  await handleTeamsMessage({ activity, send: async (reply: unknown) => messages.push(reply) }, { tenantId, dashboard, key });
  assert.equal(messages.length, 1);
  const message = messages[0] as { attachments: { contentType: string; content: { actions: { type: string; url: string }[] } }[] };
  const attachment = message.attachments[0];
  assert.equal(attachment.contentType, 'application/vnd.microsoft.card.adaptive');
  const action = attachment.content.actions[0];
  assert.equal(action.type, 'Action.OpenUrl');
  const url = new URL(action.url);
  assert.equal(url.origin + '/', dashboard);
  assert.equal(url.search, '');
  assert.ok(!JSON.stringify(messages).includes('movimentos financeiros'));
  const handoff = new URLSearchParams(url.hash.slice('#teams?'.length)).get('solicitacao');
  assert.equal(openTeamsPrompt(handoff, key), text);
});

test('ignora outro tenant e orienta chats de grupo, textos vazios e links longos', async () => {
  const messages: unknown[] = [];
  const config = { tenantId, dashboard, key };
  const send = async (reply: unknown) => { messages.push(reply); };
  await handleTeamsMessage({ activity: { ...activity, conversation: { ...activity.conversation, tenantId: 'outro' } }, send }, config);
  await handleTeamsMessage({ activity: { ...activity, channelId: 'other' }, send }, config);
  assert.deepEqual(messages, []);
  for (const next of [
    { ...activity, conversation: { ...activity.conversation, conversationType: 'channel' } },
    { ...activity, text: '   ' },
    { ...activity, text: 'á'.repeat(1500) },
  ]) await handleTeamsMessage({ activity: next, send }, config);
  assert.equal(messages.length, 3);
  assert.ok(messages.every((reply) => typeof reply === 'string'));
  assert.equal(dashboardUrl(dashboard), dashboard);
  assert.throws(() => dashboardUrl('https://databricksapps.com.example.org/'));
});

test('rejeita adulteração, chave errada e links expirados', () => {
  assert.deepEqual(teamsHandoffKey(key.toString('base64url')), key);
  assert.equal(teamsHandoffKey('curta'), undefined);
  const token = sealTeamsPrompt(text, key, 1000);
  assert.equal(openTeamsPrompt(token, key, 1001), text);
  const changed = token.slice(0, 10) + (token[10] === 'A' ? 'B' : 'A') + token.slice(11);
  assert.equal(openTeamsPrompt(changed, key, 1001), undefined);
  assert.equal(openTeamsPrompt(token, randomBytes(32), 1001), undefined);
  assert.equal(openTeamsPrompt(token, key, 1000 + 30 * 60_000), undefined);
});
