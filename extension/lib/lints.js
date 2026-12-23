// Works on the mistakes ("lints") found by the offline checker: which ones to show, and keeping
// them in the right place while the user keeps typing.
// A lint is { start, end, word, kind, message, fixes: ["replacement", …] }.
(function (root) {
  /** Harper rules that nag about taste or chat style rather than real mistakes. */
  const RULES_OFF = ["OkToOkay", "CompoundNouns", "AsSoonAsPossible", "UseEllipsisCharacter", "LongSentences"];
  const KINDS_OFF = new Set(["Enhancement", "Formatting", "Readability", "Style"]);

  /** Everyday work words the dictionary doesn't know. Compared in lower case. */
  const KNOWN_WORDS = new Set(
    ("fiverr upwork freelancer whatsapp wechat gmail linkedin youtube instagram tiktok facebook messenger wordpress " +
      "elementor woocommerce shopify wix webflow figma canva hostinger godaddy namecheap cloudflare cpanel plugin " +
      "plugins javascript typescript github chatgpt gemini claude asap thx pls btw fyi bkash nagad payoneer taka dhaka " +
      "ok bangladesh bangladeshi bangla inshallah insha'allah alhamdulillah assalamu alaikum salam bhai apu vai").split(" "),
  );

  function isSentenceStart(text, at) {
    return /(^|[.!?\n])["“'(\s]*$/.test(text.slice(0, at));
  }

  /** Drops noise, names, words the user chose to ignore, and overlapping lints. */
  function pickLints(text, lints, ignored = new Set()) {
    const out = [];
    let last = 0;
    for (const l of [...lints].sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (l.end <= l.start || l.start < last || KINDS_OFF.has(l.kind)) continue;
      const word = text.slice(l.start, l.end);
      const key = word.toLowerCase();
      if (ignored.has(key)) continue;
      if (l.kind === "Spelling" || l.kind === "Typo") {
        if (KNOWN_WORDS.has(key)) continue;
        // A capitalised word in the middle of a sentence is usually a name: a client, a company, a place.
        if (/^\p{Lu}/u.test(word) && !isSentenceStart(text, l.start)) continue;
      }
      out.push({ ...l, word });
      last = l.end;
    }
    return out;
  }

  /** Moves lints along with an edit and drops the ones the edit touched. */
  function shiftLints(lints, before, after) {
    if (before === after) return lints;
    const max = Math.min(before.length, after.length);
    let head = 0;
    while (head < max && before[head] === after[head]) head++;
    let tail = 0;
    while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
    const editEnd = before.length - tail;
    const delta = after.length - before.length;
    const out = [];
    for (const l of lints) {
      if (l.end < head || (l.end === head && !/[\p{L}\p{N}'’]/u.test(after[head] || " "))) out.push(l);
      else if (l.start >= editEnd && l.start + delta >= head) out.push({ ...l, start: l.start + delta, end: l.end + delta });
    }
    return out.filter((l) => after.slice(l.start, l.end) === l.word);
  }

  const api = { RULES_OFF, pickLints, shiftLints };
  root.FGLints = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
