import { TAG_COLORS, type TagColor, type VaultEntry } from '../../shared/types';

export { TAG_COLORS, type TagColor };

export const TAG_COLOR_LABELS: Record<TagColor, string> = {
  slate: 'Gray',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  pink: 'Pink',
  purple: 'Purple',
};

/** Stable starting color for a tag that has none yet, so tags don't all look the same. */
export function defaultTagColor(tag: string): TagColor {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/** One color per tag across the vault: the most recently updated item that sets it wins. */
export function buildTagColorMap(entries: VaultEntry[]): Record<string, TagColor> {
  const map: Record<string, TagColor> = {};
  [...entries]
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .forEach((e) => e.tags.forEach((t) => (map[t] = e.tagColors?.[t] ?? map[t] ?? defaultTagColor(t))));
  return map;
}

export const colorOf = (map: Record<string, TagColor>, tag: string): TagColor => map[tag] ?? defaultTagColor(tag);
