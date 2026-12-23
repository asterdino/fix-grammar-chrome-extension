<p align="center">
  <img src="extension/icons/icon128.png" width="96" alt="Fix Grammar icon">
</p>

<h1 align="center">Fix Grammar for Chrome</h1>

<p align="center">
  Underlines mistakes as you type, and rewrites rough English into a message you'd be happy to send.<br>
  By Asterdino. Companion to the <a href="https://github.com/asterdino/fix-grammar-android">Fix Grammar Android app</a>.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Download the latest version</b></a>
</p>

---

## Features

- **Red lines while you type.** Spelling, articles, verb forms and similar mistakes get a red
  line. Point at it and click the right word. This runs on your computer: no key, no limit,
  nothing is sent anywhere.
- **Rewrite.** One click gives you two versions of the whole message, properly restructured and
  not just corrected:

  | Version | How it sounds |
  |---|---|
  | **Natural** | How a friendly native speaker would type it in a chat. |
  | **Professional** | Polished and courteous, for an important client or an email. |
  | **Fix only** | Your own wording with only the mistakes corrected, changes highlighted. |

- **Say how it should sound.** Type "softer" or "add a thank you" in English, Bangla or
  Banglish, or click **Shorter**, **Friendlier** or **Another version**. You can go back to
  earlier versions.
- **Banglish and Bangla work too.** Write the message that way and Rewrite turns it into English.
- **A small bar above the text box.** It follows the box when it moves or grows, and looks for a
  spot where it doesn't cover a button.
- **Fast.** The text appears while it's being written. If one AI model is slow or has reached its
  limit, the next one takes over.
- **Undo works.** Press **Ctrl+Z** to get your original text back.
- **Gmail-aware.** Quoted earlier emails are never checked or changed.
- **Free:** Gemini Helium, then GPT-OSS 120B on Groq, then Gemini Flash-Lite.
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
in the toolbar. The red lines work right away; **Rewrite** needs a free key.

1. **Gemini key (needed).** Click **Get a free Gemini key**, sign in with Google, click
   **Create API key**, paste it and click **Save and test**.
2. **Groq key (recommended).** Google doesn't say how many free Gemini Helium requests you get a
   day. When they run out, Groq adds 100 more. Click **Get a free Groq key**, paste it and click
   **Save and test**.
3. Try it in the **Try it** box. **Compare the models** shows what each model writes for the same
   text, and how fast.

## Using it

| To | Do this |
|---|---|
| Fix one word | Point at its red line and click the right word. **Ignore** stops underlining that word. |
| See the next mistake | Click the red number in the bar. |
| Rewrite the message | Click **Rewrite** in the bar, press **Alt+G**, or right-click → **Rewrite with Fix Grammar**. |
| Rewrite only a part | Select it first. |
| Put the new text in the box | Click **Replace** or press **Ctrl+Enter**. You can edit the text in the card first. |
| Close the card | **Esc** |

The card opens with the version you used last. Change the shortcut at
`chrome://extensions/shortcuts`.

## Troubleshooting

| Problem | Fix |
|---|---|
| No bar or red lines | Reload the page after installing or updating. The bar only shows when the box has text (20+ characters in single-line boxes). Check both are on in settings. |
| A correct word is underlined | Click **Ignore**. You can edit the list in settings. |
| A wrong sentence isn't underlined | The offline checker knows common mistakes, not sentence structure. Use **Rewrite** for that. |
| *"has reached its free limit for today"* | Another model answered instead. If none could, add a Groq key or try again tomorrow. |
| *"Fix Grammar was updated. Reload this page"* | The extension was reloaded; refresh the tab. |
| Replace only copied the text | That site blocked direct editing. Select your old message and press **Ctrl+V**. |
| Doesn't work on some pages | Chrome doesn't allow extensions on `chrome://` pages, the Chrome Web Store or some protected sites. Google Docs draws its own text, so it isn't supported either. |

## Privacy

- Checking for red lines happens on your computer.
- Text is sent to **Google Gemini** or **Groq** only when **you** use Rewrite. If the first one is
  slow, both may receive it.
- Your keys and settings stay in this browser's extension storage.
- On Gemini's free tier, Google may use submitted text to improve its products. Leave out
  passwords and secrets.

## What's new

| Version | Changes |
|---|---|
| **2.0.0** | Red lines while typing, checked offline. New **Rewrite** with Natural and Professional versions, your own requests, and Banglish support. Moved to Gemini Helium with Groq as backup; text appears as it's written. The floating button became a bar that follows the text box. LanguageTool is no longer used. |
| **1.1.0** | **Change tone** with **Friendlier** and **Shorter**. Default option can be any of the four. |
| **1.0.0** | First release: floating ✓ button, right-click menu, Alt+G, Fix mistakes and Make professional, highlighted changes, undo support, Gmail quote protection, Gemini with LanguageTool backup. |

## How it works (for developers)

- **Stack:** plain JavaScript, Chrome Manifest V3, no frameworks and no build step.
- **`extension/background.js`** is the service worker (an ES module). It runs the AI requests and
  the offline checker, and handles the context menu and the shortcut.
- **`extension/lib/engines.js`** lists the models and streams their answers. If the first model
  fails, or hasn't written anything after 5 seconds, the next one starts too and the first to
  write wins. A model that hit its limit is skipped for a while.
- **`extension/lib/prompts.js`** holds the instructions for the AI. To tune how a version sounds,
  edit `VERSIONS` or `REWRITE`. Both versions come from one request, to save quota.
- **`extension/lib/lints.js`** decides which mistakes are worth a red line: rules that are off
  (`RULES_OFF`), and work words that are never underlined (`KNOWN_WORDS`).
- **`extension/vendor/harper/`** is [Harper](https://writewithharper.com), the offline grammar
  checker by Automattic (Apache-2.0), compiled to WebAssembly.
- **`extension/page/`** runs in the web page:
  - `ui.js`: markup and styles, inside a closed shadow root so page styles can't interfere.
  - `content.js`: follows the text box and runs the bar and the card. It checks the box's position
    on every frame while it has focus, because sites move their boxes without any event.
  - `underlines.js`: the red lines. Rich editors use the CSS Custom Highlight API, so the page's
    own text isn't touched. Textareas get an invisible copy of the text laid exactly on top.
  - `editing.js`: reads the message and writes changes back. Textareas use
    `execCommand('insertText')`, which keeps undo and works with React. Rich editors get a
    synthetic `paste` first (Lexical, Draft.js, ProseMirror), then `insertText`. If both fail, the
    text is copied to the clipboard.
- **Tests:** `node --test "tests/*.test.js"`. `tools/harness.html` is a manual test page that
  imitates the Chrome APIs and fakes the AI, so the UI can be tried offline. Serve the repo root
  with any static server and open `/tools/harness.html`.
- **Icons:** `python tools/make_icons.py extension/icons` (needs Pillow).
- **Releases:** every push to `main` runs the tests and publishes `fix-grammar-extension.zip` as
  the **latest** release. Bump `version` in `extension/manifest.json` for each user-facing change.
