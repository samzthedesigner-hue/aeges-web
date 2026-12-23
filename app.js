import { normalizeAddress, makeId, safeTitle } from "./src/core.js";

const STORAGE_KEY = "browser.preview.v1";
const DEFAULT_SHORTCUTS = [
  { title: "Wikipedia", url: "https://www.wikipedia.org/" },
  { title: "GitHub", url: "https://github.com/" },
  { title: "DuckDuckGo", url: "https://duckduckgo.com/" },
  { title: "MDN", url: "https://developer.mozilla.org/" }
];
const $ = (id) => document.getElementById(id);
const state = {
  tabs: [], activeId: null, bookmarks: [], history: [], downloads: [],
  shortcuts: [...DEFAULT_SHORTCUTS], privateMode: false, panel: null, theme: "dark"
};
let toastTimer;

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    state.bookmarks = Array.isArray(saved.bookmarks) ? saved.bookmarks : [];
    state.history = Array.isArray(saved.history) ? saved.history : [];
    state.shortcuts = Array.isArray(saved.shortcuts) ? saved.shortcuts : [...DEFAULT_SHORTCUTS];
    state.theme = saved.theme === "light" ? "light" : "dark";
  } catch { /* ignore corrupt local state */ }
}
function save() {
  if (state.privateMode) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ bookmarks: state.bookmarks, history: state.history, shortcuts: state.shortcuts, theme: state.theme })); }
  catch { toast("Storage is full; some changes could not be saved."); }
}
function activeTab() { return state.tabs.find(t => t.id === state.activeId); }
function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2400);
}
function createTab(url = null) {
  const tab = { id: makeId(), title: url ? safeTitle(url) : "New tab", url, entries: url ? [url] : [], index: url ? 0 : -1 };
  state.tabs.push(tab); state.activeId = tab.id; renderTabs(); updateNavButtons();
  if (url) navigate(url, { alreadyNormalised: true });
}
function closeTab(id) {
  const index = state.tabs.findIndex(t => t.id === id);
  if (index < 0) return;
  state.tabs.splice(index, 1);
  if (!state.tabs.length) createTab();
  else if (state.activeId === id) { state.activeId = state.tabs[Math.max(0, index - 1)].id; renderTabs(); updateNavButtons(); }
  else { renderTabs(); updateNavButtons(); }
}
function navigate(raw, options = {}) {
  const tab = activeTab(); if (!tab) return;
  const url = options.alreadyNormalised ? raw : normalizeAddress(raw, window.location.origin);
  if (!url) return;
  if (options.replace && tab.index >= 0) tab.entries[tab.index] = url;
  else {
    tab.entries = tab.entries.slice(0, tab.index + 1);
    tab.entries.push(url); tab.index = tab.entries.length - 1;
  }
  tab.url = url; tab.title = safeTitle(url);
  $("startPage").hidden = true; $("pageView").hidden = false;
  $("frameHelp").hidden = true;
  $("pageFrame").src = url;
  $("addressInput").value = url;
  $("pageStatusText").textContent = "Opening " + new URL(url).hostname;
  $("statusText").textContent = "Opening page";
  $("securityIcon").textContent = url.startsWith("https:") ? "⌑" : "ⓘ";
  if (!state.privateMode) {
    state.history.unshift({ id: makeId(), title: tab.title, url, visitedAt: Date.now() });
    state.history = state.history.slice(0, 500);
    save();
  }
  renderTabs(); updateNavButtons();
}
function goHome() {
  const tab = activeTab(); if (tab) { tab.url = null; tab.title = "New tab"; tab.entries = []; tab.index = -1; }
  $("pageFrame").src = "about:blank"; $("pageView").hidden = true; $("startPage").hidden = false;
  $("addressInput").value = ""; $("statusText").textContent = "Ready"; renderTabs(); updateNavButtons();
}
function goBack() {
  const tab = activeTab(); if (!tab || tab.index <= 0) return;
  tab.index--; tab.url = tab.entries[tab.index]; tab.title = safeTitle(tab.url); loadTabPage(tab);
}
function goForward() {
  const tab = activeTab(); if (!tab || tab.index >= tab.entries.length - 1) return;
  tab.index++; tab.url = tab.entries[tab.index]; tab.title = safeTitle(tab.url); loadTabPage(tab);
}
function loadTabPage(tab) {
  $("startPage").hidden = true; $("pageView").hidden = false; $("frameHelp").hidden = true;
  $("pageFrame").src = tab.url; $("addressInput").value = tab.url;
  $("pageStatusText").textContent = "Opening " + new URL(tab.url).hostname;
  $("securityIcon").textContent = tab.url.startsWith("https:") ? "⌑" : "ⓘ";
  renderTabs(); updateNavButtons();
}
function updateNavButtons() {
  const tab = activeTab();
  $("backButton").disabled = !tab || tab.index <= 0;
  $("forwardButton").disabled = !tab || tab.index >= tab.entries.length - 1;
}
function renderTabs() {
  $("tabs").replaceChildren();
  for (const tab of state.tabs) {
    const el = document.createElement("div"); el.className = "tab" + (tab.id === state.activeId ? " active" : "");
    const title = document.createElement("span"); title.className = "tab-title"; title.textContent = tab.title;
    title.addEventListener("click", () => { state.activeId = tab.id; tab.url ? loadTabPage(tab) : goHome(); });
    const close = document.createElement("button"); close.className = "tab-close"; close.textContent = "×"; close.title = "Close tab";
    close.addEventListener("click", e => { e.stopPropagation(); closeTab(tab.id); });
    el.append(title, close); el.addEventListener("click", () => { state.activeId = tab.id; tab.url ? loadTabPage(tab) : goHome(); });
    $("tabs").append(el);
  }
}
function renderQuickLinks() {
  $("quickLinks").replaceChildren();
  state.shortcuts.forEach(item => {
    const button = document.createElement("button"); button.className = "quick-link";
    const icon = document.createElement("span"); icon.className = "quick-icon"; icon.textContent = item.title.slice(0,1).toUpperCase();
    const label = document.createElement("span"); label.className = "quick-label"; label.textContent = item.title;
    button.append(icon,label); button.addEventListener("click", () => navigate(item.url)); $("quickLinks").append(button);
  });
}
function isBookmarked(url) { return state.bookmarks.some(b => b.url === url); }
function toggleBookmark() {
  const tab = activeTab(); if (!tab?.url) { toast("Open a page before bookmarking it."); return; }
  const existing = state.bookmarks.findIndex(b => b.url === tab.url);
  if (existing >= 0) { state.bookmarks.splice(existing,1); toast("Bookmark removed."); }
  else { state.bookmarks.unshift({ id: makeId(), title: tab.title, url: tab.url, createdAt: Date.now() }); toast("Page bookmarked."); }
  save(); $("bookmarkCurrentButton").textContent = isBookmarked(tab.url) ? "★" : "☆";
}
function openPanel(name) {
  state.panel = name; $("panelTitle").textContent = ({bookmarks:"Bookmarks",history:"History",downloads:"Downloads",settings:"Settings"})[name];
  $("panelBackdrop").hidden = false; $("sidePanel").classList.add("open"); $("sidePanel").setAttribute("aria-hidden","false"); renderPanel();
}
function closePanel() {
  state.panel = null; $("sidePanel").classList.remove("open"); $("sidePanel").setAttribute("aria-hidden","true");
  setTimeout(() => { if (!state.panel) $("panelBackdrop").hidden = true; }, 230);
}
function makeItem(title, subtitle, action, remove) {
  const row = document.createElement("div"); row.className = "panel-item";
  const main = document.createElement("div"); main.className = "panel-item-main";
  const t = document.createElement("div"); t.className = "panel-item-title"; t.textContent = title;
  const s = document.createElement("div"); s.className = "panel-item-sub"; s.textContent = subtitle;
  main.append(t,s); main.addEventListener("click", action); row.append(main);
  if (remove) { const del = document.createElement("button"); del.className = "small-action"; del.textContent = "×"; del.title = "Remove"; del.addEventListener("click", remove); row.append(del); }
  return row;
}
function renderPanel() {
  const box = $("panelContent"); box.replaceChildren();
  if (state.panel === "bookmarks") {
    const tools = document.createElement("div"); tools.className = "panel-toolbar";
    const add = document.createElement("button"); add.textContent = "Bookmark current page"; add.onclick = toggleBookmark;
    tools.append(add); box.append(tools);
    if (!state.bookmarks.length) box.append(empty("No bookmarks yet. Save a page with the ☆ button."));
    state.bookmarks.forEach(b => box.append(makeItem(b.title,b.url,()=>{closePanel();navigate(b.url);},()=>{state.bookmarks=state.bookmarks.filter(x=>x.id!==b.id);save();renderPanel();})));
  }
  if (state.panel === "history") {
    const tools=document.createElement("div");tools.className="panel-toolbar";
    const clear=document.createElement("button");clear.textContent="Clear browsing history";clear.onclick=()=>{state.history=[];save();renderPanel();toast("History cleared.");};tools.append(clear);box.append(tools);
    if (!state.history.length) box.append(empty("Pages you visit will appear here."));
    state.history.forEach(h=>box.append(makeItem(h.title,new Date(h.visitedAt).toLocaleString()+" · "+h.url,()=>{closePanel();navigate(h.url);},null)));
  }
  if (state.panel === "downloads") {
    const tools = document.createElement("div"); tools.className = "panel-toolbar";
    const exportBookmarks = document.createElement("button"); exportBookmarks.textContent = "Export bookmarks";
    exportBookmarks.onclick = () => downloadTextFile("browser-bookmarks.json", JSON.stringify(state.bookmarks, null, 2), "application/json");
    tools.append(exportBookmarks); box.append(tools);
    if (!state.downloads.length) box.append(empty("No downloads created in this session. You can export your bookmarks here."));
    state.downloads.forEach(d=>box.append(makeItem(d.name,d.detail,()=>{},null)));
  }
  if (state.panel === "settings") renderSettings(box);
}
function empty(message) { const el=document.createElement("div");el.className="panel-empty";el.textContent=message;return el; }
function renderSettings(box) {
  const appearance=document.createElement("section");appearance.className="setting-group";
  const h=document.createElement("h3");h.textContent="APPEARANCE";appearance.append(h);
  const row=document.createElement("div");row.className="setting-row";row.innerHTML="<span>Colour theme<small>Choose your browser appearance</small></span>";
  const select=document.createElement("select");select.innerHTML='<option value="dark">Dark</option><option value="light">Light</option>';select.value=state.theme;
  select.onchange=()=>{state.theme=select.value;applyTheme();save();};row.append(select);appearance.append(row);box.append(appearance);
  const privacy=document.createElement("section");privacy.className="setting-group";const ph=document.createElement("h3");ph.textContent="PRIVACY";privacy.append(ph);
  const clear=document.createElement("div");clear.className="setting-row";clear.innerHTML="<span>Clear local browsing data<small>Remove saved bookmarks, history and shortcuts</small></span>";
  const clearBtn=document.createElement("button");clearBtn.textContent="Clear data";clearBtn.onclick=()=>{if(confirm("Clear all saved browser data on this device?")){state.bookmarks=[];state.history=[];state.shortcuts=[...DEFAULT_SHORTCUTS];save();renderPanel();renderQuickLinks();toast("Local browser data cleared.");}};clear.append(clearBtn);privacy.append(clear);box.append(privacy);
  const about=document.createElement("section");about.className="setting-group";about.innerHTML="<h3>ABOUT</h3><p style='font-size:12px;color:var(--muted);line-height:1.6'>Browser is an early web-app scaffold. Embedded page previews are limited by the destination website's security policy. This version has no AI integration and does not proxy website traffic.</p>";box.append(about);
}
function applyTheme() {
  const light=state.theme==="light";
  document.documentElement.style.setProperty("--bg",light?"#f4f6fb":"#10131b");
  document.documentElement.style.setProperty("--surface",light?"#ffffff":"#171c27");
  document.documentElement.style.setProperty("--surface2",light?"#e9edf5":"#202737");
  document.documentElement.style.setProperty("--line",light?"#dce2ed":"#2b3445");
  document.documentElement.style.setProperty("--text",light?"#1c2433":"#edf1f8");
  document.documentElement.style.setProperty("--muted",light?"#667187":"#9ba7ba");
  document.querySelector('meta[name="theme-color"]').content=light?"#f4f6fb":"#10131b";
}
function openExternal() {
  const tab=activeTab();if(!tab?.url)return;
  window.open(tab.url,"_blank","noopener,noreferrer");
}
function addShortcut() {
  const raw=prompt("Enter a website address");if(!raw)return;
  const url=normalizeAddress(raw);if(!url)return;
  const title=prompt("Name this shortcut",safeTitle(url))||safeTitle(url);
  if(state.shortcuts.some(s=>s.url===url)){toast("That shortcut already exists.");return;}
  state.shortcuts.push({title:title.slice(0,35),url});save();renderQuickLinks();
}
function downloadTextFile(name, content, type="text/plain") {
  const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  state.downloads.unshift({name,detail:"Created just now"});toast("Download started.");
  if (state.panel === "downloads") renderPanel();
}
function handleFrameLoad() {
  const tab=activeTab();if(!tab?.url)return;
  $("pageStatusText").textContent=new URL(tab.url).hostname;
  $("statusText").textContent="Page loaded (embedded preview)";
  $("frameHelp").hidden=true;
  $("bookmarkCurrentButton").textContent=isBookmarked(tab.url)?"★":"☆";
}
function init() {
  loadSaved();applyTheme();createTab();renderQuickLinks();
  $("addressForm").addEventListener("submit",e=>{e.preventDefault();navigate($("addressInput").value);});
  $("homeSearchForm").addEventListener("submit",e=>{e.preventDefault();navigate($("homeSearchInput").value);});
  $("newTabButton").onclick=$("addTabButton").onclick=()=>createTab();
  $("backButton").onclick=goBack;$("forwardButton").onclick=goForward;
  $("reloadButton").onclick=()=>{const t=activeTab();if(t?.url){$("pageFrame").src=t.url;toast("Reloading page.");}};
  $("homeButton").onclick=$("homeNavButton").onclick=e=>{e.preventDefault();goHome();};
  $("bookmarkCurrentButton").onclick=toggleBookmark;
  $("bookmarksButton").onclick=()=>openPanel("bookmarks");
  $("historyButton").onclick=()=>openPanel("history");
  $("downloadsButton").onclick=()=>openPanel("downloads");
  $("settingsButton").onclick=()=>openPanel("settings");
  $("closePanelButton").onclick=closePanel;$("panelBackdrop").onclick=closePanel;
  $("privateButton").onclick=()=>{
    state.privateMode=!state.privateMode;
    $("privateButton").setAttribute("aria-pressed",String(state.privateMode));
    $("privateStatus").hidden=!state.privateMode;
    $("privateButton").textContent=state.privateMode?"Private on":"Private";
    if(state.privateMode){state.privateBookmarks=[...state.bookmarks];state.privateHistory=[...state.history];state.bookmarks=[];state.history=[];toast("Private session started. Visits won't be saved.");}
    else{state.bookmarks=state.privateBookmarks||state.bookmarks;state.history=state.privateHistory||state.history;delete state.privateBookmarks;delete state.privateHistory;toast("Private session ended.");}
  };
  $("openExternalButton").onclick=$("frameHelpOpenButton").onclick=openExternal;
  $("addShortcutButton").onclick=addShortcut;
  $("pageFrame").addEventListener("load",handleFrameLoad);
  window.addEventListener("keydown",e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="l"){e.preventDefault();$("addressInput").focus();$("addressInput").select();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="t"){e.preventDefault();createTab();}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="w"&&state.tabs.length>1){e.preventDefault();closeTab(state.activeId);}
    if(e.key==="Escape"&&state.panel)closePanel();
  });
}
init();
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
