import type { Item } from './types';

export function fmtFull(ts?: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fmtCard(ts?: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (same(d, today)) return `Today ${time}`;
  if (same(d, yesterday)) return `Yesterday ${time}`;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function snapPath(item: Item): string {
  return item.snap.map((n) => n.name).join(' / ') || '—';
}

export function previewText(note: Item): string {
  const raw = (note.content || '')
    .replace(/[#>*`~_-]/g, '')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1');
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');
}
