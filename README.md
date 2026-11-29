# Kanpe — real-time reply suggestions with Firebase AI Logic hybrid inference

**Kanpe** (カンペ, Japanese for "cue card") listens to a conversation and, when the other person finishes speaking, shows **three things you could say next**. It runs **Gemini Nano on your device** through **Firebase AI Logic hybrid inference**, and seamlessly **falls back to Gemini in the cloud** when on-device AI is not available.

- Live demo: `https://koheip.github.io/kanpe-hybrid/` (or your Vercel URL)
- No login, no payment, no limits set by the app.

## Value proposition

Many people freeze in conversations: a meeting with a senior colleague, a first chat with a new teammate, small talk in a second language, or simply social anxiety. Kanpe acts like a friend whispering cue cards:

- **Fast**: suggestions stream in while the moment is still alive. On-device inference has no network round trip.
- **Private by default**: with on-device AI, the conversation never leaves your computer — which matters for something as personal as a live conversation.
- **Always works**: if the device can't run Gemini Nano (older hardware, mobile, unsupported browser), Firebase AI Logic transparently uses a cloud model, so everyone gets suggestions.
- **Free to run**: on-device inference costs nothing, so the app can scale without per-request cost for most desktop users.

## How Kanpe uses Firebase AI Logic

All AI calls go through the Firebase AI Logic client SDK (`firebase/ai`, JS SDK v13.4.0). See [`src/ai.js`](src/ai.js).

```js
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";

const ai = getAI(app, { backend: new GoogleAIBackend() });   // Gemini Developer API
const model = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,                      // hybrid: on-device first, cloud fallback
  onDeviceParams: { createOptions: {
    expectedInputs:  [{ type: "text", languages: ["en"] }],   // "ja" when the UI is Japanese
    expectedOutputs: [{ type: "text", languages: ["en"] }]
  } },
  inCloudParams: { model: "gemini-3.5-flash-lite", generationConfig: { maxOutputTokens: 256 } }
});

// Triggered by the "Prepare on-device AI" button (a user gesture is required; may download Gemini Nano).
await model.initializeDeviceModel((progress) => showProgress(progress));

// One single-turn prompt (on-device inference supports single-turn generation, not chat).
const result = await model.generateContentStream(prompt);
for await (const chunk of result.stream) {
  render(chunk.text());
  showEngine(chunk.inferenceSource);                         // "on_device" or "in_cloud"
}
```

- **Hybrid inference**: the default mode is `PREFER_ON_DEVICE`. Users can also choose **Cloud only** (`ONLY_IN_CLOUD`) or **On-device only** (`ONLY_ON_DEVICE`) to compare.
- **Which engine answered**: every generation shows a badge — **On-device · Gemini Nano** (green) or **Cloud · gemini-3.5-flash-lite** (blue) — with time to first words and total time, read from `inferenceSource` on the streamed response.
- **Single-turn prompt**: the recent transcript (last 12 lines, up to 1,500 characters) and your notes are packed into one prompt, so the exact same prompt works on-device (9,216-token limit) and in the cloud. The prompt is ported from Kanpe's original server-side prompt and asks for exactly 3 lines in different directions (acknowledge / ask a follow-up / propose a next step).
- **Firebase App Check**: initialized with the **reCAPTCHA Enterprise** provider before any AI call ([`src/ai.js`](src/ai.js)). For local development you can use an App Check **debug token**.

## Features

- 🎙️ Live speech recognition (Chrome Web Speech API) in **English (en-US)** or **Japanese (ja-JP)**
- 💬 Three reply suggestions, streamed, after the other person finishes a sentence (or press **Suggest replies** / Ctrl+Enter)
- 📌 Tap a suggestion to pin it while you speak; copy it with one click
- 🧠 Hybrid AI engine switch (Hybrid / Cloud only / On-device only) with download progress for Gemini Nano
- 🏷️ "On-device" / "Cloud" badge and latency for every generation, plus a session counter
- 📝 Notes (who you are talking to, your goal) and your name to personalize suggestions
- ⌨️ Type lines manually or load a sample conversation — no microphone needed to try it
- 🌐 UI in **English** (default) and **Japanese**; light/dark theme follows your system
- 🙂 Kanpe, an animated cue-card mascot that listens, writes, and celebrates

## Supported environments

| | Requirement |
|---|---|
| On-device inference (Gemini Nano) | **Desktop Chrome 139 or later** (Firebase AI Logic requirement for hybrid inference on Web), Windows 10/11, macOS 13+, Linux, or ChromeOS on Chromebook Plus. At least 22 GB free storage on the Chrome profile volume; GPU with more than 4 GB VRAM, or 16 GB RAM and 4+ CPU cores; an unmetered connection for the first model download. |
| Japanese on-device | Chrome 149 or later (Gemini Nano supports English, Spanish, Japanese, German and French from Chrome 149). On older Chrome, Japanese falls back to the cloud. |
| If on-device AI does not appear | In older Chrome versions, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, restart Chrome, and check `chrome://on-device-internals`. |
| Everything else (cloud fallback) | Any modern browser. Speech recognition needs Chrome or Edge; other browsers can type lines instead. |

## Setup

### 1. Firebase project and Firebase AI Logic
1. Open the [Firebase console](https://console.firebase.google.com/) and create a project (Google Analytics is not needed).
2. Go to **AI Services > AI Logic** and click **Get started**. Choose the **Gemini Developer API** (no billing required to start).
3. Follow the guided workflow. It enables the required APIs and turns on **App Check enforcement** for AI Logic.

### 2. Register the web app
1. **Project settings > General > Your apps > Add app > Web**. Name it `kanpe-hybrid`.
2. Copy the `firebaseConfig` values.

### 3. App Check with reCAPTCHA Enterprise
1. In the Google Cloud console for the same project, open **Security > reCAPTCHA** and create a **Website** key. Add your domains: `koheip.github.io` and/or your Vercel domain. (Do **not** add `localhost`; use a debug token for local development.)
2. In the Firebase console, **App Check > Apps**, select the web app, choose **reCAPTCHA Enterprise**, and paste the site key. Save.
3. **App Check > APIs**: make sure **Firebase AI Logic** is enforced.

### 4. Debug token (local development / judging)
1. Set `appCheckDebugToken: true` in `public/firebase-config.js` and run the app locally once (step 5). The App Check SDK prints a debug token in the browser console.
2. Register it in **App Check > Apps > (your web app) ⋮ > Manage debug tokens**.
3. Replace `true` with that token string in `public/firebase-config.js`, so the same token is reused. **Never** use a debug token on the public site.

### 5. Run locally
```bash
git clone https://github.com/koheip/kanpe-hybrid.git
cd kanpe-hybrid
npm install
cp firebase-config.example.js public/firebase-config.js   # then fill in your values
npm run dev        # http://localhost:5173
npm test           # unit tests for the prompt builder and parser
```
`public/firebase-config.js` is in `.gitignore`. Only the example file is committed.

## Deploy (static hosting)

### GitHub Pages (recommended)
1. Push the repository to GitHub (public).
2. **Settings > Secrets and variables > Actions**, add: `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`, `FIREBASE_MESSAGING_SENDER_ID`, `RECAPTCHA_ENTERPRISE_SITE_KEY`.
3. **Settings > Pages > Source: GitHub Actions**. The workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) tests, builds, writes `firebase-config.js` from the secrets, and publishes `dist/`.

### Vercel
1. Import the repository in Vercel (framework: Other). `vercel.json` sets `npm run build` and `dist`.
2. Add the same five environment variables in **Project Settings > Environment Variables**.
3. Add the Vercel domain to the reCAPTCHA Enterprise key.

The Firebase web config is a public identifier (not a secret), but this repo still keeps it out of version control; access to Gemini is protected by App Check.

## Project structure

```
index.html                 UI
src/ai.js                  Firebase AI Logic: hybrid model, App Check, streaming, inference source
src/prompts.js             single-turn prompt (EN/JA) and suggestion parser
src/speech.js              Web Speech API wrapper (en-US / ja-JP)
src/i18n.js                English / Japanese UI text and sample conversations
src/main.js                app logic and rendering
src/kanpe.js, style.css    mascot and styles
scripts/write-config.mjs   writes public/firebase-config.js from env vars in CI
test/prompts.test.js       unit tests (node --test)
```

## What was built during the hackathon (Nov 11 – Nov 30, 2026)

Kanpe started as a personal project with an AWS backend (Lambda + Cognito) and a native iOS app. For #BuildHybridAI, I built **kanpe-hybrid**, a new web version, in this repository:

- Replaced the server-side generation API with **Firebase AI Logic hybrid inference** (on-device Gemini Nano + cloud Gemini fallback), called directly from the browser.
- Added **Firebase App Check** with reCAPTCHA Enterprise (and debug-token support for development).
- Rewrote the suggestion prompt as a **single-turn prompt** that works within on-device limits, in **English and Japanese**.
- Built the **engine switch** (Hybrid / Cloud only / On-device only), **Gemini Nano download flow** triggered by a user gesture, and **On-device / Cloud badges with latency** for every generation.
- New English-first UI with Japanese switch, en-US / ja-JP speech recognition, typing and a sample conversation so judges can try it without a microphone.
- Removed login, payments, and usage limits so it can be tried freely; static hosting on GitHub Pages / Vercel.

Carried over from the earlier project: the product idea, the Kanpe mascot artwork, and the general suggestion style.

## Disclosure: AI coding assistance

This project was built with the help of an AI coding assistant (Claude by Anthropic), which drafted code and documentation under my direction. I reviewed, tested, configured, and deployed everything myself.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Kohei Matsunobe. See [NOTICE](NOTICE).
