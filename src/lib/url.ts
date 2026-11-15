// Mirrors public.is_https_url() in 0007_fixes.sql.
const HTTPS = /^https:\/\/[^\s/?#]+\S*$/i;

export const isHttps = (u: string) => HTTPS.test(u);

/** The trimmed link if it's https, else null (for imported data, which is dropped rather than rejected). */
export const httpsOrNull = (u: string | null | undefined) => {
  const v = u?.trim();
  return v && isHttps(v) ? v : null;
};

/** A user-entered link: trimmed, empty becomes null, anything but https throws a readable error. */
export function requireHttps(u: string | null | undefined, label: string): string | null {
  const v = u?.trim();
  if (!v) return null;
  if (!isHttps(v)) throw new Error(`${label} must be an https:// link`);
  return v;
}
