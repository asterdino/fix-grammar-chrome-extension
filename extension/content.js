// Fix Grammar: in-page script.
// Shows a small ✓ button in the corner of the text box you're typing in. Clicking it (or the
// right-click menu, or Alt+G) opens a card with the corrected text and the changes highlighted.
// "Replace" writes it back the way typing would, so Ctrl+Z still undoes it.
(() => {
  if (window.__fixGrammarLoaded) return;
  window.__fixGrammarLoaded = true;

  const BLUE = "#2A3BFF";
  const SETTINGS_DEFAULTS = { showButton: true, mode: "FIX" };
  let settings = { ...SETTINGS_DEFAULTS };

  const extensionAlive = () => {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  };

  chrome.storage.local.get(SETTINGS_DEFAULTS).then((s) => {
    settings = { ...settings, ...s };
    scheduleUpdate();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(changes)) settings[key] = changes[key].newValue;
    scheduleUpdate();
  });

  // -------------------------------------------------------------------------------------------
  // UI (inside a closed shadow root so page styles can't break it, and ours can't leak out)
  // -------------------------------------------------------------------------------------------

  const GLYPH = `
    <svg viewBox="0 0 108 108" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" transform="translate(54 54) scale(1.12) translate(-54 -54)">
        <path stroke-width="8.5" d="M65.784,36.381 A23,23 0 1,0 65.784,71.619"/>
        <path stroke-width="6" d="M39,47 H56 M39,57 H43"/>
        <path stroke-width="8.5" d="M53,55 L59.5,61.5 L77,44"/>
      </g>
    </svg>`;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root {
      --blue: ${BLUE};
      --bg: #ffffff; --fg: #15171f; --muted: #5b6070; --line: #e3e5ee; --soft: #f4f5fa;
      --mark: rgba(42, 59, 255, 0.16); --error: #d93025;
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--fg);
    }
    @media (prefers-color-scheme: dark) {
      .root {
        --bg: #1d1f27; --fg: #eef0f6; --muted: #a3a8b8; --line: #343846; --soft: #262935;
        --mark: rgba(140, 150, 255, 0.28); --error: #ff6e6a;
      }
    }
    .btn {
      position: fixed; width: 26px; height: 26px; padding: 0; margin: 0; border: 0;
      border-radius: 50%; background: var(--blue); color: #f7f7f2; cursor: pointer;
      display: grid; place-items: center; z-index: 2147483647;
      box-shadow: 0 1px 2px rgba(0,0,0,.25), 0 2px 8px rgba(42,59,255,.35);
      transition: transform .12s ease, opacity .12s ease; opacity: .92;
    }
    .btn:hover { transform: scale(1.12); opacity: 1; }
    .btn svg { width: 22px; height: 22px; }
    .btn.small { width: 22px; height: 22px; }
    .btn.small svg { width: 18px; height: 18px; }
    .btn[hidden], .card[hidden], .toast[hidden], [hidden] { display: none !important; }

    .card {
      position: fixed; z-index: 2147483647; width: min(460px, calc(100vw - 24px));
      background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: 0 12px 40px rgba(0,0,0,.22), 0 2px 8px rgba(0,0,0,.08);
      padding: 14px 14px 10px; display: flex; flex-direction: column; gap: 10px;
    }
    .head { display: flex; align-items: center; gap: 8px; }
    .logo { width: 24px; height: 24px; border-radius: 7px; background: var(--blue); color: #f7f7f2; display: grid; place-items: center; flex: none; }
    .logo svg { width: 20px; height: 20px; }
    .title { font-weight: 650; font-size: 15px; flex: 1; }
    .x { border: 0; background: none; color: var(--muted); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 6px; }
    .x:hover { background: var(--soft); color: var(--fg); }

    .modes { display: flex; gap: 4px; background: var(--soft); border-radius: 10px; padding: 3px; }
    .mode {
      flex: 1; border: 0; background: none; color: var(--muted); padding: 6px 8px; border-radius: 8px;
      font: inherit; font-weight: 550; cursor: pointer;
    }
    .mode[aria-pressed="true"] { background: var(--bg); color: var(--fg); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
    .mode .caret { display: inline-block; margin-left: 3px; font-size: 10px; transition: transform .15s ease; }
    .mode[aria-expanded="true"] .caret { transform: rotate(180deg); }
    .tones { display: flex; gap: 6px; flex-wrap: wrap; margin-top: -2px; }
    .tone {
      border: 1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 999px;
      padding: 5px 12px; font: inherit; font-size: 13px; font-weight: 550; cursor: pointer;
    }
    .tone:hover { border-color: var(--blue); }
    .tone[aria-pressed="true"] { background: var(--blue); border-color: var(--blue); color: #fff; }

    .result {
      max-height: min(320px, 45vh); overflow: auto; white-space: pre-wrap; word-wrap: break-word;
      background: var(--soft); border-radius: 10px; padding: 10px 12px; font-size: 15px; line-height: 1.55;
      outline: none; border: 1px solid transparent;
    }
    .result:focus { border-color: var(--blue); }
    .result mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 1px; }
    .loading { display: flex; align-items: center; gap: 10px; color: var(--muted); padding: 18px 4px; }
    .spin { width: 18px; height: 18px; border-radius: 50%; border: 2.5px solid var(--line); border-top-color: var(--blue); animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .error { color: var(--error); padding: 8px 2px; }
    .status { color: var(--muted); font-size: 12.5px; white-space: pre-line; }

    .actions { display: flex; justify-content: flex-end; gap: 6px; }
    .act {
      border: 0; border-radius: 9px; padding: 7px 14px; font: inherit; font-weight: 600; cursor: pointer;
      background: none; color: var(--blue);
    }
    @media (prefers-color-scheme: dark) { .act { color: #8c96ff; } }
    .act:hover { background: var(--soft); }
    .act.primary { background: var(--blue); color: #fff; }
    .act.primary:hover { filter: brightness(1.08); background: var(--blue); }
    .act:disabled { opacity: .45; cursor: default; }
    .act.ghost { color: var(--muted); }
    .hint { color: var(--muted); font-size: 11.5px; margin-right: auto; align-self: center; }

    .toast {
      position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483647;
      background: #15171f; color: #fff; padding: 10px 16px; border-radius: 10px; font-size: 13.5px;
      box-shadow: 0 6px 24px rgba(0,0,0,.3); max-width: calc(100vw - 32px);
    }
  `;

  const host = document.createElement("fix-grammar-ui");
  host.style.cssText = "all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important;";
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>${CSS}</style>
    <div class="root">
      <button class="btn" type="button" title="Fix Grammar (Alt+G)" aria-label="Fix grammar" hidden>${GLYPH}</button>
      <div class="card" role="dialog" aria-label="Fix Grammar" hidden>
        <div class="head">
          <div class="logo">${GLYPH}</div>
          <div class="title">Fix Grammar</div>
          <button class="x" type="button" aria-label="Close">×</button>
        </div>
        <div class="modes">
          <button class="mode" type="button" data-mode="FIX">Fix mistakes</button>
          <button class="mode" type="button" data-mode="PROFESSIONAL">Make professional</button>
          <button class="mode toneToggle" type="button" aria-expanded="false"><span class="toneLabel">Change tone</span><span class="caret">▾</span></button>
        </div>
        <div class="tones" hidden>
          <button class="tone" type="button" data-mode="FRIENDLY">Friendlier</button>
          <button class="tone" type="button" data-mode="SHORTER">Shorter</button>
        </div>
        <div class="loading"><div class="spin"></div><span class="loadingText">Checking your text…</span></div>
        <div class="result" contenteditable="plaintext-only" spellcheck="false" hidden></div>
        <div class="error" hidden></div>
        <div class="status" hidden></div>
        <div class="actions">
          <span class="hint">Ctrl+Enter to replace</span>
          <button class="act ghost cancel" type="button">Cancel</button>
          <button class="act retry" type="button" hidden>Retry</button>
          <button class="act copy" type="button" disabled>Copy</button>
          <button class="act primary replace" type="button" disabled>Replace</button>
        </div>
      </div>
      <div class="toast" hidden></div>
    </div>`;

  const $ = (sel) => shadow.querySelector(sel);
  const ui = {
    btn: $(".btn"),
    card: $(".card"),
    modes: [...shadow.querySelectorAll(".mode[data-mode]")],
    toneToggle: $(".toneToggle"),
    toneLabel: $(".toneLabel"),
    tones: $(".tones"),
    toneButtons: [...shadow.querySelectorAll(".tone")],
    loading: $(".loading"),
    loadingText: $(".loadingText"),
    result: $(".result"),
    error: $(".error"),
    status: $(".status"),
    hint: $(".hint"),
    retry: $(".retry"),
    copy: $(".copy"),
    replace: $(".replace"),
    toast: $(".toast"),
  };

  function ensureHost() {
    if (!host.isConnected) (document.documentElement || document.body).appendChild(host);
  }

  // Keep the page's focus and text selection when our buttons are pressed.
  for (const el of shadow.querySelectorAll("button")) {
    el.addEventListener("mousedown", (e) => e.preventDefault());
  }

  // -------------------------------------------------------------------------------------------
  // Finding the text box being edited
  // -------------------------------------------------------------------------------------------

  const TEXT_INPUT_TYPES = new Set(["", "text", "search", "email", "url"]);

  function deepActiveElement() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  function editableRoot(el) {
    if (!el || el.nodeType !== 1 || el === host) return null;
    if (el.tagName === "TEXTAREA") return el.readOnly || el.disabled ? null : el;
    if (el.tagName === "INPUT") {
      const type = (el.getAttribute("type") || "").toLowerCase();
      return TEXT_INPUT_TYPES.has(type) && !el.readOnly && !el.disabled ? el : null;
    }
    if (el.isContentEditable) {
      let root = el;
      while (root.parentElement && root.parentElement.isContentEditable) root = root.parentElement;
      return root;
    }
    return null;
  }

  const isField = (el) => el.tagName === "TEXTAREA" || el.tagName === "INPUT";
  const fieldText = (el) => (isField(el) ? el.value : el.innerText || "");

  let current = null; // the text box with focus

  document.addEventListener(
    "focusin",
    (e) => {
      const target = e.composedPath ? e.composedPath()[0] : e.target;
      if (target === host) return;
      const root = editableRoot(target);
      if (root) current = root;
      scheduleUpdate();
    },
    true,
  );
  document.addEventListener(
    "focusout",
    () => {
      setTimeout(() => {
        const root = editableRoot(deepActiveElement());
        if (root) current = root;
        else if (!cardOpen()) current = null;
        scheduleUpdate();
      }, 120);
    },
    true,
  );
  for (const type of ["input", "keyup", "selectionchange"]) {
    document.addEventListener(type, () => scheduleUpdate(), true);
  }
  window.addEventListener("scroll", () => scheduleUpdate(), true);
  window.addEventListener("resize", () => scheduleUpdate());

  // -------------------------------------------------------------------------------------------
  // The floating button
  // -------------------------------------------------------------------------------------------

  let rafPending = false;
  function scheduleUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      updateButton();
    });
  }

  function updateButton() {
    const el = current;
    const show =
      settings.showButton !== false &&
      !cardOpen() &&
      el &&
      el.isConnected &&
      extensionAlive() &&
      worthShowing(el);
    if (!show) {
      ui.btn.hidden = true;
      return;
    }
    ensureHost();
    const r = el.getBoundingClientRect();
    if (r.width < 60 || r.height < 16 || r.bottom < 0 || r.top > innerHeight) {
      ui.btn.hidden = true;
      return;
    }
    const singleLine = r.height < 44;
    const size = singleLine ? 22 : 26;
    ui.btn.classList.toggle("small", singleLine);
    const right = Math.min(r.right, innerWidth);
    const bottom = Math.min(r.bottom, innerHeight);
    const x = right - size - 6;
    const y = singleLine ? r.top + (r.height - size) / 2 : bottom - size - 6;
    ui.btn.style.left = `${Math.max(4, x)}px`;
    ui.btn.style.top = `${Math.max(4, y)}px`;
    ui.btn.hidden = false;
  }

  function worthShowing(el) {
    const text = fieldText(el);
    if (!text.trim()) return false;
    // Short single-line boxes (search bars, names) rarely need grammar help.
    if (el.tagName === "INPUT") return text.trim().length >= 20;
    return true;
  }

  ui.btn.addEventListener("click", () => start("button"));

  // -------------------------------------------------------------------------------------------
  // Capturing what to fix
  // -------------------------------------------------------------------------------------------

  /** Where the fix goes back to. kind: "field" (textarea/input), "rich" (contenteditable), "readonly". */
  function captureTarget() {
    const el = (current && current.isConnected && current) || editableRoot(deepActiveElement());
    const sel = window.getSelection();

    if (el && isField(el)) {
      const full = el.value;
      let start = el.selectionStart ?? full.length;
      let end = el.selectionEnd ?? full.length;
      if (end <= start || !full.slice(start, end).trim()) {
        start = 0;
        end = full.length;
        try {
          el.setSelectionRange(0, full.length); // show what will be fixed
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
      if (!range) {
        range = wholeMessageRange(el);
        sel.removeAllRanges();
        sel.addRange(range); // show what will be fixed
      }
      const text = sel.toString();
      return { kind: "rich", el, range: range.cloneRange(), text, before: el.innerText };
    }

    const text = sel ? sel.toString() : "";
    if (text.trim()) return { kind: "readonly", text, rect: sel.getRangeAt(0).getBoundingClientRect() };
    return null;
  }

  /** The whole message, but stop before quoted replies/forwards (Gmail, Outlook) so they stay untouched. */
  function wholeMessageRange(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const quote = el.querySelector(".gmail_quote, .gmail_extra, blockquote, #divRplyFwdMsg, #appendonsend");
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
  // The card
  // -------------------------------------------------------------------------------------------

  const MODES = ["FIX", "PROFESSIONAL", "FRIENDLY", "SHORTER"];
  const TONES = ["FRIENDLY", "SHORTER"]; // shown under "Change tone"
  let target = null;
  let mode = "FIX";
  let tonesOpen = false;
  let cache = {};
  let requestId = 0;
  let edited = false;
  let shownText = "";
  let timer = null;

  const cardOpen = () => !ui.card.hidden;

  function start(source) {
    if (!extensionAlive()) {
      toast("Fix Grammar was updated. Reload this page to use it.");
      return;
    }
    if (source === "shortcut" && !document.hasFocus()) return; // another frame has focus
    const t = captureTarget();
    if (!t) {
      if (source !== "shortcut" || document.hasFocus()) toast("Click in a text box or select some text first.");
      return;
    }
    if (!t.text.trim()) {
      toast("Type something first.");
      return;
    }
    target = t;
    cache = {};
    mode = MODES.includes(settings.mode) ? settings.mode : "FIX";
    tonesOpen = TONES.includes(mode);
    ui.replace.hidden = t.kind === "readonly";
    ui.hint.hidden = t.kind === "readonly";
    openCard();
    run();
  }

  function openCard() {
    ensureHost();
    ui.btn.hidden = true;
    ui.card.hidden = false;
    positionCard();
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", positionCard);
  }

  function closeCard() {
    ui.card.hidden = true;
    clearInterval(timer);
    requestId++;
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", positionCard);
    const t = target;
    target = null;
    if (t && t.el && t.el.isConnected) t.el.focus({ preventScroll: true });
    scheduleUpdate();
  }

  function positionCard() {
    const width = Math.min(460, innerWidth - 24);
    const anchor = target && target.el ? target.el.getBoundingClientRect() : target && target.rect;
    const cardHeight = ui.card.offsetHeight || 260;
    let left = 12;
    let top = 12;
    if (anchor) {
      left = Math.min(Math.max(12, Math.min(anchor.right, innerWidth) - width), innerWidth - width - 12);
      const below = Math.min(anchor.bottom, innerHeight) + 8;
      const above = Math.max(anchor.top, 0) - cardHeight - 8;
      if (below + cardHeight <= innerHeight - 8) top = below;
      else if (above >= 8) top = above;
      else top = Math.max(8, innerHeight - cardHeight - 12); // big editors: sit over the bottom
    }
    ui.card.style.left = `${left}px`;
    ui.card.style.top = `${top}px`;
  }

  function setModeButtons() {
    for (const b of ui.modes) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    const isTone = TONES.includes(mode);
    const toneName = isTone ? ui.toneButtons.find((b) => b.dataset.mode === mode).textContent : "";
    ui.toneToggle.setAttribute("aria-pressed", String(isTone));
    ui.toneToggle.setAttribute("aria-expanded", String(tonesOpen));
    ui.toneLabel.textContent = isTone ? `Tone: ${toneName}` : "Change tone";
    ui.tones.hidden = !tonesOpen;
    for (const b of ui.toneButtons) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  }

  function selectMode(next) {
    if (mode === next) return;
    mode = next;
    chrome.storage.local.set({ mode }).catch(() => {});
    run();
  }

  for (const b of [...ui.modes, ...ui.toneButtons]) {
    b.addEventListener("click", () => {
      if (!TONES.includes(b.dataset.mode)) tonesOpen = false;
      selectMode(b.dataset.mode);
      setModeButtons();
    });
  }
  ui.toneToggle.addEventListener("click", () => {
    tonesOpen = !tonesOpen;
    setModeButtons();
    positionCard();
  });

  function run() {
    setModeButtons();
    if (cache[mode]) return show(cache[mode]);
    const id = ++requestId;
    const requestedMode = mode;
    const t = target;
    showLoading();
    chrome.runtime
      .sendMessage({ type: "correct", text: t.text, mode: requestedMode })
      .then((res) => {
        if (res && res.ok) cache[requestedMode] = res;
        if (id !== requestId || target !== t || requestedMode !== mode) return;
        if (res && res.ok) show(res);
        else showError((res && res.error) || "Something went wrong.");
      })
      .catch(() => {
        if (id === requestId) showError("Fix Grammar was updated. Reload this page to use it.");
      });
  }

  function showLoading() {
    const started = Date.now();
    clearInterval(timer);
    const tick = () => {
      const s = Math.floor((Date.now() - started) / 1000);
      ui.loadingText.textContent = s < 2 ? "Checking your text…" : `Checking your text… ${s}s`;
    };
    tick();
    timer = setInterval(tick, 1000);
    ui.loading.hidden = false;
    ui.result.hidden = true;
    ui.error.hidden = true;
    ui.status.hidden = true;
    ui.retry.hidden = true;
    ui.copy.disabled = true;
    ui.replace.disabled = true;
    positionCard();
  }

  function show(res) {
    clearInterval(timer);
    const original = target.text;
    const ranges = FGDiff.changedRanges(original, res.text);
    ui.result.replaceChildren();
    let pos = 0;
    for (const r of ranges) {
      if (r.start > pos) ui.result.append(document.createTextNode(res.text.slice(pos, r.start)));
      const mark = document.createElement("mark");
      mark.textContent = res.text.slice(r.start, r.end);
      ui.result.append(mark);
      pos = r.end;
    }
    if (pos < res.text.length) ui.result.append(document.createTextNode(res.text.slice(pos)));
    shownText = res.text;
    edited = false;

    const summary =
      res.text === original
        ? "✓ No mistakes found"
        : ranges.length === 0
          ? "Text updated"
          : `${ranges.length} change${ranges.length === 1 ? "" : "s"} highlighted`;
    ui.status.textContent = `${summary} · ${res.engine}${res.note ? "\n" + res.note : ""}`;

    ui.loading.hidden = true;
    ui.error.hidden = true;
    ui.retry.hidden = true;
    ui.result.hidden = false;
    ui.status.hidden = false;
    ui.copy.disabled = false;
    ui.replace.disabled = false;
    ui.result.scrollTop = 0;
    positionCard();
  }

  function showError(message) {
    clearInterval(timer);
    ui.loading.hidden = true;
    ui.result.hidden = true;
    ui.status.hidden = true;
    ui.error.hidden = false;
    ui.error.textContent = message;
    ui.retry.hidden = false;
    ui.copy.disabled = true;
    ui.replace.disabled = true;
    positionCard();
  }

  ui.result.addEventListener("input", () => (edited = true));
  const finalText = () => (edited ? ui.result.innerText.replace(/\n$/, "") : shownText);

  ui.retry.addEventListener("click", () => {
    delete cache[mode];
    run();
  });
  $(".x").addEventListener("click", closeCard);
  $(".cancel").addEventListener("click", closeCard);
  ui.copy.addEventListener("click", async () => {
    const ok = await copyText(finalText());
    closeCard();
    toast(ok ? "Copied." : "Couldn't copy. Select the text in the card and press Ctrl+C.");
  });
  ui.replace.addEventListener("click", () => doReplace());

  function onKey(e) {
    if (!cardOpen()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeCard();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !ui.replace.disabled && !ui.replace.hidden) {
      e.preventDefault();
      e.stopPropagation();
      doReplace();
    }
  }

  // -------------------------------------------------------------------------------------------
  // Writing the fix back
  // -------------------------------------------------------------------------------------------

  async function doReplace() {
    const t = target;
    const fixed = finalText();
    if (!t || t.kind === "readonly") return;
    ui.card.hidden = true;
    clearInterval(timer);
    requestId++;
    document.removeEventListener("keydown", onKey, true);
    target = null;

    let ok = false;
    try {
      ok = t.kind === "field" ? replaceInField(t, fixed) : await replaceInRich(t, fixed);
    } catch {
      ok = false;
    }
    if (!ok) {
      const copied = await copyText(fixed);
      toast(
        copied
          ? "This box didn't accept the change, so the corrected text was copied. Press Ctrl+V to paste it."
          : "This box didn't accept the change. Select the text in the card next time and copy it.",
      );
    }
    scheduleUpdate();
  }

  function replaceInField(t, fixed) {
    const el = t.el;
    if (!el.isConnected || el.value !== t.full) return false; // text changed meanwhile
    el.focus({ preventScroll: true });
    el.setSelectionRange(t.start, t.end);
    // insertText keeps the browser's undo history (Ctrl+Z) and notifies frameworks like React.
    const done = document.execCommand("insertText", false, fixed);
    if (!done || el.value === t.full) {
      el.setRangeText(fixed, t.start, t.end, "end");
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: fixed }));
    }
    return el.value !== t.full || fixed === t.text;
  }

  async function replaceInRich(t, fixed) {
    const el = t.el;
    if (!el.isConnected) return false;
    el.focus({ preventScroll: true });
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(t.range);
    const before = el.innerText;

    // Modern editors (Facebook, LinkedIn, Slack, Notion…) keep their own copy of the text and
    // listen for paste; a synthetic paste lets them update properly.
    const data = new DataTransfer();
    data.setData("text/plain", fixed);
    const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true });
    const anchor = sel.anchorNode && sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode && sel.anchorNode.parentElement;
    (anchor || el).dispatchEvent(paste);

    // Simpler editors (Gmail, plain contenteditable) ignore synthetic paste; type it instead.
    if (!paste.defaultPrevented) document.execCommand("insertText", false, fixed);

    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    return el.innerText !== before || fixed === t.text;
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

  let toastTimer = null;
  function toast(message) {
    ensureHost();
    ui.toast.textContent = message;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (ui.toast.hidden = true), 4500);
  }

  // Right-click menu and keyboard shortcut (sent by the background worker).
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "trigger") {
      if (cardOpen()) return;
      start(msg.source);
    }
  });
})();
