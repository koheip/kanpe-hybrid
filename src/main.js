import "./style.css";
import { KANPE_SVG } from "./kanpe.js";
import { t, SAMPLE } from "./i18n.js";
import { buildSuggestPrompt, parseSuggestions } from "./prompts.js";
import { Listener, speechSupported } from "./speech.js";
import { CLOUD_MODEL, initFirebase, readConfig, deviceAvailability, prepareDevice, streamSuggestions } from "./ai.js";

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem("kanpe." + k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("kanpe." + k, v); } catch { /* storage unavailable */ } }
};

// ---------- state ----------
const state = {
  lang: store.get("lang", "en"),
  mode: store.get("mode", "hybrid"),          // hybrid | cloud | device
  speaker: "them",                            // who is speaking now (for speech recognition)
  typeWho: "them",
  lines: [],                                  // { id, who: "them" | "me", text }
  cards: [],
  pinned: "",
  generating: false,
  pending: false,
  lastSource: null,
  stats: { on_device: 0, in_cloud: 0 },
  device: "checking",                         // checking | unsupported | unavailable | downloadable | downloading | available | ready | failed
  deviceErr: "",
  progress: 0,
  listening: false,
  firebaseOk: false
};
let nextId = 1;
let suggestTimer = null;
let lastStart = 0;
let ctrl = null;
const MIN_GAP_MS = 2500;   // do not start generations closer than this (saves calls while people keep talking)

// ---------- mascot ----------
for (const id of ["kpHead", "kpBig"]) $(id).innerHTML = KANPE_SVG;
function mood(m) { for (const id of ["kpHead", "kpBig"]) $(id).setAttribute("class", "kp kp-" + m); }

// ---------- language ----------
function applyLang() {
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(state.lang, el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-ph]")) el.placeholder = t(state.lang, el.dataset.i18nPh);
  for (const b of document.querySelectorAll(".lang button")) b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang));
  $("speechLang").value = store.get("speechLang", state.lang === "ja" ? "ja-JP" : "en-US");
  if (!readConfig()) showBanner(t(state.lang, "errConfig"));
  render();
}
for (const b of document.querySelectorAll(".lang button")) {
  b.addEventListener("click", () => {
    state.lang = b.dataset.lang;
    store.set("lang", state.lang);
    store.set("speechLang", state.lang === "ja" ? "ja-JP" : "en-US");
    if (state.listening) { listener.stop(); listener.start($("speechLang").value); }
    applyLang();
    checkDevice();
  });
}
$("speechLang").addEventListener("change", () => {
  store.set("speechLang", $("speechLang").value);
  if (state.listening) { listener.stop(); listener.start($("speechLang").value); }
});

// ---------- inference mode and on-device model ----------
$("cloudModel").textContent = CLOUD_MODEL;
for (const b of document.querySelectorAll("#modeSeg button")) {
  b.addEventListener("click", () => { state.mode = b.dataset.mode; store.set("mode", state.mode); checkDevice(); });
}

let readyKey = "";   // the on-device model is prepared per (mode, language)
async function checkDevice() {
  if (state.device === "downloading") { render(); return; }
  if (state.device === "ready" && readyKey === state.mode + ":" + state.lang) { render(); return; }
  state.device = "checking";
  render();
  state.device = await deviceAvailability(state.lang);
  render();
}

$("btnPrepare").addEventListener("click", async () => {
  if (!ensureFirebase()) return;
  state.device = "downloading";
  state.progress = 0;
  render();
  try {
    // initializeDeviceModel() must run from a user gesture; this click is that gesture.
    await prepareDevice(state.mode, state.lang, (p) => { state.progress = Math.round(p * 100); render(); });
    state.device = "ready";
    readyKey = state.mode + ":" + state.lang;
  } catch (e) {
    state.device = "failed";
    state.deviceErr = (e && e.message) || String(e);
  }
  render();
});

// ---------- speech ----------
const listener = new Listener({
  onFinal: (text) => addLine(state.speaker, text),
  onInterim: (text) => { $("interim").textContent = text; if (text) mood("listen"); },
  onState: (on) => { state.listening = on; render(); },
  onError: (kind) => { showBanner(t(state.lang, kind === "denied" ? "micDenied" : "noSpeech")); state.listening = false; render(); }
});
$("btnMic").addEventListener("click", () => {
  if (state.listening) { listener.stop(); state.listening = false; render(); return; }
  if (!speechSupported()) { showBanner(t(state.lang, "noSpeech")); return; }
  listener.start($("speechLang").value);
});
for (const b of document.querySelectorAll(".speaker .seg button")) b.addEventListener("click", () => { state.speaker = b.dataset.who; render(); });
for (const b of document.querySelectorAll("#typeWho button")) b.addEventListener("click", () => { state.typeWho = b.dataset.who; render(); });

// ---------- conversation ----------
function addLine(who, text) {
  text = String(text).trim();
  if (!text) return;
  state.lines.push({ id: nextId++, who, text });
  if (state.lines.length > 200) state.lines.shift();
  render();
  if (who === "them") scheduleSuggest(600);
}
$("typeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  addLine(state.typeWho, $("typeText").value);
  $("typeText").value = "";
});
$("btnSample").addEventListener("click", () => {
  state.lines = [];
  for (const l of SAMPLE[state.lang] || SAMPLE.en) state.lines.push({ id: nextId++, ...l });
  render();
  scheduleSuggest(0);
});
$("btnClear").addEventListener("click", () => {
  if (ctrl) ctrl.abort();
  state.lines = []; state.cards = []; state.pinned = ""; state.lastSource = null; state.pending = false;
  mood("idle");
  render();
});
$("btnSuggest").addEventListener("click", () => scheduleSuggest(0, true));
$("notes").value = store.get("notes", "");
$("myName").value = store.get("myName", "");
$("notes").addEventListener("change", () => store.set("notes", $("notes").value));
$("myName").addEventListener("change", () => store.set("myName", $("myName").value));

// ---------- suggestions (Firebase AI Logic) ----------
function ensureFirebase() {
  if (state.firebaseOk) return true;
  try { state.firebaseOk = initFirebase(); } catch (e) { showBanner(t(state.lang, "errGen", { e: e.message || e })); return false; }
  if (!state.firebaseOk) showBanner(t(state.lang, "errConfig"));
  return state.firebaseOk;
}

function scheduleSuggest(delay, force = false) {
  clearTimeout(suggestTimer);
  if (!state.lines.length) return;
  if (state.generating) { state.pending = true; return; }
  const wait = force ? delay : Math.max(delay, MIN_GAP_MS - (Date.now() - lastStart));
  suggestTimer = setTimeout(generate, wait);
}

async function generate() {
  if (!state.lines.length || !ensureFirebase()) return;
  if (state.mode === "device" && state.device !== "ready") { showBanner(t(state.lang, "errDeviceOnly")); return; }
  hideBanner();
  state.generating = true;
  state.pending = false;
  lastStart = Date.now();
  ctrl = new AbortController();
  const my = ctrl;
  mood("think");
  render();
  const prompt = buildSuggestPrompt({ lines: state.lines, notes: $("notes").value, myName: $("myName").value, lang: state.lang });
  let shown = false;
  try {
    const r = await streamSuggestions({
      modeKey: state.mode, lang: state.lang, prompt, signal: my.signal,
      onText: (text) => {
        const cards = parseSuggestions(text);
        if (cards.length) { state.cards = cards; shown = true; mood("answer"); render(); }
      }
    });
    if (my.signal.aborted) return;
    const cards = parseSuggestions(r.text);
    if (cards.length) state.cards = cards;
    state.lastSource = { source: r.source, firstMs: r.firstMs, totalMs: r.totalMs };
    if (state.stats[r.source] != null) state.stats[r.source]++;
    mood(shown ? "answer" : "idle");
  } catch (e) {
    if (my.signal.aborted) return;
    showBanner(t(state.lang, "errGen", { e: (e && e.message) || String(e) }));
    mood("idle");
  } finally {
    if (ctrl === my) { state.generating = false; ctrl = null; }
    render();
    if (state.pending) scheduleSuggest(0);
  }
}

// ---------- pin / copy ----------
function pin(text) {
  state.pinned = text;
  mood("happy");
  setTimeout(() => mood(state.generating ? "think" : "idle"), 1600);
  render();
}
$("btnUnpin").addEventListener("click", () => { state.pinned = ""; render(); });
$("btnCopyPin").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(state.pinned); $("btnCopyPin").textContent = t(state.lang, "copied"); setTimeout(render, 1200); } catch { /* clipboard blocked */ }
});

// ---------- banner ----------
function showBanner(msg) { $("banner").textContent = msg; $("banner").hidden = false; }
function hideBanner() { $("banner").hidden = true; }

// ---------- render ----------
function render() {
  const L = state.lang;
  // controls
  $("btnMic").classList.toggle("on", state.listening);
  $("micLabel").textContent = t(L, state.listening ? "stop" : "listen");
  $("recPill").classList.toggle("on", state.listening);
  $("recText").textContent = t(L, state.listening ? "listening" : "stopped");
  for (const b of document.querySelectorAll(".speaker .seg button")) b.setAttribute("aria-pressed", String(b.dataset.who === state.speaker));
  for (const b of document.querySelectorAll("#typeWho button")) b.setAttribute("aria-pressed", String(b.dataset.who === state.typeWho));
  for (const b of document.querySelectorAll("#modeSeg button")) b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode));

  // device status
  const devText = {
    checking: "…",
    unsupported: t(L, "devUnsupported"),
    unavailable: t(L, "devUnavailable"),
    downloadable: t(L, "devDownloadable"),
    downloading: t(L, "devDownloading", { p: state.progress }),
    available: t(L, "devAvailable"),
    ready: t(L, "devReady"),
    failed: t(L, "devFailed", { e: state.deviceErr })
  }[state.device] || "";
  $("devStatus").textContent = devText;
  $("devProgress").hidden = state.device !== "downloading";
  $("devBar").style.width = state.progress + "%";
  const canPrepare = ["downloadable", "available", "failed"].includes(state.device) && state.mode !== "cloud";
  $("btnPrepare").disabled = !canPrepare;
  $("btnPrepare").textContent = t(L, state.device === "downloading" ? "preparing" : "prepare");

  // bubble
  $("bubble").textContent = state.generating ? t(L, "helloThinking")
    : state.cards.length ? t(L, "helloDone")
    : state.listening ? t(L, "helloListening") : t(L, "hello");

  // pinned
  $("pin").hidden = !state.pinned;
  $("pinText").textContent = state.pinned;
  $("btnCopyPin").textContent = t(L, "copy");

  // cards
  const cards = $("cards");
  cards.innerHTML = "";
  if (!state.cards.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = state.generating ? t(L, "thinking") : t(L, "emptySuggestions");
    cards.appendChild(li);
  } else {
    state.cards.forEach((c, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "card";
      b.innerHTML = `<span class="num">${i + 1}</span><span class="txt"><span></span></span>`;
      b.querySelector(".txt span").textContent = c;
      b.addEventListener("click", () => pin(c));
      li.appendChild(b);
      cards.appendChild(li);
    });
  }

  // which engine answered
  const s = state.lastSource;
  $("sourceLine").hidden = !s;
  if (s) {
    const label = s.source === "on_device" ? t(L, "onDevice") + " · Gemini Nano"
      : s.source === "in_cloud" ? t(L, "inCloud") + " · " + CLOUD_MODEL : t(L, "unknownSrc");
    $("sourceLine").innerHTML = `<span class="badge ${s.source}"></span><span class="ms"></span>`;
    $("sourceLine").querySelector(".badge").textContent = label;
    const parts = [];
    if (s.firstMs != null) parts.push(t(L, "firstToken", { ms: Math.round(s.firstMs) }));
    parts.push(t(L, "total", { ms: Math.round(s.totalMs) }));
    $("sourceLine").querySelector(".ms").textContent = parts.join(" · ");
  }
  $("stats").textContent = t(L, "stats", { d: state.stats.on_device, c: state.stats.in_cloud });

  // transcript (newest first)
  const log = $("log");
  log.innerHTML = "";
  if (!state.lines.length) {
    const li = document.createElement("li");
    li.className = "hint";
    li.textContent = t(L, "emptyTranscript");
    log.appendChild(li);
  }
  for (const l of [...state.lines].reverse()) {
    const li = document.createElement("li");
    li.className = l.who;
    const who = document.createElement("button");
    who.type = "button";
    who.className = "who";
    who.textContent = t(L, l.who);
    who.addEventListener("click", () => { l.who = l.who === "me" ? "them" : "me"; render(); });
    const say = document.createElement("div");
    say.className = "say";
    say.textContent = l.text;
    li.append(who, say);
    log.appendChild(li);
  }
}

// ---------- start ----------
if (!readConfig()) showBanner(t(state.lang, "errConfig"));
else { try { state.firebaseOk = initFirebase(); } catch (e) { showBanner(t(state.lang, "errGen", { e: e.message || e })); } }
applyLang();
checkDevice();
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) scheduleSuggest(0, true);
});
