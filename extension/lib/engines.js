// The free AI models, and the logic that picks one and streams its answer.
(function (root) {
  /**
   * Tried in order. All of them are free:
   *  1. Gemini Helium: the best writer. Google doesn't publish its free daily limit.
   *  2. GPT-OSS 120B on Groq: very fast, 100 requests a day. Needs its own free key.
   *  3. Gemini Flash-Lite: simpler, but works with the same key as Helium.
   * `think` is the thinking level; `thinkMore` is used when the user asks for another version.
   */
  const ENGINES = [
    { id: "helium", provider: "gemini", model: "gemini-helium", label: "Gemini Helium", think: "minimal", thinkMore: "low" },
    { id: "groq", provider: "groq", model: "openai/gpt-oss-120b", label: "Groq GPT-OSS", think: "low", thinkMore: "medium" },
    { id: "lite", provider: "gemini", model: "gemini-flash-lite-latest", label: "Gemini Flash-Lite", think: "minimal", thinkMore: "low" },
  ];

  const HEDGE_MS = 5000; // no text after this long: start the next model as well
  const FIRST_TEXT_MS = 20000; // give up on a model that hasn't written anything
  const STALL_MS = 10000; // give up on a model that stops halfway

  class EngineError extends Error {
    /** kind: BAD_KEY | REGION | QUOTA | UNAVAILABLE | BLOCKED | TIMEOUT | NETWORK | OTHER */
    constructor(kind, message, extra = {}) {
      super(message);
      this.kind = kind;
      Object.assign(this, extra); // httpCode, serverMessage, daily, retryMs
    }
  }

  // -------------------------------------------------------------------------------------------
  // Reading a streamed reply
  // -------------------------------------------------------------------------------------------

  /** Turns chunks of a server-sent-events body into the JSON strings after "data:". */
  function sseReader(onData) {
    let buffer = "";
    return (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) if (line.startsWith("data:")) onData(line.slice(5).trim());
    };
  }

  /** POSTs and streams the reply. Calls onData for each event; throws EngineError. */
  async function postStream(url, headers, body, signal, toError, onData) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (signal) {
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop);
    }
    let timedOut = false;
    let timer = null;
    const watch = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, ms);
    };
    watch(FIRST_TEXT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw toError(res.status, await res.text(), res.headers);
      const read = sseReader((data) => {
        if (onData(data)) watch(STALL_MS); // only real text counts as progress
      });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        read(value);
      }
      read("\n"); // flush a last line without a newline
    } catch (e) {
      if (e instanceof EngineError) throw e;
      if (timedOut) throw new EngineError("TIMEOUT", "took too long to answer");
      if (e && e.name === "AbortError") throw e;
      throw new EngineError("NETWORK", "couldn't be reached");
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", stop);
      stop();
    }
  }

  function parseJson(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Gemini
  // -------------------------------------------------------------------------------------------

  async function streamGemini(engine, key, prompt, signal, onText) {
    try {
      return await geminiRequest(engine, key, prompt, signal, onText, prompt.more ? engine.thinkMore : engine.think);
    } catch (e) {
      // A future model may not know this thinking level. Its own default still works.
      if (e.httpCode === 400 && /thinking/i.test(e.serverMessage)) {
        return geminiRequest(engine, key, prompt, signal, onText, null);
      }
      throw e;
    }
  }

  async function geminiRequest(engine, key, prompt, signal, onText, thinkingLevel) {
    const body = {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
    };
    if (thinkingLevel) body.generationConfig = { thinkingConfig: { thinkingLevel } };

    let full = "";
    let finish = "";
    let blocked = "";
    await postStream(
      `https://generativelanguage.googleapis.com/v1beta/models/${engine.model}:streamGenerateContent?alt=sse`,
      { "x-goog-api-key": key },
      body,
      signal,
      geminiError,
      (data) => {
        const json = parseJson(data);
        if (!json) return false;
        if (json.error) throw geminiError(json.error.code || 500, data);
        if (json.promptFeedback && json.promptFeedback.blockReason) blocked = json.promptFeedback.blockReason;
        const candidate = (json.candidates && json.candidates[0]) || {};
        if (candidate.finishReason) finish = candidate.finishReason;
        const text = ((candidate.content && candidate.content.parts) || [])
          .filter((p) => !p.thought) // skip the model's internal reasoning
          .map((p) => p.text || "")
          .join("");
        if (!text) return false;
        full += text;
        onText(full);
        return true;
      },
    );
    if (blocked || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(finish)) {
      throw new EngineError("BLOCKED", "declined this text");
    }
    if (finish === "MAX_TOKENS") throw new EngineError("OTHER", "couldn't finish, because the text is too long");
    return full;
  }

  function geminiError(status, text) {
    let err = parseJson(text) || {};
    if (Array.isArray(err)) err = err[0] || {};
    err = err.error || {};
    const message = err.message || "";
    const details = Array.isArray(err.details) ? err.details : [];
    const raw = JSON.stringify(details);
    const extra = { httpCode: status, serverMessage: message };

    if (raw.includes("API_KEY_INVALID") || (status === 400 && /API key/i.test(message))) {
      return new EngineError("BAD_KEY", "says the API key isn't valid", extra);
    }
    if (/location is not supported/i.test(message)) {
      return new EngineError("REGION", "isn't available in your country", extra);
    }
    if (status === 401 || status === 403) return new EngineError("BAD_KEY", "refused the API key", extra);
    if (status === 429) {
      const retry = raw.match(/"retryDelay":"([\d.]+)s"/);
      return quotaError(/PerDay/i.test(raw), retry ? Number(retry[1]) * 1000 : 0, extra);
    }
    return otherError(status, message, extra);
  }

  // -------------------------------------------------------------------------------------------
  // Groq (OpenAI-style API)
  // -------------------------------------------------------------------------------------------

  async function streamGroq(engine, key, prompt, signal, onText) {
    let full = "";
    let finish = "";
    await postStream(
      "https://api.groq.com/openai/v1/chat/completions",
      { Authorization: `Bearer ${key}` },
      {
        model: engine.model,
        stream: true,
        reasoning_effort: prompt.more ? engine.thinkMore : engine.think,
        include_reasoning: false,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      },
      signal,
      groqError,
      (data) => {
        const json = data === "[DONE]" ? null : parseJson(data);
        if (!json) return false;
        if (json.error) throw groqError(json.error.status_code || 500, data);
        const choice = (json.choices && json.choices[0]) || {};
        if (choice.finish_reason) finish = choice.finish_reason;
        const text = (choice.delta && choice.delta.content) || "";
        if (!text) return false;
        full += text;
        onText(full);
        return true;
      },
    );
    if (finish === "length") throw new EngineError("OTHER", "couldn't finish, because the text is too long");
    return full;
  }

  function groqError(status, text, headers) {
    const message = ((parseJson(text) || {}).error || {}).message || "";
    const extra = { httpCode: status, serverMessage: message };
    if (status === 401 || status === 403) return new EngineError("BAD_KEY", "refused the API key", extra);
    if (status === 429) {
      const wait = Number(headers && headers.get("retry-after")) || 0;
      return quotaError(/per day|\bRPD\b|\bTPD\b/i.test(message), wait * 1000, extra);
    }
    return otherError(status, message, extra);
  }

  function quotaError(daily, retryMs, extra) {
    const message = daily ? "has reached its free limit for today" : "has reached its free limit for the moment";
    return new EngineError("QUOTA", message, { ...extra, daily, retryMs });
  }

  function otherError(status, message, extra) {
    if (status === 404) return new EngineError("UNAVAILABLE", "isn't available any more", extra);
    if (status >= 500) return new EngineError("UNAVAILABLE", "is busy right now", extra);
    return new EngineError("OTHER", `gave error ${status}${message ? `: ${message.slice(0, 160)}` : ""}`, extra);
  }

  // -------------------------------------------------------------------------------------------
  // Choosing a model
  // -------------------------------------------------------------------------------------------

  /**
   * Runs `attempt(engine, signal, onText)` for the first engine. If it fails, or hasn't written
   * anything after `hedgeMs`, the next engine starts too. The first one that writes text wins
   * and the others are stopped. If the winner breaks off, the remaining engines are tried.
   * Resolves to { engine, value, failures }; rejects with an Error that carries `failures`.
   */
  function firstToAnswer(engines, attempt, { hedgeMs = HEDGE_MS, signal, onText = () => {} } = {}) {
    return new Promise((resolve, reject) => {
      const waiting = [...engines];
      const running = new Map(); // engine -> AbortController
      const failures = []; // { engine, error }
      const deadProviders = new Set();
      let winner = null;
      let settled = false;
      let hedge = null;

      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(hedge);
        if (signal) signal.removeEventListener("abort", onAbort);
        for (const c of running.values()) c.abort();
        fn(value);
      };
      const onAbort = () => finish(reject, new DOMException("Stopped", "AbortError"));

      const launch = () => {
        clearTimeout(hedge);
        if (settled || winner) return;
        const engine = waiting.shift();
        if (!engine) {
          if (!running.size) finish(reject, Object.assign(new Error("No model answered."), { failures }));
          return;
        }
        if (deadProviders.has(engine.provider)) return launch();

        const controller = new AbortController();
        running.set(engine, controller);
        if (waiting.length) hedge = setTimeout(launch, hedgeMs);

        attempt(engine, controller.signal, (text) => {
          if (settled || (winner && winner !== engine)) return;
          if (!winner) {
            winner = engine;
            clearTimeout(hedge);
            for (const [other, c] of running) if (other !== engine) c.abort();
          }
          onText(text, engine);
        }).then(
          (value) => {
            if (!winner || winner === engine) finish(resolve, { engine, value, failures });
          },
          (error) => {
            running.delete(engine);
            if (settled || controller.signal.aborted) return; // stopped because another one won
            failures.push({ engine, error });
            if (error.kind === "BAD_KEY" || error.kind === "REGION") deadProviders.add(engine.provider);
            winner = null;
            launch();
          },
        );
      };

      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort);
      }
      launch();
    });
  }

  function streamEngine(engine, keys, prompt, signal, onText) {
    const run = engine.provider === "groq" ? streamGroq : streamGemini;
    return run(engine, keys[engine.provider], prompt, signal, onText);
  }

  const api = { ENGINES, EngineError, sseReader, geminiError, groqError, firstToAnswer, streamEngine };
  root.FGEngines = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
