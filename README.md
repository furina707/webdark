# WebDark — Force Dark Theme Browser Extension

A Manifest V3 browser extension that force-applies a dark theme only to websites added to a whitelist.

## Features

- **Global toggle** — enable or disable the whitelist mode from the popup.
- **Whitelist** — enable dark mode only for the hostnames you add.
- **Embedded pages** — Chaoxing frames and its embedded cloud drive inherit the whitelist state of the parent page; unrelated external frames do not.
- **Persistence** — settings saved via `chrome.storage.local`.
- **Dynamic styling** — dark theme styles are added to the page only while enabled and removed immediately when disabled.
- **Toolbar icon state** — icon changes to indicate on/off for the current site.
- Works on Chrome, Edge, Brave, and other Chromium browsers.

## Install (developer mode)

1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder (`webdark`).
5. Click the WebDark moon icon in the toolbar to open the popup.

## Usage

- Click the toolbar icon → use the top switch to toggle dark mode globally.
- On any page, open the popup and use the **site switch** to override for that hostname only.
- Manage/remove hosts in the **Site whitelist** list.
- **Reset all** restores defaults (extension ON, empty whitelist).

## Files

- `manifest.json` — extension manifest (MV3)
- `content.js` — applies whitelist state and reacts to changes
- `dark.css` — extension-injected dark theme stylesheet
- `background.js` — service worker: icon state, broadcasting, storage
- `popup.html/css/js` — popup UI
- `icons/` — toolbar icons (on/off variants)
- `make_icons.py` — optional icon generator (Pillow)

## Notes

- Some sites with very aggressive inline styles or shadow DOM may need minor CSS additions in `content.js`.
- The extension uses `<all_urls>` host permission to inject into every page.
