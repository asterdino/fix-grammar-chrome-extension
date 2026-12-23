// Fix Grammar: in-page script.
// Follows the text box you're typing in, keeps the bar above it, and runs the rewrite card.
(() => {
  if (window.__fixGrammarLoaded) return;
  window.__fixGrammarLoaded = true;

  const { textOf, deepActiveElement, editableRoot, captureTarget, replaceTarget, copyText } = FGEditing;
  const RELOADED = "Fix Grammar was updated. Reload this page to use it.";
  const VERSION_TABS = ["natural", "professional"];

  const ui = FGUI.create();
  const settings = { showButton: true, underline: true, version: "natural" };

  const extensionAlive = () => {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  };

  chrome.storage.local.get(settings).then((s) => {
    Object.assign(settings, s);
    refresh();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(settings)) if (changes[key]) settings[key] = changes[key].newValue;
    refresh();
    if (changes.ignoredWords || changes.english) underlines.recheck();
  });

  // -------------------------------------------------------------------------------------------
  // The text box being edited
  // -------------------------------------------------------------------------------------------

  let current = null; // the text box with focus
  let hasText = false;
  let box = null; // where it was when we last drew
  let looping = false;
  let lastSlowCheck = 0;

  const underlines = FGUnderlines.create(ui, {
    onChange(count) {
      ui.count.hidden = !count;
      ui.count.textContent = count;
      ui.count.setAttribute("aria-label", `${count} mistake${count === 1 ? "" : "s"}. Show the next one`);
      if (box) draw(true); // the bar changed width, and new lines need placing
    },
    onFailed: () => toast("This box didn't accept the change. Fix the word by hand, or use Rewrite."),
  });

  function setCurrent(el) {
    if (el === current) return;
    current = el;
    box = null;
    spot = null;
    refresh();
    if (current && !looping) {
      looping = true;
      requestAnimationFrame(loop);
    }
  }

  /** Text, focus or settings changed: decide again what to show. */
  function refresh() {
    hasText = false;
    if (current) {
      const length = textOf(current).trim().length;
      // Short single-line boxes (search bars, names) rarely need grammar help.
      hasText = current.tagName === "INPUT" ? length >= 20 : length > 0;
    }
    const check = current && settings.underline && !cardOpen() && current.tagName !== "INPUT" && extensionAlive();
    if (check) {
      ui.attach();
      underlines.attach(current);
      underlines.sync();
    } else underlines.detach();
    draw(true);
  }

  /**
   * Runs on every frame while a text box has focus. Sites move and resize their text boxes at any
   * time (reply previews, growing boxes, new messages) without telling anyone, so we look.
   */
  function loop(now) {
    if (!current) {
      looping = false;
      return;
    }
    requestAnimationFrame(loop);
    if (!current.isConnected) return setCurrent(editableRoot(deepActiveElement()));
    const slow = now - lastSlowCheck > 300;
    if (slow) {
      lastSlowCheck = now;
      if (!extensionAlive()) return setCurrent(null);
      // Sites also change the text without an input event, for example when a message is sent.
      return refresh();
    }
    draw(false);
  }

  function draw(recheck) {
    if (!current) {
      ui.bar.hidden = true;
      if (cardOpen()) placeCard();
      return;
    }
    const r = current.getBoundingClientRect();
    const scroll = `${current.scrollLeft},${current.scrollTop}`;
    const resized = !box || box.w !== r.width || box.h !== r.height;
    const moved = resized || box.x !== r.left || box.y !== r.top || box.scroll !== scroll;
    if (!moved && !recheck) return;
    if (moved && box) underlines.closePopup();
    box = { x: r.left, y: r.top, w: r.width, h: r.height, scroll };
    const seen = visiblePart(current, r);
    underlines.place(r, seen, resized);
    placeBar(seen, resized || recheck);
    if (cardOpen()) placeCard(seen);
  }

  /** The part of the text box that isn't scrolled out of view. */
  function visiblePart(el, r) {
    let { left, top, right, bottom } = r;
    left = Math.max(left, 0);
    top = Math.max(top, 0);
    right = Math.min(right, innerWidth);
    bottom = Math.min(bottom, innerHeight);
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (p !== el && style.overflowY !== "visible") clip(p.getBoundingClientRect());
      if (style.position === "fixed") break; // not cut off by what's around it
    }
    function clip(c) {
      left = Math.max(left, c.left);
      top = Math.max(top, c.top);
      right = Math.min(right, c.right);
      bottom = Math.min(bottom, c.bottom);
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  for (const type of ["focusin", "focusout"]) {
    window.addEventListener(
      type,
      (e) => {
        if (e.target === ui.host) return e.stopImmediatePropagation(); // or some dialogs pull the focus back
        const next = type === "focusin" ? editableRoot(e.composedPath()[0]) : null;
        if (next) {
          if (!cardOpen()) setCurrent(next);
          return;
        }
        setTimeout(() => {
          if (cardOpen() || document.activeElement === ui.host) return;
          setCurrent(editableRoot(deepActiveElement()));
        }, 120);
      },
      true,
    );
  }
  document.addEventListener("input", (e) => e.target !== ui.host && current && refresh(), true);

  // -------------------------------------------------------------------------------------------
  // The bar
  // -------------------------------------------------------------------------------------------

  const GAP = 6;
  const SPOTS = [
    (b, w, h) => ({ x: b.right - w, y: b.top - h - GAP }), // above, right
    (b, w, h) => ({ x: b.left, y: b.top - h - GAP }), // above, left
    (b, w) => ({ x: b.right - w, y: b.bottom + GAP }), // below, right
    (b) => ({ x: b.left, y: b.bottom + GAP }), // below, left
    (b, w, h) => ({ x: b.right - w - 8, y: b.bottom - h - 8, inside: true }), // no room anywhere else
  ];
  let spot = null;

  function placeBar(b, choose) {
    const show = settings.showButton && hasText && !cardOpen() && b.width >= 60 && b.height >= 14 && extensionAlive();
    if (!show) {
      ui.bar.hidden = true;
      return;
    }
    ui.attach();
    ui.bar.hidden = false;
    ui.bar.classList.toggle("narrow", b.width < 300);
    const w = ui.bar.offsetWidth;
    const h = ui.bar.offsetHeight;
    if (choose || !spot) {
      // Stay where we are if that still works, so the bar doesn't jump around.
      const options = spot ? [spot, ...SPOTS] : SPOTS;
      spot = options.find((s) => isFree(s(b, w, h), w, h)) || SPOTS[4];
    }
    const { x, y } = spot(b, w, h);
    ui.bar.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
    ui.bar.style.top = `${Math.max(4, Math.min(y, innerHeight - h - 4))}px`;
  }

  /** On screen, and not covering a button, link or another text box. */
  function isFree({ x, y, inside }, w, h) {
    if (inside) return true;
    if (y < 4 || y + h > innerHeight - 4 || x < 0 || x + w > innerWidth) return false;
    for (const px of [x + 4, x + w / 2, x + w - 4]) {
      for (const py of [y + 4, y + h - 4]) {
        const under = document.elementsFromPoint(px, py).find((n) => n !== ui.host);
        if (under && under.closest("button, a, input, select, textarea, [role=button], [role=textbox], [contenteditable=true]")) return false;
      }
    }
    return true;
  }

  ui.open.addEventListener("click", () => start("button"));
  ui.count.addEventListener("click", () => underlines.showNext());

  // -------------------------------------------------------------------------------------------
  // The rewrite card
  // -------------------------------------------------------------------------------------------

  /**
   * While the card is open:
   *   target  what is being rewritten
   *   tab     "natural", "professional" or "fixed"
   *   takes   answers so far: [{ versions, edits, engine, note, request, preset }]; `at` is the one shown
   *   fix     the answer for "Fix only"
   *   runs    requests in progress, by kind ("rewrite" or "fix"): { port, versions, ready, started }
   *   errors  by kind: { text, needsKey }
   */
  let card = null;
  let clock = null;

  const cardOpen = () => card !== null;
  const kindOf = (tab) => (tab === "fixed" ? "fix" : "rewrite");

  function start(source) {
    if (cardOpen()) return;
    if (!extensionAlive()) return toast(RELOADED);
    // The shortcut reaches every frame of the page. Only the one being typed in should answer.
    if (source === "shortcut" && (!document.hasFocus() || document.activeElement instanceof HTMLIFrameElement)) return;
    const el = (current && current.isConnected && current) || editableRoot(deepActiveElement());
    const target = captureTarget(el);
    if (!target) return toast("Click in a text box or select some text first.");
    if (!target.text.trim()) return toast("Type something first.");

    underlines.closePopup();
    const tab = VERSION_TABS.includes(settings.version) ? settings.version : "natural";
    card = { target, tab, takes: [], at: -1, fix: null, runs: {}, errors: {} };
    if (el) setCurrent(el);
    ui.attach();
    ui.ask.value = "";
    ui.card.hidden = false;
    refresh();
    placeCard();
    ask("rewrite");
    clock = setInterval(render, 1000);
  }

  function closeCard(keepFocus) {
    if (!card) return;
    const { target, runs } = card;
    for (const run of Object.values(runs)) run.port.disconnect();
    card = null;
    clearInterval(clock);
    ui.card.hidden = true;
    if (!keepFocus && target.el && target.el.isConnected) target.el.focus({ preventScroll: true });
    refresh();
  }

  /** Above the text box if there's room, so the box stays visible; otherwise below or over it. */
  function placeCard(seen) {
    const b = seen || (current ? visiblePart(current, current.getBoundingClientRect()) : card.target.rect);
    const width = Math.min(460, innerWidth - 24);
    const s = ui.card.style;
    s.left = `${Math.max(12, Math.min(b.right, innerWidth - 12) - width)}px`;
    const above = b.top - 8 - 8;
    const below = innerHeight - b.bottom - 8 - 8;
    const room = 270;
    if (above >= room || (above >= below && above >= 200)) {
      s.top = "auto";
      s.bottom = `${innerHeight - b.top + 8}px`;
      s.maxHeight = `${Math.min(above, 520)}px`;
    } else if (below >= room) {
      s.bottom = "auto";
      s.top = `${b.bottom + 8}px`;
      s.maxHeight = `${Math.min(below, 520)}px`;
    } else {
      s.top = "auto";
      s.bottom = "12px";
      s.maxHeight = `${Math.min(innerHeight - 24, 520)}px`;
    }
  }

  /** Asks for a rewrite ("rewrite") or for corrections only ("fix"). */
  function ask(kind, { request = "", preset = "", current: shown = "", avoid = [] } = {}) {
    const c = card;
    if (c.runs[kind]) c.runs[kind].port.disconnect();
    let port;
    try {
      port = chrome.runtime.connect({ name: "rewrite" });
    } catch {
      closeCard();
      return toast(RELOADED);
    }
    const run = { port, versions: {}, ready: [], started: Date.now(), request, preset };
    c.runs[kind] = run;
    delete c.errors[kind];

    const active = () => card === c && c.runs[kind] === run;
    port.onMessage.addListener((m) => {
      if (!active()) return;
      if (m.type === "partial") {
        run.versions = m.versions;
        run.ready = m.ready;
      } else {
        delete c.runs[kind];
        port.disconnect();
        if (m.type === "error") c.errors[kind] = { text: m.error, needsKey: m.needsKey };
        else {
          const take = { versions: m.versions, edits: {}, engine: m.engine, note: m.note, request, preset };
          if (kind === "fix") c.fix = take;
          else c.at = c.takes.push(take) - 1;
        }
      }
      render();
    });
    port.onDisconnect.addListener(() => {
      if (!active()) return;
      delete c.runs[kind];
      c.errors[kind] = { text: "The answer was cut off. Try again." };
      render();
    });
    port.postMessage({ kind, text: c.target.text, first: c.tab, request, preset, current: shown, avoid });
    render();
  }

  /** What the open tab shows: { text, final, take, run, error }. */
  function view() {
    const kind = kindOf(card.tab);
    const run = card.runs[kind];
    const error = card.errors[kind];
    if (run) return { run, text: run.versions[card.tab] || "", final: run.ready.includes(card.tab) };
    if (error) return { error };
    const take = kind === "fix" ? card.fix : card.takes[card.at];
    if (!take) return {};
    const { edits, versions } = take;
    return { take, final: true, text: edits[card.tab] ?? versions[card.tab] ?? Object.values(versions)[0] };
  }

  function render() {
    if (!card) return;
    const { tab, target, takes, at } = card;
    const v = view();
    for (const t of ui.tabs) t.setAttribute("aria-selected", String(t.dataset.tab === tab));

    const waiting = Boolean(v.run && !v.text);
    ui.wait.hidden = !waiting;
    if (waiting) {
      const s = Math.floor((Date.now() - v.run.started) / 1000);
      ui.waitText.textContent = s < 3 ? "Writing…" : `Writing… ${s}s`;
    }
    ui.error.hidden = !v.error;
    ui.error.textContent = v.error ? v.error.text : "";

    ui.result.hidden = !v.text && !(v.take && !v.error);
    ui.result.classList.toggle("writing", Boolean(v.run && !v.final));
    ui.result.setAttribute("contenteditable", v.take ? "plaintext-only" : "false");
    const key = keyOf(v);
    if (ui.result.dataset.key !== key) showText(v, target.text);
    ui.result.dataset.key = key;

    const needsKey = Boolean(v.error && v.error.needsKey);
    ui.settings.hidden = !needsKey;
    ui.askRow.hidden = needsKey || tab === "fixed";
    ui.again.hidden = needsKey || (tab === "fixed" && !v.error);
    ui.again.textContent = v.error ? "Try again" : "Another version";
    ui.again.disabled = Boolean(v.run);
    ui.copy.hidden = ui.replace.hidden = Boolean(v.error);
    if (target.kind === "readonly") ui.replace.hidden = true;
    ui.copy.disabled = ui.replace.disabled = !(v.text && v.final);

    ui.nav.hidden = tab === "fixed" || takes.length < (v.error ? 1 : 2) || Boolean(v.run);
    ui.navText.textContent = `${at + 1}/${takes.length}`;
    ui.prev.disabled = at <= 0 && !v.error;
    ui.next.disabled = at >= takes.length - 1;
    ui.info.textContent = v.take ? describe(v, target.text) : "";
  }

  /** Changes when the card has to show another text. Typing in the result doesn't count. */
  function keyOf({ text, take }) {
    const edited = take && card.tab in take.edits;
    return text || edited ? `${card.tab}|${card.at}|${Boolean(take)}|${edited ? "edited" : text}` : "";
  }

  function describe({ take, text }, original) {
    if (card.tab === "fixed" && text === original) return "No mistakes found";
    return take.note ? `${take.note} ${take.engine} wrote this.` : take.engine;
  }

  function showText({ text = "", take }, original) {
    const parts = [];
    let at = 0;
    // Show what changed when only mistakes were fixed. In a rewrite everything changes.
    for (const r of card.tab === "fixed" && take ? FGDiff.changedRanges(original, text) : []) {
      const mark = document.createElement("mark");
      mark.textContent = text.slice(r.start, r.end);
      parts.push(text.slice(at, r.start), mark);
      at = r.end;
    }
    ui.result.replaceChildren(...parts, text.slice(at));
  }

  ui.result.addEventListener("input", () => {
    const v = card && view();
    if (!v || !v.take) return;
    v.take.edits[card.tab] = ui.result.innerText.replace(/\n$/, "");
    ui.result.dataset.key = keyOf(view());
  });

  for (const t of ui.tabs) {
    t.addEventListener("click", () => {
      if (!card || card.tab === t.dataset.tab) return;
      card.tab = t.dataset.tab;
      if (card.tab === "fixed") {
        if (!card.fix && !card.runs.fix) return ask("fix");
      } else chrome.storage.local.set({ version: card.tab }).catch(() => {});
      render();
    });
  }

  const shownText = () => {
    const v = view();
    return v.take ? v.text : "";
  };

  function askFor(options) {
    ask("rewrite", { ...options, current: shownText() });
    ui.ask.value = "";
  }

  for (const chip of ui.chips) chip.addEventListener("click", () => askFor({ preset: chip.dataset.preset }));

  ui.again.addEventListener("click", () => {
    const kind = kindOf(card.tab);
    if (kind === "fix") return ask("fix");
    const last = card.takes[card.at];
    const avoid = card.takes.slice(-2).flatMap((t) => Object.values(t.versions));
    ask("rewrite", last && !card.errors.rewrite ? { request: last.request, preset: last.preset, avoid } : {});
  });
  ui.prev.addEventListener("click", () => step(-1));
  ui.next.addEventListener("click", () => step(1));
  function step(by) {
    if (card.errors.rewrite) delete card.errors.rewrite; // back to what was there before
    else card.at = Math.max(0, Math.min(card.takes.length - 1, card.at + by));
    render();
  }

  ui.close.addEventListener("click", () => closeCard());
  ui.settings.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "openOptions" }).catch(() => {});
    closeCard();
  });
  ui.copy.addEventListener("click", async () => {
    const ok = await copyText(view().text);
    closeCard();
    toast(ok ? "Copied." : "Couldn't copy. Select the text in the card and press Ctrl+C.");
  });
  ui.replace.addEventListener("click", () => replace());

  async function replace() {
    const { target } = card;
    const { text } = view();
    closeCard(true);
    let ok = false;
    try {
      ok = await replaceTarget(target, text);
    } catch {
      ok = false;
    }
    if (!ok) {
      const copied = await copyText(text);
      toast(
        copied
          ? "This box didn't accept the change, so the new text was copied. Select your old message and press Ctrl+V."
          : "This box didn't accept the change. Open Rewrite again and use Copy.",
      );
    }
    if (current) refresh();
  }

  // -------------------------------------------------------------------------------------------
  // Keyboard. Handled before the page sees it, so typing in the card can't trigger the site's own
  // shortcuts, and Ctrl+Enter can't send the message.
  // -------------------------------------------------------------------------------------------

  window.addEventListener(
    "keydown",
    (e) => {
      const ours = e.target === ui.host;
      const take = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (cardOpen() && e.key === "Escape") {
        take();
        return closeCard();
      }
      if (cardOpen() && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        take();
        if (!ui.replace.hidden && !ui.replace.disabled) replace();
        return;
      }
      if (e.key === "Escape" && underlines.popupOpen) underlines.closePopup();
      if (!ours) return;
      if (e.key === "Enter" && !e.isComposing && ui.shadow.activeElement === ui.ask) {
        take();
        if (ui.ask.value.trim()) askFor({ request: ui.ask.value });
        return;
      }
      e.stopImmediatePropagation();
    },
    true,
  );
  for (const type of ["keyup", "keypress"]) {
    window.addEventListener(type, (e) => e.target === ui.host && e.stopImmediatePropagation(), true);
  }

  // -------------------------------------------------------------------------------------------

  let toastTimer = null;
  function toast(message) {
    ui.attach();
    ui.toast.textContent = message;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (ui.toast.hidden = true), 4500);
  }

  // Right-click menu and keyboard shortcut (sent by the background worker).
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "trigger") start(msg.source);
  });

  // The page may already have focus in a text box when we load.
  setCurrent(editableRoot(deepActiveElement()));
})();
