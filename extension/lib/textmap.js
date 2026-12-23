// Plain text of a rich text box, with a way back from a position in that text to the page.
(function (root) {
  const BLOCKS = new Set(
    "ADDRESS ARTICLE ASIDE BLOCKQUOTE DD DIV DL DT FIGURE FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TD TH TR UL".split(" "),
  );
  const SKIPPED = new Set("SCRIPT STYLE TEMPLATE NOSCRIPT BUTTON SVG svg".split(" "));
  /** Earlier emails quoted under a reply (Gmail, Outlook, Yahoo). They are never checked or changed. */
  const QUOTES = ".gmail_quote, .gmail_extra, .yahoo_quoted, blockquote, #divRplyFwdMsg, #appendonsend";

  /** { text, parts: [{ node, start, end }] }. Offsets in `text` match the text nodes one to one. */
  function read(el) {
    let text = "";
    const parts = [];
    const newline = () => {
      if (text && !text.endsWith("\n")) text += "\n";
    };
    const walk = (parent) => {
      for (const n of parent.childNodes) {
        if (n.nodeType === 3) {
          if (!n.data) continue;
          parts.push({ node: n, start: text.length, end: text.length + n.data.length });
          text += n.data.replace(/\u00a0/g, " ");
        } else if (n.nodeType === 1) {
          if (n.nodeName === "BR") {
            text += "\n";
            continue;
          }
          if (SKIPPED.has(n.nodeName) || n.getAttribute("contenteditable") === "false" || n.matches(QUOTES)) {
            newline();
            continue;
          }
          const block = BLOCKS.has(n.nodeName);
          if (block) newline();
          walk(n);
          if (block) newline();
        }
      }
    };
    walk(el);
    return { text, parts };
  }

  /** A page Range covering text[start, end), or null when that text isn't on the page as such. */
  function rangeFor(map, start, end) {
    const a = map.parts.find((p) => start >= p.start && start < p.end);
    const b = map.parts.find((p) => end > p.start && end <= p.end);
    if (!a || !b) return null;
    if (start - a.start > a.node.data.length || end - b.start > b.node.data.length) return null; // page changed
    const range = document.createRange();
    range.setStart(a.node, start - a.start);
    range.setEnd(b.node, end - b.start);
    return range;
  }

  /** Position in the text of a point on the page, or -1. */
  function offsetOf(map, node, offset) {
    const p = map.parts.find((x) => x.node === node);
    return p ? p.start + Math.min(offset, p.end - p.start) : -1;
  }

  /** A collapsed Range at a position in the text, or null. */
  function caretFor(map, at) {
    const p = map.parts.find((x) => at >= x.start && at <= x.end);
    if (!p || at - p.start > p.node.data.length) return null;
    const range = document.createRange();
    range.setStart(p.node, at - p.start);
    range.collapse(true);
    return range;
  }

  root.FGTextMap = { QUOTES, read, rangeFor, offsetOf, caretFor };
})(typeof self !== "undefined" ? self : globalThis);
