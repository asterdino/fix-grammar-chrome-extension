const test = require("node:test");
const assert = require("node:assert/strict");
const { tokenize, changedRanges } = require("../extension/lib/textdiff.js");
const { parseVersions, readyVersions, finishVersions } = require("../extension/lib/versions.js");
const { pickLints, shiftLints } = require("../extension/lib/lints.js");
const { PRESETS, systemPrompt, userPrompt, versionOrder } = require("../extension/lib/prompts.js");

const changed = (a, b) => changedRanges(a, b).map((r) => b.slice(r.start, r.end));

// ----- textdiff -----

test("tokenize keeps every character", () => {
  for (const s of [
    "Hello, world!  How's it going?\n\nThanks — Sam 😊",
    "price: $1,200.50 (incl. VAT) @john #tag https://x.y/z?a=1",
    "",
    "   ",
  ]) {
    assert.equal(tokenize(s).join(""), s);
  }
});

test("identical text has no changes", () => {
  assert.deepEqual(changedRanges("All good here.", "All good here."), []);
});

test("neighbouring changes merge into one highlight", () => {
  assert.deepEqual(changed("i has a apple", "I have an apple"), ["I have an"]);
});

test("separate changes stay separate", () => {
  assert.deepEqual(
    changed(
      "i has send you the invoice, let me know if their is any issue.",
      "I sent you the invoice, let me know if there is any issue.",
    ),
    ["I sent", "there"],
  );
});

test("changes on different lines are not merged", () => {
  assert.deepEqual(changed("a\nb", "X\nY"), ["X", "Y"]);
});

test("punctuation-only change is highlighted", () => {
  assert.deepEqual(changed("Thanks", "Thanks."), ["."]);
});

test("pure deletion highlights nothing", () => {
  assert.deepEqual(changedRanges("This is is fine", "This is fine"), []);
});

// ----- versions -----

const BOTH = ["natural", "professional"];

test("versions can be read while the reply is still arriving", () => {
  const raw = "<natural>Hi there!</natural>\n<professional>Hello, I</professional>";
  assert.deepEqual(parseVersions("", BOTH), {});
  assert.deepEqual(parseVersions("<natu", BOTH), {});
  assert.deepEqual(parseVersions("<natural>Hi th", BOTH), { natural: "Hi th" });
  assert.deepEqual(parseVersions("<natural>Hi there!</nat", BOTH), { natural: "Hi there!" }, "hides a half-written tag");
  assert.deepEqual(parseVersions(raw, BOTH), { natural: "Hi there!", professional: "Hello, I" });
  assert.deepEqual(readyVersions("<natural>Hi there!</natural>\n<professional>Hel", BOTH), ["natural"]);
  // Every prefix shows only text that is really part of the message.
  for (let i = 0; i <= raw.length; i++) {
    for (const [id, text] of Object.entries(parseVersions(raw.slice(0, i), BOTH))) {
      assert.ok({ natural: "Hi there!", professional: "Hello, I" }[id].startsWith(text), `${id} at ${i}: ${text}`);
    }
  }
});

test("a missing closing tag doesn't mix up the versions", () => {
  assert.deepEqual(parseVersions("<professional>Hello.\n<natural>Hi.</natural>", BOTH), { natural: "Hi.", professional: "Hello." });
});

test("a < in the message itself is kept", () => {
  assert.deepEqual(parseVersions("<natural>5 < 6 and a <b", BOTH).natural, "5 < 6 and a");
  assert.deepEqual(parseVersions("<natural>5 < 6 and a <b> tag</natural>", BOTH).natural, "5 < 6 and a <b> tag");
});

test("finished versions are tidied up", () => {
  assert.deepEqual(finishVersions("hi", '<natural>\n"Hello."\n</natural><professional>```\nGood day.\n```</professional>', BOTH), {
    natural: "Hello.",
    professional: "Good day.",
  });
  assert.deepEqual(finishVersions("“hi”", "<fixed>“Hi.”</fixed>", ["fixed"]), { fixed: "“Hi.”" });
  assert.deepEqual(finishVersions('say "a" b', '<fixed>"A" and "B"</fixed>', ["fixed"]), { fixed: '"A" and "B"' });
  assert.deepEqual(finishVersions("  hi\n", "<fixed>Hi.\r\n\r\nBye.</fixed>", ["fixed"]), { fixed: "  Hi.\n\nBye.\n" });
});

test("a reply without tags still counts, an empty one doesn't", () => {
  assert.deepEqual(finishVersions("hi", "Hello there.", BOTH), { natural: "Hello there." });
  assert.equal(finishVersions("hi", "", BOTH), null);
  assert.equal(finishVersions("hi", "<natural></natural>", BOTH), null);
  assert.equal(finishVersions("hi", "</natural>", BOTH), null);
});

// ----- lints -----

const lintAt = (text, word, kind = "Grammar", from = 0) => {
  const start = text.indexOf(word, from);
  return { start, end: start + word.length, kind, message: "", fixes: ["x"] };
};

test("names, work words and ignored words are not underlined", () => {
  const text = "Recieve the file from Shahriar on fiverr. Xyzzy it is, qwrty.";
  const found = ["Recieve", "Shahriar", "fiverr", "Xyzzy", "qwrty"].map((w) => lintAt(text, w, "Spelling"));
  assert.deepEqual(pickLints(text, found, new Set(["qwrty"])).map((l) => l.word), ["Recieve", "Xyzzy"]);
});

test("taste rules are dropped and overlapping mistakes shown once", () => {
  const text = "he have a two problem";
  const picked = pickLints(text, [lintAt(text, "a two"), lintAt(text, "two"), lintAt(text, "have"), lintAt(text, "problem", "Style")]);
  assert.deepEqual(picked.map((l) => l.word), ["have", "a two"]);
});

test("underlines move along while typing", () => {
  const before = "he have a problem and they has it";
  const lints = pickLints(before, [lintAt(before, "have"), lintAt(before, "has")]);
  const words = (after) => shiftLints(lints, before, after).map((l) => after.slice(l.start, l.end));
  assert.deepEqual(words(before + " now"), ["have", "has"]);
  assert.deepEqual(words("oh, " + before), ["have", "has"]);
  assert.deepEqual(words(before.replace("a problem", "a big problem")), ["have", "has"]);
  assert.deepEqual(words(before.replace("have", "has")), ["has"], "the edited word loses its line");
  assert.deepEqual(words(before.replace("have", "haven")), ["has"], "so does a word that grows");
  assert.deepEqual(words(""), []);
});

// ----- prompts -----

test("the version read first is written first", () => {
  assert.deepEqual(versionOrder("rewrite", "natural"), ["natural", "professional"]);
  assert.deepEqual(versionOrder("rewrite", "professional"), ["professional", "natural"]);
  assert.deepEqual(versionOrder("rewrite"), ["natural", "professional"]);
  assert.deepEqual(versionOrder("fix", "professional"), ["fixed"]);
  assert.match(systemPrompt("rewrite", "US", "professional"), /<professional>\.\.\.<\/professional>\n<natural>\.\.\.<\/natural>$/);
});

test("prompts are complete and use the chosen English", () => {
  for (const kind of ["rewrite", "fix"]) {
    for (const first of ["natural", "professional"]) {
      assert.match(systemPrompt(kind, "UK", first), /Use British English spelling/);
      assert.match(systemPrompt(kind, "nonsense", first), /Use American English spelling/);
      assert.doesNotMatch(systemPrompt(kind, "US", first), /\{[A-Z]+\}|undefined/);
    }
  }
});

test("the user prompt holds the message and only the extras that are there", () => {
  assert.equal(userPrompt("hi"), "<message>\nhi\n</message>");
  assert.equal(
    userPrompt("hi", { request: " softer ", current: "Hello.", avoid: ["A", "B"] }),
    "<message>\nhi\n</message>\n\n<request>\nsofter\n</request>\n\n<current>\nHello.\n</current>\n\n<already_shown>\nA\n---\nB\n</already_shown>",
  );
  assert.ok(PRESETS.SHORTER && PRESETS.FRIENDLIER);
});
