// Red lines under mistakes while typing, and the small popup that fixes one with a click.
// The checking itself happens offline in the background worker.
//
// Rich text boxes are underlined with the browser's Custom Highlight API. Plain textareas can't
// be, so an invisible copy of the text is laid exactly over them and only its lines are visible.
(function (root) {
  const { isField, replaceSpan } = root.FGEditing;
  const { read, rangeFor, offsetOf } = root.FGTextMap;
  const { shiftLints } = root.FGLints;

  const CHECK_AFTER_MS = 350; // pause in typing before checking
  const UNFINISHED_MS = 1000; // the word being typed is left alone this long
  const COPIED_STYLES = (
    "fontFamily fontSize fontWeight fontStyle fontStretch fontVariant fontKerning fontFeatureSettings lineHeight letterSpacing " +
    "wordSpacing textTransform textIndent textAlign direction tabSize paddingTop paddingRight paddingBottom paddingLeft " +
    "whiteSpace wordBreak overflowWrap lineBreak"
  ).split(" ");

  function create(ui, { onChange, onFailed }) {
    const highlight = typeof Highlight === "function" && CSS.highlights ? new Highlight() : null;
    if (highlight) CSS.highlights.set("fix-grammar", highlight);
    const copy = ui.mirror.firstElementChild;

    let el = null;
    let text = "";
    let map = null; // rich boxes only
    let lints = [];
    let shown = []; // lints with a visible line: [{ lint, rects() }]
    let observer = null;
    let spellcheck = null; // the box's own setting, to put back afterwards
    let request = 0;
    let checkTimer = null;
    let paintTimer = null;
    let lastInput = 0;
    let open = null; // the lint shown in the popup
    let hoverTimer = null;

    // ----- Following the text box -----

    function attach(next) {
      if (next === el) return;
      detach();
      if (!next || (!isField(next) && !highlight)) return;
      el = next;
      spellcheck = el.getAttribute("spellcheck");
      el.setAttribute("spellcheck", "false"); // or Chrome draws a second red line
      if (!isField(el)) {
        observer = new MutationObserver(sync);
        observer.observe(el, { childList: true, characterData: true, subtree: true });
      }
      readText();
      if (isField(el)) copyStyles();
      check(0);
    }

    function detach() {
      if (!el) return;
      if (observer) observer.disconnect();
      if (spellcheck === null) el.removeAttribute("spellcheck");
      else el.setAttribute("spellcheck", spellcheck);
      observer = el = map = null;
      text = "";
      lints = [];
      request++;
      clearTimeout(checkTimer);
      clearTimeout(paintTimer);
      closePopup();
      paint();
    }

    function readText() {
      if (isField(el)) text = el.value;
      else {
        map = read(el);
        text = map.text;
      }
    }

    /** Call when the text may have changed. */
    function sync() {
      if (!el) return;
      const before = text;
      readText();
      if (text !== before) {
        lastInput = performance.now();
        lints = shiftLints(lints, before, text);
        closePopup();
        check(CHECK_AFTER_MS);
      }
      paint();
    }

    function check(delay) {
      clearTimeout(checkTimer);
      const id = ++request;
      checkTimer = setTimeout(async () => {
        const sent = text;
        let found = [];
        if (sent.trim()) {
          try {
            const res = await chrome.runtime.sendMessage({ type: "lint", text: sent });
            if (!res || !res.ok) return;
            found = res.lints;
          } catch {
            return; // the extension was reloaded
          }
        }
        if (id !== request || sent !== text) return;
        lints = found;
        paint();
      }, delay);
    }

    // ----- Drawing -----

    function caretPosition() {
      if (isField(el)) return el.selectionEnd;
      const sel = window.getSelection();
      return sel.focusNode ? offsetOf(map, sel.focusNode, sel.focusOffset) : -1;
    }

    function paint() {
      clearTimeout(paintTimer);
      shown = [];
      if (highlight) highlight.clear();
      let visible = lints;
      if (el && lints.length) {
        const wait = UNFINISHED_MS - (performance.now() - lastInput);
        if (wait > 0) {
          const caret = caretPosition();
          visible = lints.filter((l) => !(caret > l.start && caret <= l.end));
          if (visible.length < lints.length) paintTimer = setTimeout(paint, wait + 20);
        }
      }
      if (el && isField(el)) paintCopy(visible);
      else {
        ui.mirror.hidden = true;
        for (const lint of visible) {
          const range = rangeFor(map, lint.start, lint.end);
          if (!range) continue;
          highlight.add(range);
          shown.push({ lint, rects: () => range.getClientRects() });
        }
      }
      onChange(shown.length);
    }

    function paintCopy(visible) {
      const nodes = [];
      let at = 0;
      for (const lint of visible) {
        nodes.push(text.slice(at, lint.start));
        const span = document.createElement("span");
        span.textContent = text.slice(lint.start, lint.end);
        nodes.push(span);
        shown.push({ lint, rects: () => span.getClientRects() });
        at = lint.end;
      }
      nodes.push(text.slice(at) + "\u200b"); // keeps a last empty line
      copy.replaceChildren(...nodes);
      ui.mirror.hidden = !visible.length;
    }

    function copyStyles() {
      const from = getComputedStyle(el);
      for (const name of COPIED_STYLES) copy.style[name] = from[name];
    }

    /** Keeps the invisible copy on top of its textarea. `clip` is the part that's on screen. */
    function place(box, clip, resized) {
      if (!el || !isField(el) || ui.mirror.hidden) return;
      if (resized) copyStyles();
      const left = box.left + el.clientLeft;
      const top = box.top + el.clientTop;
      const m = ui.mirror.style;
      m.left = `${left}px`;
      m.top = `${top}px`;
      m.width = `${el.clientWidth}px`;
      m.height = `${el.clientHeight}px`;
      m.clipPath = `inset(${Math.max(0, clip.top - top)}px ${Math.max(0, left + el.clientWidth - clip.right)}px ${Math.max(0, top + el.clientHeight - clip.bottom)}px ${Math.max(0, clip.left - left)}px)`;
      copy.style.width = `${el.clientWidth}px`;
      copy.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
    }

    // ----- The popup -----

    function find(x, y) {
      if (!shown.length) return null;
      const box = el.getBoundingClientRect();
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
      for (const s of shown) {
        for (const r of s.rects()) {
          if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 4) return { ...s, rect: r };
        }
      }
      return null;
    }

    function openPopup({ lint, rect }) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      if (open === lint) return;
      open = lint;
      ui.fixes.replaceChildren(
        ...lint.fixes.map((fix) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = fix.trim() || (fix ? "Add a space" : lint.word.trim() ? "Remove" : "Remove the space");
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => apply(lint, fix));
          return b;
        }),
      );
      ui.why.textContent = lint.message.replace(/[`“”]/g, "'");
      ui.pop.hidden = false;
      const { offsetWidth: w, offsetHeight: h } = ui.pop;
      const above = rect.top - h - 6;
      ui.pop.style.left = `${Math.max(8, Math.min(rect.left - 6, innerWidth - w - 8))}px`;
      ui.pop.style.top = `${above >= 8 ? above : rect.bottom + 8}px`;
    }

    function closePopup() {
      clearTimeout(hoverTimer);
      hoverTimer = null;
      open = null;
      ui.pop.hidden = true;
    }

    async function apply(lint, fix) {
      const box = el;
      closePopup();
      if (!(await replaceSpan(box, lint.start, lint.end, lint.word, fix))) onFailed();
      if (box === el) sync();
    }

    async function ignore() {
      const lint = open;
      if (!lint) return;
      closePopup();
      const word = lint.word.toLowerCase();
      lints = lints.filter((l) => l.word.toLowerCase() !== word);
      paint();
      const { ignoredWords } = await chrome.storage.local.get({ ignoredWords: [] });
      if (!ignoredWords.includes(word)) await chrome.storage.local.set({ ignoredWords: [...ignoredWords, word] });
    }
    ui.ignore.addEventListener("click", ignore);

    let pointer = null;
    function onPointerMove(e) {
      if (!el) return;
      const first = !pointer;
      pointer = { x: e.clientX, y: e.clientY, ours: e.target === ui.host, buttons: e.buttons };
      if (first) requestAnimationFrame(onPointer);
    }

    function onPointer() {
      const p = pointer;
      pointer = null;
      if (!el || !p || p.buttons) return;
      if (p.ours) {
        if (open) clearTimeout(hoverTimer); // on the popup: keep it
        hoverTimer = null;
        return;
      }
      const hit = find(p.x, p.y);
      if (hit && hit.lint === open) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      } else if (hit) {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => shown.some((s) => s.lint === hit.lint) && openPopup(hit), 140);
      } else if (open && !hoverTimer) {
        hoverTimer = setTimeout(closePopup, 350); // time to reach the popup
      } else if (!open) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    }
    window.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });

    /** Opens the popup for the mistake after the one shown now. */
    function showNext() {
      if (!shown.length) return;
      const i = shown.findIndex((s) => s.lint === open);
      const next = shown[(i + 1) % shown.length];
      if (!isField(el)) {
        const range = rangeFor(map, next.lint.start, next.lint.end);
        if (range) range.startContainer.parentElement.scrollIntoView({ block: "nearest" });
      } else {
        const r = next.rects()[0];
        const box = el.getBoundingClientRect();
        if (r && r.bottom > box.bottom) el.scrollTop += r.bottom - box.bottom + 8;
        if (r && r.top < box.top) el.scrollTop -= box.top - r.top + 8;
      }
      requestAnimationFrame(() => {
        if (!el) return;
        place(el.getBoundingClientRect(), { top: 0, left: 0, right: innerWidth, bottom: innerHeight }, false);
        const rect = next.rects()[0];
        if (rect) openPopup({ lint: next.lint, rect });
      });
    }

    return {
      attach,
      detach,
      sync,
      place,
      showNext,
      closePopup,
      recheck: () => el && check(0),
      get popupOpen() {
        return open !== null;
      },
    };
  }

  root.FGUnderlines = { create };
})(typeof self !== "undefined" ? self : globalThis);
