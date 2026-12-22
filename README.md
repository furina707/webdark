# WebDark — Force Dark Theme Browser Extension

A Manifest V3 browser extension that force-applies a dark theme to every website except those in a blacklist.

## Features

- **Global toggle** — enable or disable the extension from the popup.
- **Blacklist** — all sites are darkened by default; only blacklisted hostnames are left untouched. `mail.google.com` starts blacklisted because Gmail's complex layout cannot be rendered cleanly by the generic CSS Adapter.
- **Embedded pages** — a blacklisted parent excludes its whole tab; WorkBuddy and Chaoxing contexts still follow verified parent relationships.
- **WorkBuddy** — its login wallpaper and embedded WeChat login use a dedicated site adapter.
- **Chaoxing** — a site-scoped P2 adapter restores light-block adaptation without global DOM scanning.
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

- Click the toolbar icon → use the top switch to toggle the extension globally.
- On any page, open the popup and use the **site switch** to exclude/include that hostname.
- Manage/remove hosts in the **Site blacklist** list.
- **Reset all** restores defaults (extension ON, empty blacklist).

## Files

- `manifest.json` — extension manifest (MV3)
- `architecture.md` — frozen architecture boundaries and migration plan
- `content.js` — applies the theme state only (no DOM scanning, no mutation observers)
- `frame-context.js` — theme engine: explicit ThemeContext and verified Frame inheritance
- `dark.css` — default CSS Adapter (site-agnostic)
- `adapters/` — Site Adapters loaded on demand for WorkBuddy and Chaoxing
- `background.js` — service worker: icon state and broadcasting
- `storage.js` — controller: single source of truth for configuration
- `popup.html/css/js` — popup UI
- `icons/` — toolbar icons (on/off variants)
- `tools/benchmark-scan.html` — standalone benchmark for the removed full-page scan
- `tools/verify-step3.js` — independent CSS Adapter verification
- `tools/verify-step4.js` — independent Controller-layer verification
- `tools/verify-step5.js` — independent Site Adapter verification
- `tools/verify-step6.js` — full migration and performance-budget verification
- `tools/verify-css-semantics.js` + `tools/baseline-dark.css` — CSS Adapter cascade equivalence check
- `tools/verify-chaoxing-adapter.js` — Chaoxing P2 adapter verification
- `make_icons.py` — optional icon generator (Pillow)

## Notes

- Some sites with very aggressive inline styles or shadow DOM may need minor CSS additions in `content.js`.
- The extension uses `<all_urls>` host permission to inject into every page.
