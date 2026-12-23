export function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? "tab-" + Date.now().toString(36) + Math.random().toString(36).slice(2);
}
export function normalizeAddress(input, baseOrigin = null) {
  const value = String(input ?? "").trim();
  if (!value) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : null; } catch { return null; }
  }
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(value) || /^[\w-]+(\.[\w-]+)+(\:\d+)?(\/.*)?$/.test(value)) {
    try { return new URL("https://" + value).href; } catch { /* fall through to search */ }
  }
  return baseOrigin ? new URL("/api/v1/search?q=" + encodeURIComponent(value), baseOrigin).href : "https://duckduckgo.com/?q=" + encodeURIComponent(value);
}
export function safeTitle(url) {
  try { return new URL(url).hostname.replace(/^www\./,"") || "New tab"; } catch { return "New tab"; }
}
