// Copy this file to public/firebase-config.js and fill in your values.
// public/firebase-config.js is listed in .gitignore and must NOT be committed.
//
// - firebase: the web app config from Firebase console > Project settings > Your apps.
// - recaptchaEnterpriseSiteKey: the reCAPTCHA Enterprise site key registered in App Check.
// - appCheckDebugToken: ONLY for local development (localhost). Leave it empty on a public site.
//   Set it to true once to make the SDK print a token in the browser console, register that token in
//   Firebase console > App Check > Apps > Manage debug tokens, then paste the token string here.
window.KANPE_FIREBASE_CONFIG = {
  firebase: {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
  },
  recaptchaEnterpriseSiteKey: "YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY",
  appCheckDebugToken: ""
};
