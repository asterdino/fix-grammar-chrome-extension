// Everything Fix Grammar draws on a page: the bar above the text box, the rewrite card, the
// one-word fix popup and the message at the bottom. It lives in a closed shadow root, so page
// styles can't break it and ours can't leak out.
(function (root) {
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
    [hidden] { display: none !important; }
    .root {
      --blue: #2A3BFF; --blue-text: #2A3BFF; --bg: #ffffff; --fg: #15171f; --muted: #5b6070;
      --line: #dcdfe9; --soft: #f1f2f8; --mark: rgba(42, 59, 255, .16); --red: #c62a2f; --red-soft: #fdeceb;
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--fg);
    }
    @media (prefers-color-scheme: dark) {
      .root {
        --blue-text: #9aa3ff; --bg: #1d1f27; --fg: #eef0f6; --muted: #a3a8b8; --line: #3a3e4d; --soft: #2a2d3a;
        --mark: rgba(140, 150, 255, .28); --red: #ff8f8a; --red-soft: #45262a;
      }
    }
    button { font: inherit; color: inherit; margin: 0; border: 0; background: none; cursor: pointer; }
    button:focus-visible, .ask:focus-visible { outline: 2px solid var(--blue-text); outline-offset: 1px; }

    .bar, .pop, .card, .toast { position: fixed; z-index: 3; }
    .bar, .pop, .card {
      background: var(--bg); color: var(--fg); border: 1px solid var(--line);
      box-shadow: 0 1px 3px rgba(0, 0, 0, .12), 0 4px 14px rgba(0, 0, 0, .1);
    }

    .bar { display: flex; align-items: center; height: 28px; padding: 2px; gap: 2px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
    .bar button { height: 22px; border-radius: 6px; padding: 0 7px; display: flex; align-items: center; gap: 6px; font-weight: 600; }
    .bar button:hover { background: var(--soft); }
    .bar .count { background: var(--red-soft); color: var(--red); min-width: 22px; justify-content: center; }
    .bar .count:hover { background: var(--red-soft); filter: brightness(.96); }
    .bar svg { width: 18px; height: 18px; color: var(--blue-text); }
    .bar kbd { font: inherit; font-weight: 400; color: var(--muted); }
    .bar.narrow kbd { display: none; }

    .mirror { position: fixed; z-index: 1; overflow: hidden; pointer-events: none; }
    .mirror > div { color: transparent; border: 0; margin: 0; transform-origin: 0 0; }
    .mirror span { text-decoration: underline 2px #e5484d; text-decoration-skip-ink: none; }

    .pop { z-index: 4; border-radius: 10px; padding: 6px; max-width: min(340px, calc(100vw - 16px)); }
    .fixes { display: flex; flex-wrap: wrap; gap: 4px; }
    .fixes button { background: var(--blue); color: #fff; font-weight: 600; border-radius: 7px; padding: 4px 11px; }
    .fixes button + button { background: var(--soft); color: var(--fg); }
    .fixes button:hover { filter: brightness(1.08); }
    .why { display: flex; align-items: flex-end; gap: 10px; padding: 5px 4px 1px; font-size: 12.5px; color: var(--muted); }
    .why span { flex: 1; }
    .why button { color: var(--muted); text-decoration: underline; text-underline-offset: 2px; padding: 0; }
    .why button:hover { color: var(--fg); }

    .card { width: min(460px, calc(100vw - 24px)); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }
    .head { display: flex; align-items: center; gap: 4px; flex: none; }
    .tab { padding: 5px 11px; border-radius: 8px; font-weight: 600; color: var(--muted); }
    .tab:hover { background: var(--soft); }
    .tab[aria-selected="true"] { background: var(--soft); color: var(--blue-text); }
    .x { margin-left: auto; width: 28px; height: 28px; border-radius: 8px; color: var(--muted); font-size: 20px; line-height: 1; }
    .x:hover { background: var(--soft); color: var(--fg); }

    .body { flex: 0 1 auto; min-height: 56px; overflow: auto; }
    .result { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15.5px; line-height: 1.6; padding: 2px 4px; border-radius: 6px; outline: none; }
    .result:focus { box-shadow: inset 0 0 0 1px var(--line); }
    .result mark { background: var(--mark); color: inherit; border-radius: 3px; }
    .result.writing::after { content: ""; display: inline-block; width: 2px; height: 1em; margin-left: 2px; vertical-align: -2px; background: var(--blue-text); animation: blink 1s steps(2) infinite; }
    @keyframes blink { 50% { opacity: 0; } }
    .wait { display: flex; align-items: center; gap: 10px; color: var(--muted); padding: 14px 4px; }
    .spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line); border-top-color: var(--blue-text); animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spin, .result.writing::after { animation: none; } }
    .error { color: var(--red); white-space: pre-line; padding: 6px 4px; }

    .askRow { display: flex; gap: 6px; flex: none; }
    .ask {
      flex: 1; min-width: 0; font: inherit; font-size: 13.5px; color: var(--fg); background: var(--bg);
      border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px;
    }
    .ask::placeholder { color: var(--muted); opacity: 1; }
    .chip { border: 1px solid var(--line); border-radius: 8px; padding: 5px 10px; font-size: 13px; font-weight: 550; }
    .chip:hover { background: var(--soft); }

    .foot { display: flex; align-items: center; gap: 6px; flex: none; }
    .info { flex: 1; min-width: 0; color: var(--muted); font-size: 12.5px; line-height: 1.35; }
    .nav { display: flex; align-items: center; color: var(--muted); font-size: 12.5px; font-variant-numeric: tabular-nums; }
    .nav button { width: 24px; height: 28px; border-radius: 6px; font-size: 16px; line-height: 1; }
    .nav button:hover:not(:disabled) { background: var(--soft); }
    .act { border-radius: 8px; padding: 6px 11px; font-weight: 600; color: var(--blue-text); white-space: nowrap; }
    .act:hover:not(:disabled) { background: var(--soft); }
    .act.primary { background: var(--blue); color: #fff; padding: 6px 15px; }
    .act.primary:hover:not(:disabled) { background: var(--blue); filter: brightness(1.12); }
    button:disabled { opacity: .45; cursor: default; }

    .toast {
      left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 5; background: #15171f; color: #fff;
      padding: 10px 16px; border-radius: 10px; font-size: 13.5px; max-width: calc(100vw - 32px);
      box-shadow: 0 6px 24px rgba(0, 0, 0, .3);
    }
  `;

  const HTML = `
    <div class="root">
      <div class="mirror" hidden aria-hidden="true"><div></div></div>
      <div class="bar" role="toolbar" aria-label="Fix Grammar" hidden>
        <button class="count" type="button" title="Show the next mistake" hidden></button>
        <button class="open" type="button" title="Rewrite this message">${GLYPH}<span>Rewrite</span><kbd>Alt+G</kbd></button>
      </div>
      <div class="pop" role="dialog" aria-label="Fix this mistake" hidden>
        <div class="fixes"></div>
        <div class="why"><span></span><button class="ignore" type="button">Ignore</button></div>
      </div>
      <div class="card" role="dialog" aria-label="Rewrite" hidden>
        <div class="head">
          <div role="tablist" aria-label="Version">
            <button class="tab" type="button" role="tab" data-tab="natural">Natural</button>
            <button class="tab" type="button" role="tab" data-tab="professional">Professional</button>
            <button class="tab" type="button" role="tab" data-tab="fixed">Fix only</button>
          </div>
          <button class="x" type="button" aria-label="Close">×</button>
        </div>
        <div class="body">
          <div class="wait" hidden><div class="spin"></div><span></span></div>
          <div class="result" role="textbox" aria-multiline="true" aria-label="Result, editable" spellcheck="false" hidden></div>
          <div class="error" role="alert" hidden></div>
        </div>
        <div class="askRow">
          <input class="ask" type="text" aria-label="How should it sound?" placeholder="How should it sound? e.g. softer" autocomplete="off" spellcheck="false">
          <button class="chip" type="button" data-preset="SHORTER">Shorter</button>
          <button class="chip" type="button" data-preset="FRIENDLIER">Friendlier</button>
        </div>
        <div class="foot">
          <span class="info"></span>
          <span class="nav" hidden><button class="prev" type="button" aria-label="Previous version">‹</button><span></span><button class="next" type="button" aria-label="Next version">›</button></span>
          <button class="act primary settings" type="button" hidden>Open settings</button>
          <button class="act copy" type="button">Copy</button>
          <button class="act again" type="button">Another version</button>
          <button class="act primary replace" type="button" title="Ctrl+Enter">Replace</button>
        </div>
      </div>
      <div class="toast" role="status" hidden></div>
    </div>`;

  function create() {
    const host = document.createElement("fix-grammar-ui");
    host.style.cssText =
      "all: initial !important; position: fixed !important; top: 0 !important; left: 0 !important; " +
      "width: 0 !important; height: 0 !important; z-index: 2147483647 !important;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>${CSS}</style>${HTML}`;

    // Keep the page's focus and text selection when our buttons are pressed.
    for (const b of shadow.querySelectorAll("button")) b.addEventListener("mousedown", (e) => e.preventDefault());

    // Don't let the page react to what happens in here (keyboard shortcuts are handled in content.js).
    const inside = [
      ..."beforeinput input change paste copy cut compositionstart compositionupdate compositionend".split(" "),
      ..."pointerdown pointerup mousedown mouseup click dblclick contextmenu wheel".split(" "),
    ];
    for (const type of inside) shadow.addEventListener(type, (e) => e.stopPropagation(), { passive: true });

    const $ = (sel) => shadow.querySelector(sel);
    return {
      host,
      shadow,
      mirror: $(".mirror"),
      bar: $(".bar"),
      count: $(".count"),
      open: $(".open"),
      pop: $(".pop"),
      fixes: $(".fixes"),
      why: $(".why span"),
      ignore: $(".ignore"),
      card: $(".card"),
      tabs: [...shadow.querySelectorAll(".tab")],
      close: $(".x"),
      body: $(".body"),
      wait: $(".wait"),
      waitText: $(".wait span"),
      result: $(".result"),
      error: $(".error"),
      askRow: $(".askRow"),
      ask: $(".ask"),
      chips: [...shadow.querySelectorAll(".chip")],
      info: $(".info"),
      nav: $(".nav"),
      navText: $(".nav span"),
      prev: $(".prev"),
      next: $(".next"),
      settings: $(".settings"),
      copy: $(".copy"),
      again: $(".again"),
      replace: $(".replace"),
      toast: $(".toast"),
      attach() {
        if (!host.isConnected) (document.documentElement || document.body).appendChild(host);
      },
    };
  }

  root.FGUI = { create };
})(typeof self !== "undefined" ? self : globalThis);
