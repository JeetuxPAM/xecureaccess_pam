import type { VaultEntry } from '../../shared/types';

const AVATAR_COLORS = [
  ['#e8efff', '#3256d6'],
  ['#e6f6ee', '#1f8a52'],
  ['#fff1e6', '#c25e12'],
  ['#f3ecff', '#7246c9'],
  ['#e6f5f8', '#137a8f'],
  ['#fdeaf1', '#b8336a'],
];

/** Stable soft background / foreground pair for an item's avatar. */
export function avatarColors(seed: string): { background: string; color: string } {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [background, color] = AVATAR_COLORS[h % AVATAR_COLORS.length];
  return { background, color };
}

export type Strength = 'weak' | 'fair' | 'strong';

export function passwordStrength(pw: string): Strength | null {
  if (!pw) return null;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length < 10 || classes < 2) return 'weak';
  if (pw.length >= 14 && classes >= 3) return 'strong';
  return 'fair';
}

/** Ids of entries whose (non-empty) password is shared with another entry. */
export function reusedIds(entries: VaultEntry[]): Set<string> {
  const byPw = new Map<string, string[]>();
  for (const e of entries) if (e.password) byPw.set(e.password, [...(byPw.get(e.password) ?? []), e.id]);
  return new Set([...byPw.values()].filter((ids) => ids.length > 1).flat());
}

export function dateGroup(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  if (d.getTime() >= startOfToday) return 'Today';
  if (d.getTime() >= startOfToday - day) return 'Yesterday';
  if (d.getTime() >= startOfToday - 6 * day) return 'This week';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const group = dateGroup(iso);
  if (group === 'Today' || group === 'Yesterday') return `${group} at ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} at ${time}`;
}
