// Speech recognition with Chrome's Web Speech API (webkitSpeechRecognition).
// Each final result becomes one line of the conversation. Interim text is shown while speaking.
export function speechSupported() {
  return !!(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
}

export class Listener {
  constructor({ onFinal, onInterim, onState, onError }) {
    this.cb = { onFinal, onInterim, onState, onError };
    this.want = false;
    this.rec = null;
    this.lang = "en-US";
  }

  start(lang) {
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SR) { this.cb.onError && this.cb.onError("unsupported"); return; }
    this.lang = lang;
    this.want = true;
    this._begin(SR);
  }

  _begin(SR) {
    const rec = new SR();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (r.isFinal) { if (text) this.cb.onFinal && this.cb.onFinal(text); }
        else interim += text;
      }
      this.cb.onInterim && this.cb.onInterim(interim);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { this.want = false; this.cb.onError && this.cb.onError("denied"); }
    };
    // Chrome stops recognition after a pause; restart while the user still wants to listen.
    rec.onend = () => {
      this.cb.onInterim && this.cb.onInterim("");
      if (this.want) setTimeout(() => { if (this.want) this._begin(SR); }, 250);
      else this.cb.onState && this.cb.onState(false);
    };
    this.rec = rec;
    try { rec.start(); this.cb.onState && this.cb.onState(true); } catch { /* already started */ }
  }

  stop() {
    this.want = false;
    try { this.rec && this.rec.stop(); } catch { /* ignore */ }
  }
}
