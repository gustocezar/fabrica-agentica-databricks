import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const duration = 30 * 60_000;
const version = 'v1';
const context = Buffer.from('fabrica-teams-dashboard-v1');
const base64url = /^[A-Za-z0-9_-]+$/;

export function teamsHandoffKey(value?: string): Buffer | undefined {
  if (!value || value.length !== 43 || !base64url.test(value)) return undefined;
  const key = Buffer.from(value, 'base64url');
  return key.length === 32 && key.toString('base64url') === value ? key : undefined;
}

export function sealTeamsPrompt(prompt: string, key: Buffer, now = Date.now()): string {
  if (!prompt.trim() || prompt.length > 1600) throw new Error('Pedido fora do limite do relatório.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(context);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ prompt, expiresAt: now + duration }), 'utf8'), cipher.final()]);
  return version + '.' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

export function openTeamsPrompt(token: unknown, key: Buffer, now = Date.now()): string | undefined {
  if (typeof token !== 'string' || token.length > 2000 || !token.startsWith(version + '.')) return undefined;
  const encoded = token.slice(version.length + 1);
  if (!base64url.test(encoded)) return undefined;
  const payload = Buffer.from(encoded, 'base64url');
  if (payload.length <= 28 || payload.toString('base64url') !== encoded) return undefined;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12));
    decipher.setAAD(context);
    decipher.setAuthTag(payload.subarray(12, 28));
    const result = JSON.parse(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8'));
    if (!Number.isSafeInteger(result.expiresAt) || result.expiresAt <= now || result.expiresAt > now + duration ||
        typeof result.prompt !== 'string' || !result.prompt.trim() || result.prompt.length > 1600) return undefined;
    return result.prompt;
  } catch {
    return undefined;
  }
}
