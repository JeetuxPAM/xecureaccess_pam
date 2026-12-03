
export type Strength = 'weak' | 'fair' | 'strong';

export function passwordStrength(pw: string): Strength | null {
  if (!pw) return null;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length < 10 || classes < 2) return 'weak';
  if (pw.length >= 14 && classes >= 3) return 'strong';
  return 'fair';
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
