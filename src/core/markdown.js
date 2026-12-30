// Parser minimo de markdown para mensagens do agente: blocos de codigo,
// inline code e negrito. Sem HTML: a UI monta os nos com textContent.
function stripIndent(line, max) {
  let i = 0;
  while (i < max && i < line.length && (line[i] === ' ' || line[i] === '\t')) i++;
  return line.slice(i);
}

export function parseMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let text = [];

  const flushText = () => {
    if (!text.length) return;
    const value = text.join('\n').replace(/^\n+|\n+$/g, '');
    if (value) blocks.push({ type: 'text', text: value });
    text = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^([ \t]*)```(.*)$/.exec(line);
    if (!fence) {
      text.push(line);
      continue;
    }
    flushText();
    const indent = fence[1].length;
    const lang = fence[2].trim().split(/\s+/)[0] || '';
    const codeLines = [];
    i++;
    while (i < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[i])) {
      codeLines.push(stripIndent(lines[i], indent));
      i++;
    }
    blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
  }
  flushText();
  return blocks;
}

const INLINE_RE = /`([^`\n]+)`|\*\*([^*]+)\*\*|__([^_]+)__/g;

export function parseInline(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  INLINE_RE.lastIndex = 0;
  let match;
  while ((match = INLINE_RE.exec(s))) {
    if (match.index > last) out.push({ type: 'text', text: s.slice(last, match.index) });
    if (match[1] != null) out.push({ type: 'code', text: match[1] });
    else if (match[2] != null) out.push({ type: 'strong', text: match[2] });
    else out.push({ type: 'strong', text: match[3] });
    last = INLINE_RE.lastIndex;
  }
  if (last < s.length) out.push({ type: 'text', text: s.slice(last) });
  return out;
}
