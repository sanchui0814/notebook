// Dependency-free Markdown renderer.
// Supports: headings, bold, italic, strikethrough, inline code, links,
// fenced/indented code blocks, ordered/unordered lists, blockquotes, hr.
// All raw text is HTML-escaped before any markup is applied.
// Link and image URLs are restricted to a small scheme allowlist.

const LINK_SCHEMES = new Set(['http', 'https', 'mailto']);
const IMAGE_SCHEMES = new Set(['http', 'https']);

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Return an attribute-safe URL, or null if the scheme is not allowed. */
export function sanitizeUrl(
  escapedUrl: string,
  schemes: Set<string>,
  allowHash = false,
): string | null {
  const decoded = unescapeHtml(escapedUrl).trim();
  if (!decoded) return null;

  // Drop controls/whitespace so values like "java\\nscript:" cannot sneak through.
  const normalized = decoded.replace(/[\u0000-\u001F\u007F\s]+/g, '');
  if (!normalized) return null;

  if (allowHash && normalized.startsWith('#')) {
    return escapeHtml(normalized);
  }

  // Protocol-relative and bare relative URLs are rejected in this local app.
  if (normalized.startsWith('//') || normalized.startsWith('/') || normalized.startsWith('./') || normalized.startsWith('../')) {
    return null;
  }

  const schemeMatch = normalized.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) return null;

  const scheme = schemeMatch[1].toLowerCase();
  if (!schemes.has(scheme)) return null;

  return escapeHtml(normalized);
}

function inline(text: string): string {
  let s = escapeHtml(text);

  s = s.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);

  // Allow one level of parentheses in destination URLs.
  const dest = String.raw`((?:[^()\s]|\([^()\s]*\))+)`;

  s = s.replace(new RegExp(String.raw`!\[([^\]]*)\]\(${dest}\)`, 'g'), (_m, alt: string, url: string) => {
    const safe = sanitizeUrl(url, IMAGE_SCHEMES);
    return safe ? `<img src="${safe}" alt="${alt}">` : alt;
  });
  s = s.replace(new RegExp(String.raw`\[([^\]]+)\]\(${dest}\)`, 'g'), (_m, label: string, url: string) => {
    const safe = sanitizeUrl(url, LINK_SCHEMES, true);
    return safe
      ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`
      : label;
  });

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
