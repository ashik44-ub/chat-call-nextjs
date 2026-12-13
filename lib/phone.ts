/**
 * Normalize a mobile number to one canonical form.
 * Bangladeshi numbers: 01XXXXXXXXX, 8801XXXXXXXXX and +8801XXXXXXXXX
 * all become 01XXXXXXXXX. Other international numbers keep +<digits>.
 * Returns null when the input is not a plausible mobile number.
 */
export function normalizeMobile(raw: string): string | null {
  const s = String(raw ?? "").replace(/[\s\-()]/g, "");
  if (/^01[3-9]\d{8}$/.test(s)) return s;
  if (/^\+8801[3-9]\d{8}$/.test(s)) return "0" + s.slice(4);
  if (/^8801[3-9]\d{8}$/.test(s)) return "0" + s.slice(3);
  if (/^\+\d{8,15}$/.test(s)) return s; // other countries, E.164-ish
  return null;
}
