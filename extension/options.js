// Fix Grammar settings page.
const DEFAULTS = { apiKey: "", english: "US", mode: "FIX", showButton: true };
const $ = (id) => document.getElementById(id);

function setStatus(el, text, kind) {
  el.hidden = false;
  el.textContent = text;
  el.className = `status${kind ? " " + kind : ""}`;
}

async function load() {
  const s = await chrome.storage.local.get(DEFAULTS);
  $("apiKey").value = s.apiKey || "";
  if (s.apiKey) setStatus($("keyStatus"), "Key saved.", "ok");
  for (const r of document.querySelectorAll('input[name="english"]')) r.checked = r.value === s.english;
  for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === s.mode;
  $("showButton").checked = s.showButton !== false;
  $("version").textContent = `Fix Grammar ${chrome.runtime.getManifest().version} · by Asterdino`;
}

$("toggleKey").addEventListener("click", () => {
  const input = $("apiKey");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  $("toggleKey").textContent = show ? "Hide" : "Show";
});

$("saveKey").addEventListener("click", async () => {
  const key = $("apiKey").value.trim();
  await chrome.storage.local.set({ apiKey: key });
  if (!key) {
    setStatus($("keyStatus"), "Key removed. The basic checker will be used.", "error");
    return;
  }
  $("saveKey").disabled = true;
  setStatus($("keyStatus"), "Saved. Testing the key…");
  const res = await chrome.runtime.sendMessage({ type: "testKey", apiKey: key });
  $("saveKey").disabled = false;
  if (res && res.ok) setStatus($("keyStatus"), "✓ Key works. You're all set!", "ok");
  else setStatus($("keyStatus"), `✗ ${(res && res.error) || "Couldn't test the key."}`, "error");
});

$("speedTest").addEventListener("click", async () => {
  const key = $("apiKey").value.trim();
  if (key) await chrome.storage.local.set({ apiKey: key });
  $("speedTest").disabled = true;
  const out = $("speedResult");
  out.hidden = false;
  out.textContent = "Timing each engine with a “Make professional” request… (up to a minute)";
  const res = await chrome.runtime.sendMessage({ type: "speedTest" });
  $("speedTest").disabled = false;
  out.textContent = res && res.ok ? res.lines.join("\n") : (res && res.error) || "Speed test failed.";
});

for (const r of document.querySelectorAll('input[name="english"]')) {
  r.addEventListener("change", () => chrome.storage.local.set({ english: r.value }));
}
for (const r of document.querySelectorAll('input[name="mode"]')) {
  r.addEventListener("change", () => chrome.storage.local.set({ mode: r.value }));
}
$("showButton").addEventListener("change", (e) => chrome.storage.local.set({ showButton: e.target.checked }));

load();
