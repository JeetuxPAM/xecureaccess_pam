import { TAG_COLORS, defaultTagColor, type TagColor } from '../../shared/types';

export { TAG_COLORS, defaultTagColor, type TagColor };

export const TAG_COLOR_LABELS: Record<TagColor, string> = {
  slate: 'Gray',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  pink: 'Pink',
  purple: 'Purple',
};

export const colorOf = (map: Record<string, TagColor>, tag: string): TagColor =>
  (Object.prototype.hasOwnProperty.call(map, tag) && map[tag]) || defaultTagColor(tag);
