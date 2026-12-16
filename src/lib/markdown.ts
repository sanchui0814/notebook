// Port of the demo's dependency-free Markdown renderer.
// Supports: headings, bold, italic, strikethrough, inline code, links,
// fenced/indented code blocks, ordered/unordered lists, blockquotes, hr.
// All raw text is HTML-escaped before any markup is applied.

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(text: string): string {
  let s = escapeHtml(text);

  s = s.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);

  s = s.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, alt: string, url: string) => `<img src="${url}" alt="${alt}">`,
  );
  s = s.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_m, label: string, url: string) =>
      `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`,
  );

  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  return s;
}

function listBlock(
  lines: string[],
  start: number,
  ordered: boolean,
): { html: string; next: number } {
  const marker = ordered ? /^\d+[.)]\s+/ : /^[-*+]\s+/;
  const items: string[] = [];
  let i = start;

  while (i < lines.length && marker.test(lines[i])) {
    let item = lines[i].replace(marker, '');
    i++;
    while (i < lines.length && /^\s{2,}\S/.test(lines[i])) {
      item += '\n' + lines[i].trim();
      i++;
    }
    items.push(item);
  }

  const tag = ordered ? 'ol' : 'ul';
  const inner = items.map((it) => `<li>${inline(it)}</li>`).join('');
  return { html: `<${tag}>${inner}</${tag}>`, next: i };
}

export function renderMarkdown(src: string): string {
  if (!src) return '';

  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      out.push(`<h${level}>${inline(h[2].trim())}</h${level}>`);
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`);
      continue;
    }

    if (/^[-*+]\s+/.test(line)) {
      const r = listBlock(lines, i, false);
      out.push(r.html);
      i = r.next;
      continue;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      const r = listBlock(lines, i, true);
      out.push(r.html);
      i = r.next;
      continue;
    }

    const buf = [line];
    i++;
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+[.)]\s+/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }

  return out.join('\n');
}
