// Fix Grammar: background service worker.
// Talks to the grammar engines and routes the right-click menu and keyboard shortcut to the page.
importScripts("lib/prompts.js", "lib/cleaner.js", "lib/replacements.js");

/**
 * Engines, tried in order:
 *  1. Gemini Flash-Lite (latest), minimal thinking: fast, very good at proofreading.
 *  2. Gemini Flash (latest), low thinking: smarter but slower, used if Lite fails.
 *  3. LanguageTool: no key needed, fixes mistakes only.
 * The "-latest" names always point at Google's current model, so nothing breaks when Google
 * retires older versions.
 */
const MODELS = [
  { id: "gemini-flash-lite-latest", label: "Flash-Lite", thinkingLevel: "minimal", timeoutMs: 25000 },
  { id: "gemini-flash-latest", label: "Flash", thinkingLevel: "low", timeoutMs: 45000 },
];

const DEFAULT_SETTINGS = { apiKey: "", english: "US", mode: "FIX", showButton: true };
const modelsWithoutThinkingLevel = new Set();

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored, apiKey: (stored.apiKey || "").trim() };
}

class EngineError extends Error {
  constructor(kind, message, httpCode = 0, serverMessage = "") {
    super(message);
    this.kind = kind; // BAD_KEY | QUOTA | UNAVAILABLE | BLOCKED | REGION | TIMEOUT | NETWORK | OTHER
    this.httpCode = httpCode;
    this.serverMessage = serverMessage;
  }
}

async function postJson(url, body, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    if (e.name === "AbortError") throw new EngineError("TIMEOUT", "took too long to answer.");
    throw new EngineError("NETWORK", "couldn't be reached. Check your internet connection.");
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------------------------

async function geminiGenerate(apiKey, model, system, user) {
  if (model.thinkingLevel && !modelsWithoutThinkingLevel.has(model.id)) {
    try {
      return await geminiRequest(apiKey, model, system, user, model.thinkingLevel);
    } catch (e) {
      const rejectedSetting = e.httpCode === 400 && /thinking/i.test(e.serverMessage);
      if (!rejectedSetting) throw e;
      modelsWithoutThinkingLevel.add(model.id);
    }
  }
  return geminiRequest(apiKey, model, system, user, null);
}

async function geminiRequest(apiKey, model, system, user, thinkingLevel) {
  const request = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
  };
  if (thinkingLevel) request.generationConfig = { thinkingConfig: { thinkingLevel } };

  const res = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${model.id}:generateContent`,
    JSON.stringify(request),
    { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    model.timeoutMs,
  );
  if (res.status !== 200) throw geminiError(res);

  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new EngineError("OTHER", "sent an unreadable answer.");
  }
  const block = json.promptFeedback && json.promptFeedback.blockReason;
  if (block) throw new EngineError("BLOCKED", `declined this text (${block}).`);

  const candidate = json.candidates && json.candidates[0];
  if (!candidate) throw new EngineError("OTHER", "returned no answer.");
  const finish = candidate.finishReason || "";
  const parts = (candidate.content && candidate.content.parts) || [];
  const text = parts
    .filter((p) => !p.thought) // skip the model's internal reasoning
    .map((p) => p.text || "")
    .join("");

  if (finish === "MAX_TOKENS") throw new EngineError("OTHER", "couldn't finish (text too long).");
  if (!text.trim()) {
    const blocked = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(finish);
    throw new EngineError(blocked ? "BLOCKED" : "OTHER", `returned an empty answer${finish ? ` (${finish})` : ""}.`);
  }
  return text;
}

function geminiError(res) {
  let message = "";
  let details = "";
  try {
    const err = JSON.parse(res.text).error || {};
    message = err.message || "";
    details = JSON.stringify(err.details || "");
  } catch {
    /* not JSON */
  }
  const code = res.status;
  let kind;
  let text;
  if (details.includes("API_KEY_INVALID") || /API key not valid/i.test(message) || (code === 400 && /API key/i.test(message))) {
    [kind, text] = ["BAD_KEY", "says your API key isn't valid."];
  } else if (/location is not supported/i.test(message)) {
    [kind, text] = ["REGION", "isn't available in your country."];
  } else if (code === 401 || code === 403) {
    [kind, text] = ["BAD_KEY", `refused the API key (error ${code}).`];
  } else if (code === 429) {
    [kind, text] = ["QUOTA", "free limit is used up for now."];
  } else if (code === 404) {
    [kind, text] = ["UNAVAILABLE", "model isn't available."];
  } else if (code >= 500) {
    [kind, text] = ["UNAVAILABLE", "is busy right now."];
  } else {
    [kind, text] = ["OTHER", `error ${code}${message ? ": " + message.slice(0, 160) : ""}`];
  }
  return new EngineError(kind, text, code, message);
}

// ---------------------------------------------------------------------------------------------
// LanguageTool (backup, no key)
// ---------------------------------------------------------------------------------------------

async function languageToolCorrect(text, english) {
  if (new TextEncoder().encode(text).length > 19000) {
    throw new EngineError("OTHER", "can't handle text this long.");
  }
  const lang = (FGPrompts.ENGLISH[english] || FGPrompts.ENGLISH.US).languageTool;
  const body = new URLSearchParams({ text, language: lang }).toString();
  const res = await postJson(
    "https://api.languagetool.org/v2/check",
    body,
    { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    30000,
  );
  if (res.status === 429) throw new EngineError("QUOTA", "is busy. Try again in a minute.");
  if (res.status !== 200) throw new EngineError("OTHER", `failed (error ${res.status}).`);

  const matches = JSON.parse(res.text).matches || [];
  const fixes = [];
  for (const m of matches) {
    const replacement = m.replacements && m.replacements[0] && m.replacements[0].value;
    if (replacement == null) continue;
    const original = text.slice(m.offset, m.offset + m.length);
    // Capitalised "misspellings" are usually names (clients, companies, places): leave them.
    const issueType = (m.rule && m.rule.issueType) || "";
    if (issueType === "misspelling" && /^\p{Lu}/u.test(original)) continue;
    fixes.push({ offset: m.offset, length: m.length, replacement });
  }
  return FGReplacements.applyFixes(text, fixes);
}

// ---------------------------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------------------------

async function correct(text, mode) {
  const settings = await getSettings();
  let problem = null;

  if (!settings.apiKey) {
    problem = "No Gemini key is set, so the basic checker was used. Add your free key in Fix Grammar settings for much better results.";
  } else {
    const system = FGPrompts.systemPrompt(mode, settings.english);
    const user = FGPrompts.userPrompt(text);
    for (const model of MODELS) {
      try {
        const cleaned = FGCleaner.cleanOutput(text, await geminiGenerate(settings.apiKey, model, system, user));
        if (cleaned.trim()) return { text: cleaned, engine: `Gemini ${model.label}` };
        problem = "Gemini returned an empty answer.";
      } catch (e) {
        problem = `Gemini ${e.message}`;
        if (e.kind === "NETWORK") throw new Error("No internet connection.");
        // Another model won't help with a bad key, an unsupported region or blocked content.
        if (["BAD_KEY", "REGION", "BLOCKED"].includes(e.kind)) break;
      }
    }
  }

  try {
    const fixed = await languageToolCorrect(text, settings.english);
    const note =
      `${problem} Used the basic checker instead` +
      (mode === "PROFESSIONAL" ? " — it fixes mistakes but can't rewrite." : ".");
    return { text: fixed, engine: "LanguageTool", note };
  } catch (e) {
    throw new Error([problem, `The backup checker ${e.message || "failed."}`].filter(Boolean).join(" "));
  }
}

async function testKey(apiKey) {
  try {
    await geminiGenerate(apiKey, MODELS[0], "Reply with the single word OK.", "Say OK.");
    return { ok: true };
  } catch (e) {
    if (e.kind === "QUOTA" || e.kind === "UNAVAILABLE") return { ok: true }; // key fine, Google busy
    return { ok: false, error: `Gemini ${e.message}` };
  }
}

async function speedTest() {
  const settings = await getSettings();
  const sample =
    "hi john, i has send you the invoice yesterday. please let me know if their is any issue, i will happy to help.";
  const system = FGPrompts.systemPrompt("PROFESSIONAL", settings.english);
  const user = FGPrompts.userPrompt(sample);
  const lines = [];
  const time = async (name, fn) => {
    const start = performance.now();
    try {
      await fn();
      lines.push(`✓ ${name}: ${((performance.now() - start) / 1000).toFixed(1)}s`);
    } catch (e) {
      lines.push(`✗ ${name}: ${e.message} (${((performance.now() - start) / 1000).toFixed(1)}s)`);
    }
  };
  for (const model of MODELS) {
    if (!settings.apiKey) {
      lines.push(`✗ Gemini ${model.label}: no API key set`);
      continue;
    }
    await time(`Gemini ${model.label}`, () => geminiGenerate(settings.apiKey, model, system, user));
  }
  await time("LanguageTool (backup)", () => languageToolCorrect(sample, settings.english));
  return lines;
}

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
    case "correct":
      return reply(correct(String(msg.text || ""), msg.mode === "PROFESSIONAL" ? "PROFESSIONAL" : "FIX"));
    case "testKey":
      return reply(testKey(String(msg.apiKey || "").trim()));
    case "speedTest":
      return reply(speedTest().then((lines) => ({ lines })));
    case "openOptions":
      chrome.runtime.openOptionsPage();
      return false;
    default:
      return false;
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "fix-grammar",
      title: "Fix Grammar",
      contexts: ["selection", "editable"],
    });
  });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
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
