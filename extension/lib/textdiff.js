// Word-level comparison used to highlight what changed in the corrected text.
(function (root) {
  // Every character falls into exactly one of: whitespace run, word, or a single symbol.
  const TOKEN = /\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}]/gu;
  // Larger comparisons are skipped (no highlighting) to keep the page responsive.
  const MAX_CELLS = 4000000;

  function tokenize(s) {
    return s.match(TOKEN) || [];
  }

  const isBlank = (t) => t.trim() === "";

  /**
   * Ranges in `next` ({start, end}) containing words that were added or changed compared with
   * `prev`. Neighbouring changed words on the same line are merged into one range.
   */
  function changedRanges(prev, next) {
    if (prev === next) return [];
    const a = tokenize(prev);
    const b = tokenize(next);

    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (
      suffix < a.length - prefix &&
      suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    )
      suffix++;

    const n = a.length - prefix - suffix;
    const m = b.length - prefix - suffix;
    if (m === 0) return [];
    if (n * m > MAX_CELLS) return [];

    // Longest common subsequence over the differing middle part.
    const width = m + 1;
    const dp = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * width + j] =
          a[prefix + i] === b[prefix + j]
            ? dp[(i + 1) * width + j + 1] + 1
            : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
      }
    }
    const changed = new Array(b.length).fill(false);
    let i = 0;
    let j = 0;
    while (j < m) {
      if (i < n && a[prefix + i] === b[prefix + j]) {
        i++;
        j++;
      } else if (i < n && dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        i++;
      } else {
        changed[prefix + j] = true;
        j++;
      }
    }

    const ranges = [];
    let pos = 0;
    let start = -1;
    let end = -1;
    let lastChanged = -1;
    for (let k = 0; k < b.length; k++) {
      const t = b[k];
      const tokenStart = pos;
      pos += t.length;
      if (!changed[k] || isBlank(t)) continue;
      let mergeable = start >= 0;
      for (let x = lastChanged + 1; mergeable && x < k; x++) {
        if (!isBlank(b[x]) || b[x].includes("\n")) mergeable = false;
      }
      if (mergeable) {
        end = pos;
      } else {
        if (start >= 0) ranges.push({ start, end });
        start = tokenStart;
        end = pos;
      }
      lastChanged = k;
    }
    if (start >= 0) ranges.push({ start, end });
    return ranges;
  }

  const api = { tokenize, changedRanges };
  root.FGDiff = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
