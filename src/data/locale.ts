// Keep Korean at the original URLs. Only page links need a locale prefix.
export function locale(url: URL) {
  const en = url.pathname.startsWith('/en/');
  const t = <T>(ko: T, english: T) => en ? english : ko;
  const link = (path: string) => en && path.startsWith('/') && !path.startsWith('//') ? '/en' + path : path;
  return { en, t, link };
}
