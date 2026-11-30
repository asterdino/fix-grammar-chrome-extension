const test = require("node:test");
const assert = require("node:assert/strict");
const { tokenize, changedRanges } = require("../extension/lib/textdiff.js");
const { cleanOutput } = require("../extension/lib/cleaner.js");
const { applyFixes } = require("../extension/lib/replacements.js");
const { systemPrompt, userPrompt, normalizeMode, MODES } = require("../extension/lib/prompts.js");

const changed = (a, b) => changedRanges(a, b).map((r) => b.slice(r.start, r.end));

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

test("cleaner strips tags, fences and added quotes", () => {
  assert.equal(cleanOutput("hello wrld", "<text>\nHello world.\n</text>"), "Hello world.");
  assert.equal(cleanOutput("hello wrld", "```\nHello world.\n```"), "Hello world.");
  assert.equal(cleanOutput("hello wrld", '"Hello world."'), "Hello world.");
  assert.equal(cleanOutput("“hello wrld”", "“Hello world.”"), "“Hello world.”");
});

test("cleaner restores outer whitespace and keeps paragraphs", () => {
  assert.equal(cleanOutput("  hello wrld\n", "Hello world."), "  Hello world.\n");
  assert.equal(
    cleanOutput("hi john,\n\nthanks for you message.\n\nbest,\nSam", "Hi John,\n\nThanks for your message.\n\nBest,\nSam\n"),
    "Hi John,\n\nThanks for your message.\n\nBest,\nSam",
  );
  assert.equal(cleanOutput("a\nb", "A.\r\nB."), "A.\nB.");
  assert.equal(cleanOutput(" hi ", "   "), "");
});

test("applyFixes works in any order and skips overlaps", () => {
  assert.equal(
    applyFixes("i has a apple", [
      { offset: 6, length: 1, replacement: "an" },
      { offset: 0, length: 1, replacement: "I" },
      { offset: 2, length: 3, replacement: "have" },
    ]),
    "I have an apple",
  );
  assert.equal(
    applyFixes("abcdef", [
      { offset: 0, length: 3, replacement: "X" },
      { offset: 2, length: 2, replacement: "Y" },
      { offset: 10, length: 1, replacement: "Z" },
    ]),
    "Xdef",
  );
});

test("prompts include mode, English variant and text tags", () => {
  assert.match(systemPrompt("FIX", "UK"), /proofreader[\s\S]*British English/);
  assert.match(systemPrompt("PROFESSIONAL", "US"), /business-writing[\s\S]*American English/);
  assert.equal(userPrompt("hi"), "<text>\nhi\n</text>");
});

test("tone prompts: friendlier and shorter", () => {
  const friendly = systemPrompt("FRIENDLY", "US");
  assert.match(friendly, /friendlier/);
  assert.match(friendly, /do not add emojis/);
  assert.match(friendly, /Keep the same paragraph breaks/);
  const shorter = systemPrompt("SHORTER", "UK");
  assert.match(shorter, /noticeably shorter/);
  assert.match(shorter, /may merge or remove paragraphs/);
  assert.doesNotMatch(shorter, /Keep the same paragraph breaks/);
  assert.match(shorter, /British English/);
});

test("every mode has its own prompt; unknown modes fall back to FIX", () => {
  const prompts = MODES.map((m) => systemPrompt(m, "US"));
  assert.equal(new Set(prompts).size, MODES.length);
  assert.equal(normalizeMode("SHORTER"), "SHORTER");
  assert.equal(normalizeMode("nonsense"), "FIX");
  assert.equal(normalizeMode(undefined), "FIX");
  assert.equal(systemPrompt("nonsense", "US"), systemPrompt("FIX", "US"));
});
