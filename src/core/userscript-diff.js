// Diff por linhas entre versoes de userscript (modulo puro, sem dependencias).
// ponytail: LCS por DP sobre o trecho central apos aparar prefixo/sufixo comuns;
// se o trecho for grande demais, cai para remover/adicionar tudo (diff valido,
// apenas nao-minimal). Cobre updates tipicos sem custo quadratico desnecessario.
export const DIFF_MAX_CHARS = 8000;

const MAX_DP_CELLS = 2_000_000;

function splitLines(text) {
  return String(text ?? '').split(/\r?\n/);
}

export function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const ops = [];

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  for (let i = 0; i < start; i += 1) ops.push({ type: ' ', text: a[i] });

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length <= MAX_DP_CELLS) {
    // DP LCS sobre o trecho central.
    const dp = Array.from({ length: midA.length + 1 }, () => new Uint32Array(midB.length + 1));
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        dp[i][j] = midA[i] === midB[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        ops.push({ type: ' ', text: midA[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: '-', text: midA[i] });
        i += 1;
      } else {
        ops.push({ type: '+', text: midB[j] });
        j += 1;
      }
    }
    while (i < midA.length) { ops.push({ type: '-', text: midA[i] }); i += 1; }
    while (j < midB.length) { ops.push({ type: '+', text: midB[j] }); j += 1; }
  } else {
    for (const line of midA) ops.push({ type: '-', text: line });
    for (const line of midB) ops.push({ type: '+', text: line });
  }

  for (let i = endA; i < a.length; i += 1) ops.push({ type: ' ', text: a[i] });
  return ops;
}

export function summarizeDiff(ops) {
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.type === '+') added += 1;
    else if (op.type === '-') removed += 1;
  }
  return { added, removed, changed: added + removed };
}

export function serializeDiff(ops, maxChars = DIFF_MAX_CHARS) {
  const lines = ops.map((op) => `${op.type}${op.text}`);
  let text = lines.join('\n');
  let truncated = false;
  if (text.length > maxChars) {
    truncated = true;
    text = text.slice(0, maxChars);
    const cut = text.lastIndexOf('\n');
    if (cut > 0) text = text.slice(0, cut);
    text += '\n... [diff truncado]';
  }
  return { text, truncated, ...summarizeDiff(ops) };
}
