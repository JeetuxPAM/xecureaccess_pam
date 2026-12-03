import { FileKey2, Globe, KeyRound } from 'lucide-react';
import type { VaultEntry } from '../../shared/types';

/** Neutral tile with an icon describing what kind of secret the item holds. */
export default function ItemIcon({ entry, size = 'md' }: { entry: VaultEntry; size?: 'md' | 'lg' }) {
  const px = size === 'lg' ? 22 : 16;
  const Icon = entry.websites.length > 0 ? Globe : entry.secretKey && !entry.password ? FileKey2 : KeyRound;
  return (
    <span className={`item-icon ${size}`} aria-hidden>
      <Icon size={px} strokeWidth={1.75} />
    </span>
  );
}
