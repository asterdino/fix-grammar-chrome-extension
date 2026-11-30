<p align="center">
  <img src="extension/icons/icon128.png" width="96" alt="Fix Grammar icon">
</p>

<h1 align="center">Fix Grammar for Chrome</h1>

<p align="center">
  Fix your English, make a message professional, or change its tone, in any text box, with one click.<br>
  By Asterdino. Companion to the <a href="https://github.com/asterdino/fix-grammar-android">Fix Grammar Android app</a>.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Download the latest version</b></a>
</p>

---

## Features

- **Whole paragraphs at once.** It fixes the whole message (or just your selection) in one go,
  not one suggestion at a time.
- **Floating ✓ button.** A small blue button appears in the corner of the text box you're
  typing in: Gmail, Outlook, Facebook, LinkedIn, WhatsApp Web, X, ChatGPT and anywhere else.
- **Four ways to improve your text:**

  | Option | What it does |
  |---|---|
  | **Fix mistakes** | Corrects grammar, spelling and punctuation. Keeps your own wording and tone. |
  | **Make professional** | Rewrites into a clear, polite, confident reply for a client. |
  | **Change tone → Friendlier** | Warmer and more approachable, still suitable for clients. No gushing, no emojis. |
  | **Change tone → Shorter** | About half the length. Keeps every fact, request, name, number and date, plus your greeting and sign-off. |

  Every option also fixes grammar and spelling.
- **Changes highlighted.** Review them, edit if you like, then click **Replace**.
- **Undo works.** Press **Ctrl+Z** after a Replace to get your original text back.
- **Gmail-aware.** When fixing a whole reply, the quoted earlier emails are left untouched.
- **Three ways to open it:** the ✓ button, **right-click → Fix Grammar**, or **Alt+G**.
- **Free:** uses Google Gemini's free tier, with LanguageTool as an automatic backup.
- **Light and dark mode**, and British or American English.

## Install (about 2 minutes)

1. Download **fix-grammar-extension.zip** from the [latest release](../../releases/latest) and
   **unzip** it into a folder you'll keep, for example `Documents\Fix Grammar Extension`.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Pin it: click the puzzle icon 🧩 in the toolbar, then the pin next to **Fix Grammar**.

It also works in **Microsoft Edge** (`edge://extensions`) and **Brave** (`brave://extensions`).

> [!NOTE]
> Chrome may show a *"Disable developer mode extensions"* reminder when it starts. Click the
> **×** to dismiss it. It's normal for extensions not installed from the Chrome Web Store.

> [!TIP]
> **Have a copy of this repository on your computer?** Skip the zip and choose its `extension`
> folder in step 4. To update later, get the latest files (`git pull`), then reload the
> extension.

### Updating

1. Download the new zip and unzip it **over the same folder** (replace the files).
2. Click the **↻ reload** icon on the Fix Grammar card at `chrome://extensions`.
3. Refresh any tabs you had open, such as Gmail.

Your key and settings are kept.

## Setup

The settings page opens automatically after installing. You can also click the Fix Grammar icon
in the toolbar.

1. Click **Get free key**, sign in with Google and click **Create API key**. No card needed.
2. Paste the key and click **Save & test**. It should say **✓ Key works**.
3. Choose **American** or **British** English.
4. Choose your default option (*Fix mistakes*, *Make professional*, *Friendlier* or *Shorter*).
5. Try it in the **Try it** box on the same page.

The same free key also works in the Android app.

## Using it

| Way | How |
|---|---|
| ✓ button | Click in a text box, then click the blue ✓ in its corner. |
| Right-click | Select text, right-click, then **Fix Grammar**. |
| Keyboard | **Alt+G**. Change it at `chrome://extensions/shortcuts`. |

If you've selected part of the text, only that part is changed. Otherwise the whole message is.

**In the card:**

1. Pick **Fix mistakes** or **Make professional**, or click **Change tone ▾** and then
   **Friendlier** or **Shorter**. The tab shows the tone you picked, e.g. *Tone: Shorter*.
2. Check the highlighted changes. You can click into the text to edit it.
3. Click **Replace** (or press **Ctrl+Enter**). **Copy** copies the result instead; **Esc** closes.

The card remembers the last option you used. Switching between options you've already tried is
instant, with no new request.

## Troubleshooting

| Problem | Fix |
|---|---|
| No ✓ button | Reload the page after installing or updating. The button only shows when the box has text (or 20+ characters in single-line boxes). Check that *Show the blue ✓ button* is on in settings. |
| *"Fix Grammar was updated. Reload this page"* | The extension was reloaded; refresh the tab. |
| Replace only copied the text | That site blocked direct editing. Press **Ctrl+V** to paste. |
| *Make professional* or a tone only fixed mistakes | Gemini was unavailable and the backup checker was used. It can fix mistakes but can't rewrite. The note under the text says why. Try again in a moment, or check your key in settings. |
| Doesn't work on some pages | Chrome doesn't allow extensions on `chrome://` pages, the Chrome Web Store or some protected sites. |
| Slow, or "took too long" | Click **Test speed** in settings. Flash-Lite normally answers in about 1 second. |

## Privacy

- Text is only sent when **you** click the ✓, use the right-click menu or press the shortcut.
- It goes only to **Google Gemini**, or to **LanguageTool** as a backup, to be corrected. Nothing
  else is read, stored or shared.
- Your API key stays in this browser's extension storage.
- On Gemini's free tier, Google may use submitted text to improve its products.

## What's new

| Version | Changes |
|---|---|
| **1.1.0** | **Change tone** with **Friendlier** and **Shorter**. Default option can be any of the four. |
| **1.0.0** | First release: floating ✓ button, right-click menu, Alt+G, Fix mistakes and Make professional, highlighted changes, undo support, Gmail quote protection, Gemini with LanguageTool backup. |

## How it works (for developers)

- **Stack:** plain JavaScript, Chrome Manifest V3, no frameworks and no build step.
- **`extension/background.js`** is the service worker. It calls the engines in order and handles the
  context menu and the shortcut:
  1. `gemini-flash-lite-latest` with `thinkingLevel: minimal`: fast.
  2. `gemini-flash-latest` with `thinkingLevel: low`: a smarter backup.
  3. LanguageTool public API: no key, fixes mistakes only.
- **`extension/lib/prompts.js`** holds the instructions for each option (`FIX`, `PROFESSIONAL`,
  `FRIENDLY`, `SHORTER`). To tune how a tone sounds, edit its entry in `TASKS`. To add a new tone,
  add it to `TASKS`, `MODES` and `TONES`, then add a button in the `.tones` row in `content.js`.
- **`extension/content.js`** adds the ✓ button and the card inside a closed shadow root, so page
  styles can't interfere. Replace works like this:
  - **Textareas and inputs:** `execCommand('insertText')`, which keeps undo and works with React.
  - **Rich editors:** dispatches a synthetic `paste` first, for Lexical, Draft.js, ProseMirror
    and similar editors. If the page doesn't handle the paste, it falls back to
    `execCommand('insertText')`.
  - **Gmail:** the selection is tightened onto text nodes so replaced lines don't merge into the
    quoted-reply block.
  - **If both fail:** the fix is copied to the clipboard.
- **`extension/lib/`** also holds the word-level diff used for highlighting, output cleanup and
  LanguageTool fix application. These are shared with the tests.
- **Tests:** `node --test "tests/*.test.js"`. `tools/harness.html` is a manual test page that
  imitates the Chrome APIs and fakes the engine, so the UI can be tested offline. Serve the repo
  root with any static server and open `/tools/harness.html`.
- **Icons:** `python tools/make_icons.py extension/icons` (needs Pillow).
- **Releases:** every push to `main` runs the tests and publishes `fix-grammar-extension.zip` as
  the **latest** release. Bump `version` in `extension/manifest.json` for each user-facing change.
