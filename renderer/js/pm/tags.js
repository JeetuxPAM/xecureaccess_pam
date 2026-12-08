// Tag colors. Keep TAG_COLORS and defaultTagColor in step with shared/types.ts (used by the vault).

/** Pastel colors a tag can be shown in. */
export const TAG_COLORS = ['slate', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple'];

export const TAG_COLOR_LABELS = {
  slate: 'Gray',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  pink: 'Pink',
  purple: 'Purple',
};

/** Stable starting color for a tag that has none yet, so tags don't all look the same. */
export function defaultTagColor(tag) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/** Color of `tag` in a tag -> color map, falling back to its default color. */
export const colorOf = (map, tag) => (Object.prototype.hasOwnProperty.call(map, tag) && map[tag]) || defaultTagColor(tag);
