// Fix Grammar settings page.
const DEFAULTS = { apiKey: "", groqKey: "", english: "US", underline: true, showButton: true, ignoredWords: [] };
const STORED_AS = { gemini: "apiKey", groq: "groqKey" };
const $ = (id) => document.getElementById(id);

function setStatus(el, text, kind) {
  el.hidden = false;
  el.textContent = text;
  el.className = `status${kind ? " " + kind : ""}`;
}

// ----- Keys -----

for (const section of document.querySelectorAll(".key")) {
  const provider = section.dataset.provider;
  const input = section.querySelector("input");
  const show = section.querySelector(".show");
  const save = section.querySelector(".save");
  const status = section.querySelector(".status");

  chrome.storage.local.get(DEFAULTS).then((s) => {
    input.value = s[STORED_AS[provider]];
    if (input.value) setStatus(status, "Key saved.", "ok");
  });

  show.addEventListener("click", () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    show.textContent = hidden ? "Hide" : "Show";
  });

  save.addEventListener("click", async () => {
    const key = input.value.trim();
    await chrome.storage.local.set({ [STORED_AS[provider]]: key });
    if (!key) return setStatus(status, "Key removed.");
    save.disabled = true;
    setStatus(status, "Saved. Testing the key…");
    const res = await chrome.runtime.sendMessage({ type: "testKey", provider, key });
    save.disabled = false;
    if (res && res.ok) setStatus(status, "✓ Key works.", "ok");
    else setStatus(status, `✗ ${(res && res.error) || "Couldn't test the key."}`, "error");
  });
}

// ----- Comparing the models -----

$("compare").addEventListener("click", async () => {
  const out = $("compareResult");
  const text = $("tryBox").value.trim();
  if (!text) return out.replaceChildren(note("Type a message in the box first."));
  $("compare").disabled = true;
  out.replaceChildren(note("Asking every model…"));
  const res = await chrome.runtime.sendMessage({ type: "compareModels", text });
  $("compare").disabled = false;
  if (!res || !res.ok) return out.replaceChildren(note((res && res.error) || "That didn't work. Try again."));
  const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;
  out.replaceChildren(
    ...res.results.map((r) => {
      const div = document.createElement("div");
      div.className = "answer";
      const head = document.createElement("h3");
      head.textContent = r.label;
      const time = document.createElement("span");
      time.className = "time";
      time.textContent = r.error ? "" : `first words after ${seconds(r.first)}, finished in ${seconds(r.total)}`;
      head.append(" ", time);
      const body = document.createElement("p");
      body.textContent = r.error || r.text;
      if (r.error) body.className = "hint";
      div.append(head, body);
      return div;
    }),
  );
});

function note(text) {
  const p = document.createElement("p");
  p.className = "hint";
  p.textContent = text;
  return p;
}

// ----- Preferences -----

chrome.storage.local.get(DEFAULTS).then((s) => {
  for (const r of document.querySelectorAll('input[name="english"]')) r.checked = r.value === s.english;
  $("underline").checked = s.underline;
  $("showButton").checked = s.showButton;
  $("ignoredWords").value = s.ignoredWords.join("\n");
  $("version").textContent = `Fix Grammar ${chrome.runtime.getManifest().version} · by Asterdino`;
});

for (const r of document.querySelectorAll('input[name="english"]')) {
  r.addEventListener("change", () => chrome.storage.local.set({ english: r.value }));
}
for (const id of ["underline", "showButton"]) {
  $(id).addEventListener("change", (e) => chrome.storage.local.set({ [id]: e.target.checked }));
}
$("ignoredWords").addEventListener("change", (e) => {
  const words = e.target.value.split(/[\n,]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  chrome.storage.local.set({ ignoredWords: [...new Set(words)] });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.ignoredWords && document.activeElement !== $("ignoredWords")) {
    $("ignoredWords").value = changes.ignoredWords.newValue.join("\n");
  }
});
