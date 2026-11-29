// Writes public/firebase-config.js from environment variables (for CI / Vercel / GitHub Pages builds).
// Skips if the env vars are not set (local development uses your own public/firebase-config.js).
import { writeFileSync, existsSync, mkdirSync } from "node:fs";

const e = process.env;
const need = ["FIREBASE_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_APP_ID", "RECAPTCHA_ENTERPRISE_SITE_KEY"];
const missing = need.filter((k) => !e[k]);
if (missing.length) {
  console.log(existsSync("public/firebase-config.js")
    ? "write-config: using existing public/firebase-config.js"
    : "write-config: env vars not set (" + missing.join(", ") + "); the app will show a setup message.");
  process.exit(0);
}
const cfg = {
  firebase: {
    apiKey: e.FIREBASE_API_KEY,
    authDomain: e.FIREBASE_AUTH_DOMAIN || e.FIREBASE_PROJECT_ID + ".firebaseapp.com",
    projectId: e.FIREBASE_PROJECT_ID,
    storageBucket: e.FIREBASE_STORAGE_BUCKET || e.FIREBASE_PROJECT_ID + ".firebasestorage.app",
    messagingSenderId: e.FIREBASE_MESSAGING_SENDER_ID || "",
    appId: e.FIREBASE_APP_ID
  },
  recaptchaEnterpriseSiteKey: e.RECAPTCHA_ENTERPRISE_SITE_KEY,
  appCheckDebugToken: ""   // never put a debug token on a public site
};
mkdirSync("public", { recursive: true });
writeFileSync("public/firebase-config.js", "window.KANPE_FIREBASE_CONFIG = " + JSON.stringify(cfg, null, 2) + ";\n");
console.log("write-config: wrote public/firebase-config.js");
