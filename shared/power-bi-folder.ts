export const powerBIFolderLimit = 24;
export const powerBIProjectLimit = 16 * 1024 * 1024;

export function safePowerBIPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 768 || /[\\:\x00-\x1f]/.test(path)) return false;
  return path.split('/').every((part) => part && !part.startsWith('.') && part.trim() === part && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}

export function powerBIProjectMetadata(path: string) {
  return /\.pbip$/i.test(path) || /\/(?:definition\.pbir|report\.json|model\.bim)$/i.test(path) ||
    /\/definition\/.+\.(?:json|tmdl)$/i.test(path);
}

export function planPowerBIFolder<T>(entries: { path: string; file: T }[]) {
  const safe = entries.filter(({ path }) => safePowerBIPath(path));
  const groups = safe.filter(({ path }) => /\.(pbix|pbit|pbip|tmdl|zip)$/i.test(path) &&
    !/\.(?:report|semanticmodel|dataset)\//i.test(path));
  let ignored = entries.length - groups.length;
  const candidates = groups.map(({ path, file }) => {
    const type = path.split('.').at(-1)!.toLowerCase();
    const group = path.slice(0, -(type.length + 1)).replace(/[ _.-]+v(?:ers[aã]o)?[ _.-]*\d+(?:\.\d+)*$/i, '');
    return { path, file, type, group, key: group.normalize('NFC').toLowerCase() };
  }).sort((a,b) => a.path.localeCompare(b.path));
  ignored += Math.max(0, candidates.length - powerBIFolderLimit);
  return { candidates: candidates.slice(0, powerBIFolderLimit), ignored };
}

export function resolvePowerBIProjectPath(base: string, relative: unknown) {
  if (typeof relative !== 'string' || !relative || relative.startsWith('/') || /[\\:\x00-\x1f]/.test(relative)) return undefined;
  const parts = base.split('/').filter(Boolean);
  for (const part of relative.split('/')) {
    if (part === '..') {
      if (parts.length <= 1) return undefined;
      parts.pop();
    } else if (part && part !== '.') {
      parts.push(part);
    }
  }
  const resolved = parts.join('/');
  return safePowerBIPath(resolved) ? resolved : undefined;
}
