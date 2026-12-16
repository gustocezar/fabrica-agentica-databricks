export function reportLinkParams(hash = location.hash): URLSearchParams {
  return new URLSearchParams(hash.startsWith('#teams?') ? hash.slice('#teams?'.length) : '');
}
