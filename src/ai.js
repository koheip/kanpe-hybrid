// Firebase AI Logic: hybrid inference (on-device Gemini Nano in Chrome, with cloud Gemini fallback).
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from "firebase/ai";

// Cloud model used when the on-device model is not available (or when the user picks "Cloud only").
// This is the default cloud fallback model of Firebase AI Logic for hybrid inference (JS SDK v13+).
export const CLOUD_MODEL = "gemini-3.5-flash-lite";

export const MODES = {
  hybrid: InferenceMode.PREFER_ON_DEVICE,
  cloud: InferenceMode.ONLY_IN_CLOUD,
  device: InferenceMode.ONLY_ON_DEVICE
};

let ai = null;
let ready = false;
const models = new Map();   // one model instance per (mode, language), because config is fixed per instance

// Read the config written by the user (public/firebase-config.js, never committed).
export function readConfig() {
  const c = globalThis.KANPE_FIREBASE_CONFIG;
  if (!c || !c.firebase || !c.firebase.apiKey || String(c.firebase.apiKey).startsWith("YOUR_")) return null;
  return c;
}

export function initFirebase() {
  if (ready) return true;
  const cfg = readConfig();
  if (!cfg) return false;
  const app = initializeApp(cfg.firebase);
  // App Check is required by Firebase AI Logic. For local development and judging, a debug token can be used.
  if (cfg.appCheckDebugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = cfg.appCheckDebugToken;
  if (cfg.recaptchaEnterpriseSiteKey) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(cfg.recaptchaEnterpriseSiteKey),
      isTokenAutoRefreshEnabled: true
    });
  }
  ai = getAI(app, { backend: new GoogleAIBackend() });
  ready = true;
  return true;
}

export function getModel(modeKey, lang) {
  const key = modeKey + ":" + lang;
  if (models.has(key)) return models.get(key);
  const langs = [lang === "ja" ? "ja" : "en"];
  const model = getGenerativeModel(ai, {
    mode: MODES[modeKey] || MODES.hybrid,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: "text", languages: langs }],
        expectedOutputs: [{ type: "text", languages: langs }]
      }
    },
    inCloudParams: {
      model: CLOUD_MODEL,
      generationConfig: { maxOutputTokens: 256, temperature: 0.7 }
    }
  });
  models.set(key, model);
  return model;
}

// What Chrome says about the on-device model, before we ask Firebase to use it.
// Returns "available" | "downloadable" | "downloading" | "unavailable" | "unsupported".
export async function deviceAvailability(lang) {
  const LM = globalThis.LanguageModel;
  if (!LM || typeof LM.availability !== "function") return "unsupported";
  try {
    const langs = [lang === "ja" ? "ja" : "en"];
    return await LM.availability({
      expectedInputs: [{ type: "text", languages: langs }],
      expectedOutputs: [{ type: "text", languages: langs }]
    });
  } catch {
    return "unavailable";
  }
}

// Must be called from a user gesture (button click). May download Gemini Nano the first time.
export async function prepareDevice(modeKey, lang, onProgress) {
  const model = getModel(modeKey === "cloud" ? "hybrid" : modeKey, lang);
  await model.initializeDeviceModel((p) => onProgress && onProgress(p));
}

// Stream 3 suggestions. Calls onText(fullTextSoFar) while streaming.
// Resolves with { text, source: "on_device" | "in_cloud" | "unknown", firstMs, totalMs }.
export async function streamSuggestions({ modeKey, lang, prompt, onText, signal }) {
  const model = getModel(modeKey, lang);
  const t0 = performance.now();
  let firstMs = null;
  let text = "";
  let source = "unknown";
  const result = await model.generateContentStream(prompt, signal ? { signal } : undefined);
  for await (const chunk of result.stream) {
    if (signal && signal.aborted) break;
    if (chunk.inferenceSource) source = chunk.inferenceSource;
    let piece = "";
    try { piece = chunk.text(); } catch { piece = ""; }
    if (!piece) continue;
    if (firstMs == null) firstMs = performance.now() - t0;
    text += piece;
    onText && onText(text);
  }
  if (source === "unknown") {
    try { const r = await result.response; if (r.inferenceSource) source = r.inferenceSource; } catch { /* stream already consumed */ }
  }
  return { text, source, firstMs, totalMs: performance.now() - t0 };
}

export const SOURCE = InferenceSource;
