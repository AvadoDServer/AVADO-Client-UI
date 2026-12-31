/** Validators the owner added by number or public key (their keys are not on this box). Kept in this browser. */
const KEY = "avado.actions.extra";

/** A validator number or public key as typed, normalised; null when it is neither. */
export function parseValidatorId(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (/^\d{1,10}$/.test(t)) return String(Number(t));
  const hex = t.startsWith("0x") ? t : `0x${t}`;
  return /^0x[0-9a-f]{96}$/.test(hex) ? hex : null;
}

export function loadExtra(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? [...new Set(raw.flatMap((x) => (typeof x === "string" ? (parseValidatorId(x) ?? []) : [])))].slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveExtra(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* private window */
  }
}
