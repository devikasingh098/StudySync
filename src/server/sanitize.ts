import sanitizeHtml from 'sanitize-html';

const ALLOWED_TAGS = [
  'h1',
  'h2',
  'h3',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'hr',
];

export function sanitizeNoteHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml || '', {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {},
    allowedSchemes: ['http', 'https', 'mailto'],
    disallowedTagsMode: 'discard',
  });
}

export function htmlToPlainText(html: string): string {
  return sanitizeHtml(html || '', {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeDownloadFilename(name: string): string {
  const leaf = (name || 'attachment').split(/[\\/]/).pop() || 'attachment';
  const base = leaf
    .replace(/[\r\n"]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/[^a-zA-Z0-9._\- ()]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return base.slice(0, 120) || 'attachment';
}

export function escapePlainTextToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}
