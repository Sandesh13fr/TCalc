import ts from "typescript";

// Let the parser distinguish division from regex literals and template text
// from interpolation expressions. Visit trivia only between protected spans.
export function transformSource(code: string, mask: boolean, extension = ".ts"): string {
  const source = ts.createSourceFile("file" + extension, code, ts.ScriptTarget.Latest);
  const literals = new Map<number, number>();
  function visit(node: ts.Node): void {
    if (ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node) ||
        ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      literals.set(ts.isJsxText(node) ? node.pos : node.getStart(source), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  const saved: string[] = [];
  const marker = "\0";
  let output = "";
  let i = 0;
  while (i < code.length) {
    const literalEnd = literals.get(i);
    let end: number;
    if (literalEnd !== undefined && literalEnd > i) {
      end = literalEnd;
    } else if (!mask && code[i] === marker) {
      saved.push(marker);
      output += marker;
      i++;
      continue;
    } else if (code.startsWith("//", i)) {
      end = i + 2;
      while (end < code.length && code[end] !== "\r" && code[end] !== "\n") end++;
    } else if (code.startsWith("/*", i)) {
      const close = code.indexOf("*/", i + 2);
      end = close < 0 ? code.length : close + 2;
    } else {
      output += code[i++];
      continue;
    }
    const span = code.slice(i, end);
    if (mask) output += span.replace(/[^\r\n]/g, " ");
    else if (literalEnd !== undefined) {
      saved.push(span);
      output += marker;
    } else if (span.startsWith("/*")) output += span.includes("\n") ? "\n" : " ";
    i = end;
  }
  if (mask) return output;
  // Normalize blank lines only outside literals, including multiline templates.
  const compact = output.split("\n").map(line => line.trimEnd())
    .filter((line, n, lines) => line.length || (n && lines[n - 1].length)).join("\n");
  let next = 0;
  return compact.replaceAll(marker, () => saved[next++]);
}
