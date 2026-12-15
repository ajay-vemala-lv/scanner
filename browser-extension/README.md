# Luvetha managed browser extension

Manifest V3 extension source for Chrome and Microsoft Edge. The extension records the hostname of the active HTTP(S) tab and its active interval while the browser window is focused and the browser idle state is active. It skips incognito tabs, does not install content scripts, and does not request site host permissions. It never persists tab titles, full URLs, query strings, page content, cookies, or keystrokes.

The extension does need the `tabs` permission to read the active tab hostname. It queues domain events in `chrome.storage.local` and sends batches over Chrome Native Messaging to `com.luvetha.workforce_agent`. It does not hold the device credential or call the server directly. The Windows native host source is in `desktop-agent/NativeMessagingHost`; it authenticates with the DPAPI-protected enrolled device secret and proxies batches to `POST /api/device/browser-activity`, acknowledging only event IDs the server accepted or recognized as duplicates. The host has not been compiled or installed in this environment, so queued events remain local until a Windows build is installed.

## Build

Run `npm install`, then `npm run build -w browser-extension`. Load the generated `dist/` directory as an unpacked extension in Chrome or Edge for local development. Enterprise rollout should use managed browser policy and a signed native messaging host manifest.

The extension receives the effective device policy through a narrow native-message request, refreshes it once a minute, and applies hostname allowlists/blocklists through MV3 `declarativeNetRequest` main-frame rules. When an allowlist is present it blocks other main-frame destinations; explicit blocklist entries take precedence. A generic in-extension notice page does not include the attempted address. If a work-hours window is configured, these rules apply during that window. During a temporary device exception or when no active policy exists, dynamic website rules are cleared. If sync fails, the last valid rules remain installed. The notice page is declared as a web-accessible resource because MV3 redirects to extension pages require this declaration in Chrome's DNR API.

Policy sync and browser enforcement remain source-only until the native host has been compiled and the managed browser profile is installed and manually verified. Dynamic rules do not inspect page content, paths, query parameters, cookies, or credentials.
