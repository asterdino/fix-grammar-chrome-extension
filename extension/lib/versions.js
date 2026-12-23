// Reads the versions (<natural>…</natural> and so on) out of the AI's reply, also while it is
// still being written.
(function (root) {
  const QUOTE_PAIRS = [
    ['"', '"'],
    ["“", "”"],
  ];

  /**
   * Text of each version found so far: { natural: "…", professional: "…" }.
   * A version that hasn't started yet is left out. A half-written tag at the end is hidden.
   */
  function parseVersions(raw, ids) {
    const s = String(raw).replace(/\r\n/g, "\n");
    const found = {};
    for (const id of ids) {
      const open = s.indexOf(`<${id}>`);
      if (open < 0) continue;
      const from = open + id.length + 2;
      const ends = [s.indexOf(`</${id}>`, from)];
      for (const other of ids) if (other !== id) ends.push(s.indexOf(`<${other}>`, from));
      const end = Math.min(...ends.map((i) => (i < 0 ? Infinity : i)));
      const body = end === Infinity ? s.slice(from).replace(/<\/?[a-z]*$/, "") : s.slice(from, end);
      found[id] = body.trim();
    }
    return found;
  }

  /** Ids of the versions that are completely written, even if the rest of the reply isn't. */
  function readyVersions(raw, ids) {
    return ids.filter((id) => raw.includes(`<${id}>`) && raw.includes(`</${id}>`));
  }

  /**
   * The finished versions, tidied up. A model that forgot the tags still counts: its whole reply
   * becomes the first version. Returns null when there is nothing usable.
   */
  function finishVersions(original, raw, ids) {
    const found = parseVersions(raw, ids);
    if (!Object.keys(found).length) {
      const plain = stripFence(String(raw).replace(/\r\n/g, "\n").trim());
      if (plain && !/^<\/?[a-z_]+>/.test(plain)) found[ids[0]] = plain;
    }
    const out = {};
    for (const id of ids) {
      const text = tidy(original, found[id] || "");
      if (text) out[id] = text;
    }
    return Object.keys(out).length ? out : null;
  }

  function stripFence(s) {
    const fence = s.match(/^```[A-Za-z]*\n([\s\S]*?)\n?```$/);
    return fence ? fence[1].trim() : s;
  }

  /** Removes quotation marks the model added, and puts back the original's outer spacing. */
  function tidy(original, text) {
    let s = stripFence(text.trim());
    const source = original.trim();
    for (const [open, close] of QUOTE_PAIRS) {
      const wrapped = s.length >= 2 && s.startsWith(open) && s.endsWith(close) && !s.slice(1, -1).includes(open);
      if (wrapped && !(source.startsWith(open) && source.endsWith(close))) s = s.slice(1, -1).trim();
    }
    if (!s) return "";
    return original.match(/^\s*/)[0] + s + (source ? original.match(/\s*$/)[0] : "");
  }

  const api = { parseVersions, readyVersions, finishVersions };
  root.FGVersions = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
