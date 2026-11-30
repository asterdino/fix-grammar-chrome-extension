// Applies LanguageTool-style fixes ({offset, length, replacement}) to a text.
(function (root) {
  /** Applies non-overlapping fixes; when two overlap, the earlier one wins. */
  function applyFixes(text, fixes) {
    const valid = fixes
      .filter((f) => f.offset >= 0 && f.length >= 0 && f.offset + f.length <= text.length)
      .sort((a, b) => a.offset - b.offset);
    let out = "";
    let pos = 0;
    for (const f of valid) {
      if (f.offset < pos) continue;
      out += text.slice(pos, f.offset) + f.replacement;
      pos = f.offset + f.length;
    }
    return out + text.slice(pos);
  }

  const api = { applyFixes };
  root.FGReplacements = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
