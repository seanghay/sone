/** Colors for JavaScript and shell commands, small enough to run on each key press. */
const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const rules: Record<string, [name: string, pattern: RegExp][]> = {
  js: [
    ["comment", /\/\/[^\n]*|\/\*[\s\S]*?\*\//],
    [
      "string",
      /`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/,
    ],
    [
      "keyword",
      /\b(?:import|export|from|default|const|let|await|async|function|return|if|else|for|of|in|new|as|type|interface|extends)\b/,
    ],
    ["number", /\b(?:\d[\d_.]*|true|false|null|undefined)\b/],
    ["node", /\b[A-Z]\w*(?=\s*\()/],
    ["function", /\b[a-z_$][\w$]*(?=\s*\()/],
    ["key", /\b[\w$]+(?=\s*:)/],
    ["punctuation", /[{}()[\].,;:=<>+\-*/!?&|]+/],
    ["", /[\w$]+/],
  ],
  shell: [
    ["comment", /#[^\n]*/],
    ["string", /"[^"\n]*"|'[^'\n]*'/],
    ["keyword", /^(?:npm|pnpm|yarn|bun|npx|node|cargo)\b/],
  ],
};
const patterns = Object.fromEntries(
  Object.entries(rules).map(([language, list]) => [
    language,
    new RegExp(
      list.map(([, pattern]) => `(${pattern.source})`).join("|"),
      "gm",
    ),
  ]),
);
const aliases: Record<string, string> = {
  javascript: "js",
  typescript: "js",
  ts: "js",
  json: "js",
  bash: "shell",
  sh: "shell",
};

export function highlight(code: string, name = "") {
  const language = aliases[name] ?? name;
  if (!(language in rules)) return escapeHtml(code);
  let html = "";
  let end = 0;
  for (const match of code.matchAll(patterns[language])) {
    const kind =
      rules[language][match.slice(1).findIndex((part) => part != null)][0];
    html += escapeHtml(code.slice(end, match.index));
    html += kind
      ? `<span class="syn-${kind}">${escapeHtml(match[0])}</span>`
      : escapeHtml(match[0]);
    end = match.index + match[0].length;
  }
  return html + escapeHtml(code.slice(end));
}
