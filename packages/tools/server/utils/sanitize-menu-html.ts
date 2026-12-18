const PAIRED_ELEMENTS = 'script|style|iframe|object|noscript|noembed|template|form|frameset'
const PAIRED_RE = new RegExp(`<(${PAIRED_ELEMENTS})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, 'gi')
const TAG_RE = new RegExp(`</?(?:${PAIRED_ELEMENTS}|embed|link|meta|base|frame)\\b[^>]*>`, 'gi')
const HANDLER_RE = /\son[a-z0-9-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const SRCDOC_RE = /\ssrcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const DANGEROUS_URL_RE = /\s(?:href|src|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|[^\s>]*(?:javascript|vbscript):[^\s>]*)/gi

function stripExecutables(html: string): string {
  return html
    .replace(PAIRED_RE, '')
    .replace(TAG_RE, '')
    .replace(HANDLER_RE, '')
    .replace(SRCDOC_RE, '')
    .replace(DANGEROUS_URL_RE, '')
}

/** Removes script-execution vectors; bounded iteration defeats reassembly tricks. */
export function sanitizeMenuHtml(input: string): string {
  let html = input
  for (let pass = 0; pass < 3; pass += 1) {
    const next = stripExecutables(html)
    if (next === html) return html
    html = next
  }
  return stripExecutables(html)
}
