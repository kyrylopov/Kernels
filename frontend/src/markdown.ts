function safe(s: unknown) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );
}
export function markdown(text: string) {
  // Reserved placeholders must originate here, never in the supplied text.
  let s = safe(text).replace(/@@BLOCK/g, "&#64;&#64;BLOCK");
  const blocks: string[] = [];
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre><code>${code.trim()}</code></pre>`);
    return `@@BLOCK${blocks.length - 1}@@`;
  });
  s = s
    .replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>")
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>");
  s = s
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s
    .replace(/(?:^|\n)[-*] (.+)/g, (m, x) => `\n<li>${x}</li>`)
    .replace(/(?:^|\n)(\d+)\. (.+)/g, (m, n, x) => `\n<li>${x}</li>`);
  s = s
    .split(/\n{2,}/)
    .map((part) => {
      if (/^@@BLOCK\d+@@$/.test(part)) return part;
      if (/^(<h[1-3]>|<li>|<blockquote>)/.test(part)) return part;
      const rows = part.trim().split("\n");
      if (
        rows.length >= 2 &&
        rows[0].includes("|") &&
        /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(rows[1])
      ) {
        const cells = (line: string, tag: string) =>
          line
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((cell) => "<" + tag + ">" + cell.trim() + "</" + tag + ">")
            .join("");
        return (
          "<table><thead><tr>" +
          cells(rows[0], "th") +
          "</tr></thead><tbody>" +
          rows
            .slice(2)
            .map((line) => "<tr>" + cells(line, "td") + "</tr>")
            .join("") +
          "</tbody></table>"
        );
      }
      return `<p>${part.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
  s = s.replace(/(<li>[\s\S]*?<\/li>)+/g, (m) => `<ul>${m}</ul>`);
  return s.replace(/@@BLOCK(\d+)@@/g, (_, i) => blocks[Number(i)] ?? _);
}
