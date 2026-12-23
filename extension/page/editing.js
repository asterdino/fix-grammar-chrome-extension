// Finds the text box being edited, reads what should be rewritten, and writes changes back the
// way typing would, so Ctrl+Z still undoes them and the site notices.
(function (root) {
  const TEXT_INPUT_TYPES = new Set(["", "text", "search", "email", "url"]);
  const CODE_EDITORS = ".monaco-editor, .cm-editor, .CodeMirror, .ace_editor";
  const { QUOTES, read, rangeFor, offsetOf, caretFor } = root.FGTextMap;

  const isField = (el) => el.tagName === "TEXTAREA" || el.tagName === "INPUT";
  const squash = (s) => s.replace(/[\s\u200b\ufeff]+/g, "");
  const textOf = (el) => (isField(el) ? el.value : el.textContent || "");

  function deepActiveElement() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  /** The whole text box that `el` belongs to, or null when it isn't one. */
  function editableRoot(el) {
    if (!el || el.nodeType !== 1 || el.closest(CODE_EDITORS)) return null;
    if (el.tagName === "TEXTAREA") return el.readOnly || el.disabled ? null : el;
    if (el.tagName === "INPUT") {
      const type = (el.getAttribute("type") || "").toLowerCase();
      return TEXT_INPUT_TYPES.has(type) && !el.readOnly && !el.disabled ? el : null;
    }
    if (el.isContentEditable) {
      let top = el;
      while (top.parentElement && top.parentElement.isContentEditable) top = top.parentElement;
      return top;
    }
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------------------------

  /**
   * What to rewrite: the selected text, or the whole message when nothing is selected.
   * kind: "field" (textarea/input), "rich" (contenteditable) or "readonly" (selected page text).
   */
  function captureTarget(el) {
    const sel = window.getSelection();

    if (el && isField(el)) {
      const full = el.value;
      let start = el.selectionStart ?? full.length;
      let end = el.selectionEnd ?? full.length;
      if (end <= start || !full.slice(start, end).trim()) {
        start = 0;
        end = full.length;
        try {
          el.setSelectionRange(0, full.length); // show what will be replaced
        } catch {
          /* some input types don't support selection */
        }
      }
      return { kind: "field", el, full, start, end, text: full.slice(start, end) };
    }

    if (el) {
      let range = null;
      if (sel && sel.rangeCount && !sel.isCollapsed) {
        const r = sel.getRangeAt(0);
        if (el.contains(r.commonAncestorContainer) && sel.toString().trim()) range = tightenRange(el, r.cloneRange());
      }
      const whole = !range;
      if (whole) range = wholeMessageRange(el);
      sel.removeAllRanges();
      sel.addRange(range); // show what will be replaced
      return { kind: "rich", el, range: range.cloneRange(), text: sel.toString(), whole };
    }

    const text = sel ? sel.toString() : "";
    if (text.trim()) return { kind: "readonly", text, rect: sel.getRangeAt(0).getBoundingClientRect() };
    return null;
  }

  /** The whole message, but stop before quoted replies/forwards (Gmail, Outlook) so they stay untouched. */
  function wholeMessageRange(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const quote = el.querySelector(QUOTES);
    if (quote) {
      let top = quote;
      while (top.parentElement && top.parentElement !== el) top = top.parentElement;
      if (top !== el.firstChild) range.setEndBefore(top);
    }
    return tightenRange(el, range);
  }

  /**
   * Moves the range's ends from block boundaries onto the first and last text inside it.
   * Without this, replacing text that ends right before a block (like Gmail's quoted reply)
   * makes the browser merge the new lines into that block and copy its styling.
   */
  function tightenRange(el, range) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) =>
        (n.nodeType === Node.TEXT_NODE && n.data.length > 0) || n.nodeName === "BR"
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
    });
    let first = null;
    let last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      // A node that only touches the range's edge isn't really inside it.
      if (n.nodeType === Node.TEXT_NODE) {
        if (n === range.endContainer && range.endOffset === 0) continue;
        if (n === range.startContainer && range.startOffset === n.data.length) continue;
      }
      if (!first) first = n;
      last = n;
    }
    if (!first) return range;
    const tight = range.cloneRange();
    if (range.startContainer.nodeType !== Node.TEXT_NODE) {
      if (first.nodeType === Node.TEXT_NODE) tight.setStart(first, 0);
      else tight.setStartBefore(first);
    }
    if (range.endContainer.nodeType !== Node.TEXT_NODE) {
      if (last.nodeType === Node.TEXT_NODE) tight.setEnd(last, last.data.length);
      else tight.setEndBefore(last); // keep a trailing <br> that holds an empty line open
    }
    return tight;
  }

  // -------------------------------------------------------------------------------------------
  // Writing
  // -------------------------------------------------------------------------------------------

  /** Lets the page notice a new selection, or finish updating its text box. */
  const settle = (ms = 30) => new Promise((r) => requestAnimationFrame(() => setTimeout(r, ms)));

  async function until(check, ms) {
    const end = performance.now() + ms;
    while (!check()) {
      if (performance.now() > end) return false;
      await settle();
    }
    return true;
  }

  function select(range) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** Puts `text` in place of the captured target. Resolves to false if the box didn't accept it. */
  async function replaceTarget(t, text) {
    if (!t.el.isConnected) return false;
    return t.kind === "field" ? replaceInField(t.el, t.full, t.start, t.end, text) : replaceInRich(t, text);
  }

  function replaceInField(el, full, start, end, text) {
    if (el.value !== full) return false; // changed meanwhile
    const want = full.slice(0, start) + text + full.slice(end);
    el.focus({ preventScroll: true });
    el.setSelectionRange(start, end);
    // insertText keeps the browser's undo history (Ctrl+Z) and notifies frameworks like React.
    const done = document.execCommand(text ? "insertText" : "delete", false, text);
    if (!done || el.value === full) {
      el.setRangeText(text, start, end, "end");
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
    }
    return el.value === want || el.value !== full;
  }

  async function replaceInRich(t, text) {
    const el = t.el;
    let range = t.range;
    const matches = (r) => el.contains(r.commonAncestorContainer) && squash(r.toString()) === squash(t.text);
    if (!matches(range)) {
      // The site redrew its text box. Find the same message again.
      if (!t.whole) return false;
      range = wholeMessageRange(el);
      if (!matches(range)) return false;
    }
    el.focus({ preventScroll: true });
    select(range);
    await settle();

    const before = squash(textOf(el));
    const wanted = squash(text);
    const arrived = () => {
      const now = squash(textOf(el));
      return now.includes(wanted) && (now !== before || wanted === squash(t.text));
    };

    // Modern editors (WhatsApp, Facebook, LinkedIn, Slack…) keep their own copy of the text and
    // listen for paste; a synthetic paste lets them update properly.
    const data = new DataTransfer();
    data.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true });
    const anchor = window.getSelection().anchorNode;
    ((anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement)) || el).dispatchEvent(paste);
    if (paste.defaultPrevented && (await until(arrived, 400))) return true;
    if (squash(textOf(el)) !== before) return false; // it did something else; don't add to it

    // Simpler editors (Gmail, plain contenteditable) ignore a synthetic paste; type it instead.
    document.execCommand("insertText", false, text);
    return until(arrived, 400);
  }

  /** Replaces one word or phrase and puts the caret back where the user was typing. */
  async function replaceSpan(el, start, end, word, text) {
    const move = (at) => (at < 0 ? -1 : at >= end ? at + text.length - (end - start) : Math.min(at, start));

    if (isField(el)) {
      if (el.value.slice(start, end) !== word) return false;
      const caret = move(el.selectionEnd);
      if (!replaceInField(el, el.value, start, end, text)) return false;
      el.setSelectionRange(caret, caret);
      return true;
    }

    const map = read(el);
    const range = map.text.slice(start, end) === word ? rangeFor(map, start, end) : null;
    if (!range) return false;
    const sel = window.getSelection();
    const caret = sel.focusNode && el.contains(sel.focusNode) ? move(offsetOf(map, sel.focusNode, sel.focusOffset)) : -1;
    el.focus({ preventScroll: true });
    select(range);
    await settle();
    document.execCommand(text ? "insertText" : "delete", false, text);
    const want = squash(map.text.slice(0, start) + text + map.text.slice(end));
    const ok = await until(() => squash(read(el).text) === want, 300);
    if (ok && caret >= 0) {
      const back = caretFor(read(el), caret);
      if (back) select(back);
    }
    return ok;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      document.documentElement.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }

  root.FGEditing = { isField, textOf, deepActiveElement, editableRoot, captureTarget, replaceTarget, replaceSpan, copyText };
})(typeof self !== "undefined" ? self : globalThis);
