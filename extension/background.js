// Fix Grammar: background service worker.
// Asks the AI for rewrites, runs the offline checker for the red underlines, and passes the
// right-click menu and the keyboard shortcut on to the page.
import "./lib/prompts.js";
import "./lib/versions.js";
import "./lib/engines.js";
import "./lib/lints.js";
import { Dialect, LocalLinter, createBinaryModuleFromUrl } from "./vendor/harper/index.js";

const { FGPrompts, FGVersions, FGEngines, FGLints } = self;
const { ENGINES, EngineError } = FGEngines;

const DEFAULT_SETTINGS = { apiKey: "", groqKey: "", english: "US", ignoredWords: [] };

async function getSettings() {
  const s = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...s, keys: { gemini: s.apiKey.trim(), groq: s.groqKey.trim() } };
}

// ---------------------------------------------------------------------------------------------
// Rewriting
// ---------------------------------------------------------------------------------------------

/** Models that hit their free limit are skipped until then, so no time is lost asking them. */
async function getResting() {
  return (await chrome.storage.session.get({ resting: {} })).resting;
}

async function rest(engine, error) {
  const ms = error.daily ? 60 * 60 * 1000 : Math.min(Math.max(error.retryMs || 0, 15000), 10 * 60 * 1000);
  await chrome.storage.session.set({ resting: { ...(await getResting()), [engine.id]: { until: Date.now() + ms, daily: error.daily } } });
}

async function rewrite(msg, signal, onPartial) {
  const settings = await getSettings();
  const text = String(msg.text || "");
  const kind = msg.kind === "fix" ? "fix" : "rewrite";
  const request = FGPrompts.PRESETS[msg.preset] || String(msg.request || "");
  const avoid = Array.isArray(msg.avoid) ? msg.avoid.map(String).slice(-4) : [];

  const usable = ENGINES.filter((e) => settings.keys[e.provider]);
  if (!usable.length) {
    throw new EngineError("NO_KEY", "Add your free Gemini key in settings to use Rewrite. It takes about a minute.");
  }
  const resting = await getResting();
  const isResting = (e) => resting[e.id] && resting[e.id].until > Date.now();
  const rested = usable.filter((e) => !isResting(e));
  const engines = rested.length ? rested : usable;

  const ids = FGPrompts.versionOrder(kind, msg.first);
  const prompt = {
    system: FGPrompts.systemPrompt(kind, settings.english, msg.first),
    user: FGPrompts.userPrompt(text, { request, avoid, current: request ? String(msg.current || "") : "" }),
    more: avoid.length > 0,
  };

  let result;
  try {
    result = await FGEngines.firstToAnswer(
      engines,
      async (engine, stop, onText) => {
        try {
          const raw = await FGEngines.streamEngine(engine, settings.keys, prompt, stop, onText);
          const versions = FGVersions.finishVersions(text, raw, ids);
          if (!versions) throw new EngineError("OTHER", "sent an empty answer");
          return versions;
        } catch (e) {
          if (e.kind === "QUOTA") await rest(engine, e);
          throw e;
        }
      },
      {
        signal,
        onText: (raw, engine) =>
          onPartial({ versions: FGVersions.parseVersions(raw, ids), ready: FGVersions.readyVersions(raw, ids), engine: engine.label }),
      },
    );
  } catch (e) {
    if (!e.failures) throw e;
    throw new Error(explainFailure(e.failures, settings.keys));
  }

  return { versions: result.value, engine: result.engine.label, note: explainChoice(result, usable, resting) };
}

/** Why a simpler model answered. Empty when the best one did. */
function explainChoice({ engine, failures }, usable, resting) {
  if (engine === usable[0]) return "";
  const best = usable[0];
  const failure = failures.find((f) => f.engine === best);
  if (failure) return `${best.label} ${failure.error.message}.`;
  const r = resting[best.id];
  if (r && r.until > Date.now()) return `${best.label} has reached its free limit${r.daily ? " for today" : ""}.`;
  return `${best.label} was slow.`;
}

function explainFailure(failures, keys) {
  if (failures.length && failures.every((f) => f.error.kind === "NETWORK")) {
    return "Couldn't connect. Check your internet connection and try again.";
  }
  const lines = failures.map((f) => `${f.engine.label} ${f.error.message}.`);
  if (!keys.groq && failures.some((f) => f.error.kind === "QUOTA")) {
    lines.push("Add a free Groq key in settings to get 100 more rewrites a day.");
  }
  return lines.join("\n") || "Something went wrong. Try again.";
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "rewrite") return;
  const controller = new AbortController();
  let open = true;
  const send = (m) => open && port.postMessage(m);
  port.onDisconnect.addListener(() => {
    open = false;
    controller.abort();
  });
  port.onMessage.addListener((msg) => {
    rewrite(msg, controller.signal, (partial) => send({ type: "partial", ...partial }))
      .then((result) => send({ type: "done", ...result }))
      .catch((e) => send({ type: "error", error: e.message || "Something went wrong.", needsKey: e.kind === "NO_KEY" }));
  });
});

// ---------------------------------------------------------------------------------------------
// Settings page: checking keys and comparing the models
// ---------------------------------------------------------------------------------------------

async function testKey(provider, key) {
  const engine = ENGINES.filter((e) => e.provider === provider).pop(); // the lightest one
  const prompt = { system: "Reply with the single word OK.", user: "Say OK." };
  await chrome.storage.session.remove("resting");
  try {
    await FGEngines.streamEngine(engine, { [provider]: key }, prompt, undefined, () => {});
    return { ok: true };
  } catch (e) {
    if (e.kind === "QUOTA" || e.kind === "UNAVAILABLE") return { ok: true }; // the key is fine, the model is busy
    return { ok: false, error: `${provider === "groq" ? "Groq" : "Gemini"} ${e.message}.` };
  }
}

/** Sends the same message to every model and reports what each one wrote and how long it took. */
async function compareModels(text) {
  const settings = await getSettings();
  const ids = FGPrompts.versionOrder("rewrite", "natural");
  const prompt = { system: FGPrompts.systemPrompt("rewrite", settings.english, "natural"), user: FGPrompts.userPrompt(text) };
  const results = await Promise.all(
    ENGINES.map(async (engine) => {
      if (!settings.keys[engine.provider]) return { label: engine.label, error: "No key added." };
      const start = performance.now();
      let first = 0;
      try {
        const raw = await FGEngines.streamEngine(engine, settings.keys, prompt, undefined, () => (first = first || performance.now() - start));
        const versions = FGVersions.finishVersions(text, raw, ids) || {};
        return { label: engine.label, first, total: performance.now() - start, text: versions.natural || "" };
      } catch (e) {
        return { label: engine.label, error: `It ${e.message}.` };
      }
    }),
  );
  return { results };
}

// ---------------------------------------------------------------------------------------------
// Offline checker (Harper): finds mistakes for the red underlines. Nothing leaves the computer.
// ---------------------------------------------------------------------------------------------

const MAX_LINT_LENGTH = 10000;
let linterPromise = null;

function getLinter() {
  if (!linterPromise) {
    linterPromise = (async () => {
      const { english } = await getSettings();
      const linter = new LocalLinter({
        binary: createBinaryModuleFromUrl(chrome.runtime.getURL("vendor/harper/harper_wasm_slim_bg.wasm")),
        dialect: english === "UK" ? Dialect.British : Dialect.American,
      });
      await linter.setup();
      const config = await linter.getDefaultLintConfig();
      for (const rule of FGLints.RULES_OFF) if (rule in config) config[rule] = false;
      await linter.setLintConfig(config);
      return linter;
    })();
    linterPromise.catch(() => (linterPromise = null));
  }
  return linterPromise;
}

async function lint(text) {
  if (!text.trim() || text.length > MAX_LINT_LENGTH) return { lints: [] };
  const linter = await getLinter();
  if (!(await linter.isLikelyEnglish(text))) return { lints: [] }; // Banglish and other languages
  const found = (await linter.lint(text, { language: "plaintext" })).map((l) => {
    const span = l.span();
    const word = l.get_problem_text();
    const fixes = l.suggestions().map((s) => {
      const kind = s.kind(); // 0: replace, 1: remove, 2: insert after
      return kind === 1 ? "" : kind === 2 ? word + s.get_replacement_text() : s.get_replacement_text();
    });
    return { start: span.start, end: span.end, kind: l.lint_kind(), message: l.message(), fixes: [...new Set(fixes)].slice(0, 3) };
  });
  const { ignoredWords } = await getSettings();
  return { lints: FGLints.pickLints(text, found, new Set(ignoredWords.map((w) => w.toLowerCase()))) };
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.english) linterPromise = null; // reload with the other dictionary
});

// ---------------------------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const reply = (promise) => {
    promise
      .then((value) => sendResponse({ ok: true, ...value }))
      .catch((e) => sendResponse({ ok: false, error: e.message || "Something went wrong." }));
    return true; // keep the channel open for the async reply
  };
  switch (msg && msg.type) {
    case "lint":
      return reply(lint(String(msg.text || "")));
    case "testKey":
      return reply(testKey(msg.provider === "groq" ? "groq" : "gemini", String(msg.key || "").trim()));
    case "compareModels":
      return reply(compareModels(String(msg.text || "")));
    case "openOptions":
      chrome.runtime.openOptionsPage();
      return false;
    default:
      return false;
  }
});

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "fix-grammar",
      title: "Rewrite with Fix Grammar",
      contexts: ["selection", "editable"],
    });
  });
  // Version 2 can use a second free key, so show the settings once after updating from version 1.
  const fromVersion1 = details.reason === "update" && /^1\./.test(details.previousVersion || "");
  if (details.reason === "install" || fromVersion1) chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "fix-grammar" || !tab || tab.id == null) return;
  chrome.tabs
    .sendMessage(tab.id, { type: "trigger", source: "menu" }, { frameId: info.frameId || 0 })
    .catch(() => {});
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "fix-grammar" || !tab || tab.id == null) return;
  // Sent to every frame; only the frame that has keyboard focus responds.
  chrome.tabs.sendMessage(tab.id, { type: "trigger", source: "shortcut" }).catch(() => {});
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
