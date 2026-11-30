// Tidies a model's reply so only the corrected text remains, with the original's outer spacing.
(function (root) {
  const CODE_FENCE = /^```[A-Za-z]*\n([\s\S]*?)\n?```$/;
  const QUOTE_PAIRS = [
    ['"', '"'],
    ["“", "”"],
  ];

  function leadingWhitespace(s) {
    return s.match(/^\s*/)[0];
  }
  function trailingWhitespace(s) {
    return s.match(/\s*$/)[0];
  }

  function cleanOutput(original, output) {
    let s = String(output).replace(/\r\n/g, "\n").trim();

    const fence = s.match(CODE_FENCE);
    if (fence) s = fence[1].trim();

    if (s.startsWith("<text>")) s = s.slice("<text>".length).trim();
    if (s.endsWith("</text>")) s = s.slice(0, -"</text>".length).trim();

    const trimmedOriginal = original.trim();
    for (const [open, close] of QUOTE_PAIRS) {
      const wrapped = s.length >= 2 && s.startsWith(open) && s.endsWith(close);
      const originalWrapped = trimmedOriginal.startsWith(open) && trimmedOriginal.endsWith(close);
      if (wrapped && !originalWrapped) s = s.slice(open.length, s.length - close.length).trim();
    }

    if (!s) return "";
    if (!original.trim()) return s;
    return leadingWhitespace(original) + s + trailingWhitespace(original);
  }

  const api = { cleanOutput };
  root.FGCleaner = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
