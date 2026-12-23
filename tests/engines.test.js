const test = require("node:test");
const assert = require("node:assert/strict");
const { ENGINES, EngineError, sseReader, geminiError, groqError, firstToAnswer, streamEngine } = require("../extension/lib/engines.js");

const [helium, groq, lite] = ENGINES;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const keys = { gemini: "g-key", groq: "q-key" };
const prompt = { system: "S", user: "U" };

/** Runs `fn` with fetch replaced by `reply(url, options)`, and returns the requests it got. */
async function withFetch(reply, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    return reply(url, options, calls.length);
  };
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = real;
  }
}
const sse = (...events) => new Response(events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\r\n\r\n`).join(""));
const gem = (text, extra = {}) => ({ candidates: [{ content: { parts: [{ text, ...extra }] } }] });

// ----- streaming -----

test("events split across chunks are put back together", () => {
  const got = [];
  const read = sseReader((d) => got.push(d));
  for (const chunk of ['data: {"a"', ":1}\r", "\n\r\nda", "ta: [DONE]\n", ": comment\n"]) read(chunk);
  assert.deepEqual(got, ['{"a":1}', "[DONE]"]);
});

test("Gemini: streams text, hides thoughts, sends key and thinking level", async () => {
  await withFetch(
    () => sse(gem("secret", { thought: true }), gem("Hi "), gem("there.")),
    async (calls) => {
      const seen = [];
      assert.equal(await streamEngine(helium, keys, prompt, undefined, (t) => seen.push(t)), "Hi there.");
      assert.deepEqual(seen, ["Hi ", "Hi there."]);
      assert.match(calls[0].url, /models\/gemini-helium:streamGenerateContent\?alt=sse$/);
      assert.equal(calls[0].headers["x-goog-api-key"], "g-key");
      assert.equal(calls[0].body.generationConfig.thinkingConfig.thinkingLevel, "minimal");
      await streamEngine(helium, keys, { ...prompt, more: true }, undefined, () => {});
      assert.equal(calls[1].body.generationConfig.thinkingConfig.thinkingLevel, "low");
    },
  );
});

test("Gemini: retries without a thinking level the model doesn't know", async () => {
  await withFetch(
    (_u, _o, n) =>
      n === 1
        ? new Response(JSON.stringify({ error: { message: "Thinking level MINIMAL is not supported" } }), { status: 400 })
        : sse(gem("ok")),
    async (calls) => {
      assert.equal(await streamEngine(helium, keys, prompt, undefined, () => {}), "ok");
      assert.equal(calls[1].body.generationConfig, undefined);
    },
  );
});

test("Gemini: a blocked message is reported as such", async () => {
  await withFetch(
    () => sse({ promptFeedback: { blockReason: "SAFETY" } }),
    () => assert.rejects(streamEngine(helium, keys, prompt, undefined, () => {}), { kind: "BLOCKED" }),
  );
});

test("Groq: streams text and sends the key as a bearer token", async () => {
  const part = (content) => ({ choices: [{ delta: { content } }] });
  await withFetch(
    () => sse(part("Hi"), part("!"), { choices: [{ delta: {}, finish_reason: "stop" }] }, "[DONE]"),
    async (calls) => {
      assert.equal(await streamEngine(groq, keys, prompt, undefined, () => {}), "Hi!");
      assert.equal(calls[0].headers.Authorization, "Bearer q-key");
      assert.equal(calls[0].body.model, "openai/gpt-oss-120b");
      assert.equal(calls[0].body.include_reasoning, false);
    },
  );
});

test("no connection is reported as such", async () => {
  await withFetch(
    () => {
      throw new TypeError("Failed to fetch");
    },
    () => assert.rejects(streamEngine(groq, keys, prompt, undefined, () => {}), { kind: "NETWORK" }),
  );
});

test("errors are recognised", () => {
  const google = (status, error) => geminiError(status, JSON.stringify({ error }));
  assert.equal(google(400, { message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] }).kind, "BAD_KEY");
  assert.equal(google(400, { message: "User location is not supported for the API use." }).kind, "REGION");
  assert.equal(google(503, {}).kind, "UNAVAILABLE");
  assert.equal(google(404, {}).kind, "UNAVAILABLE");
  const minute = google(429, { details: [{ violations: [{ quotaId: "GenerateRequestsPerMinutePerProject" }] }, { retryDelay: "34.5s" }] });
  assert.deepEqual([minute.kind, minute.daily, minute.retryMs], ["QUOTA", false, 34500]);
  assert.equal(google(429, { details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProject-FreeTier" }] }] }).daily, true);
  assert.equal(geminiError(500, "<html>").kind, "UNAVAILABLE");
  assert.equal(geminiError(429, '[{"error":{"message":"x"}}]').kind, "QUOTA");
  const q = groqError(429, '{"error":{"message":"Rate limit reached on requests per day (RPD)"}}', new Headers({ "retry-after": "120" }));
  assert.deepEqual([q.kind, q.daily, q.retryMs], ["QUOTA", true, 120000]);
  assert.equal(groqError(401, "{}").kind, "BAD_KEY");
});

// ----- choosing a model -----

/** Each engine's behaviour: [ms before text, text, ms until done] or an error to fail with. */
function fake(plan, log = []) {
  return async (engine, signal, onText) => {
    log.push(engine.id);
    signal.addEventListener("abort", () => log.push(`${engine.id} stopped`));
    const p = plan[engine.id];
    await wait(p.after || 0);
    if (signal.aborted) throw new DOMException("x", "AbortError");
    if (p.text) onText(p.text);
    if (p.then) await wait(p.then);
    if (signal.aborted) throw new DOMException("x", "AbortError");
    if (p.fail) throw new EngineError(p.fail, "failed");
    return p.text;
  };
}

test("a quick first model is the only one asked", async () => {
  const log = [];
  const r = await firstToAnswer(ENGINES, fake({ helium: { text: "H", then: 60 } }, log), { hedgeMs: 25 });
  assert.equal(r.engine, helium);
  assert.deepEqual(log.filter((x) => !x.includes("stopped")), ["helium"]);
});

test("a slow model gets company, and the first to write wins", async () => {
  const log = [];
  const shown = [];
  const plan = { helium: { after: 300, text: "H" }, groq: { text: "G", then: 20 } };
  const r = await firstToAnswer(ENGINES, fake(plan, log), { hedgeMs: 30, onText: (t) => shown.push(t) });
  assert.equal(r.value, "G");
  assert.ok(log.includes("helium stopped"));
  await wait(320);
  assert.deepEqual(shown, ["G"], "nothing from the loser is shown");
});

test("a slow first model still wins if it writes first", async () => {
  const r = await firstToAnswer(ENGINES, fake({ helium: { after: 60, text: "H" }, groq: { after: 400, text: "G" } }), { hedgeMs: 20 });
  assert.equal(r.engine, helium);
});

test("a failing model is replaced at once", async () => {
  const start = performance.now();
  const r = await firstToAnswer(ENGINES, fake({ helium: { fail: "QUOTA" }, groq: { text: "G" } }), { hedgeMs: 5000 });
  assert.equal(r.engine, groq);
  assert.deepEqual(r.failures.map((f) => [f.engine.id, f.error.kind]), [["helium", "QUOTA"]]);
  assert.ok(performance.now() - start < 1000);
});

test("a model that breaks off halfway is replaced", async () => {
  const r = await firstToAnswer(ENGINES, fake({ helium: { text: "Hal", then: 10, fail: "TIMEOUT" }, groq: { text: "G" } }), { hedgeMs: 5000 });
  assert.equal(r.value, "G");
});

test("a bad key rules out the other models that use it", async () => {
  const log = [];
  await assert.rejects(firstToAnswer([helium, lite], fake({ helium: { fail: "BAD_KEY" }, lite: { text: "L" } }, log)), (e) => {
    assert.deepEqual(e.failures.map((f) => f.error.kind), ["BAD_KEY"]);
    return true;
  });
  assert.ok(!log.includes("lite"));
});

test("all failures are reported, and closing the card stops everything", async () => {
  const all = { helium: { fail: "QUOTA" }, groq: { fail: "UNAVAILABLE" }, lite: { fail: "TIMEOUT" } };
  await assert.rejects(firstToAnswer(ENGINES, fake(all)), (e) => e.failures.length === 3);

  const log = [];
  const controller = new AbortController();
  const run = firstToAnswer(ENGINES, fake({ helium: { after: 200, text: "H" } }, log), { signal: controller.signal });
  await wait(20);
  controller.abort();
  await assert.rejects(run, { name: "AbortError" });
  assert.deepEqual(log, ["helium", "helium stopped"]);
});
