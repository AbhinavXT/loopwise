// Loopwise app only: what the phone does for the website's shared code. common/lw.js reads
// window.LW_PLATFORM as it loads, and its functions replace the browser's (LW.P).
// sync-site.sh loads this before common/lw.js on every page.
//
//   files and images   the system's save dialog, and the share sheet
//   read aloud         Android text-to-speech
//   live transcript    on-device speech recognition of the page's own audio
//   transcripts        of a finished recording, on the phone (Transcriber.kt)
//   recordings         copies in the backup folder
//   calendar           the calendar app's new-event screen
//   mock rounds        the timer notification, screen kept on, Do Not Disturb
//   the AI             Claude, Gemini, Groq or OpenAI-compatible, through the app, which
//                      keeps the API keys (AiInterviewer.kt)
(() => {
  const app = window.LoopwiseApp;
  if (!app) return;

  const b64 = blob => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
  let n = 0;
  const newId = p => p + Date.now().toString(36) + (++n);

  // Answers from the app arrive by request id.
  const waits = {};
  const wait = id => new Promise(res => { waits[id] = res; });
  const settle = (id, v) => { const w = waits[id]; delete waits[id]; if (w) w(v); };
  window.onLoopwiseAI = (id, ok, text) => settle(id, { ok, text });
  window.onLoopwiseTranscript = (id, json) => { let t; try { t = JSON.parse(json); } catch (e) { t = { error: 'Could not read the transcript.' }; } settle(id, t); };
  const spoken = {};
  // Library pages replace this with their own reader's handler; they don't use speak().
  window.onLoopwiseSpeech = (ev, id) => { if (ev === 'done' || ev === 'error') { const f = spoken[id]; delete spoken[id]; if (f) f(); } };

  // Live transcript: the page's microphone stream, downsampled to 16 kHz 16-bit PCM and
  // handed to the app a quarter of a second at a time.
  const lives = {};
  window.onLoopwiseLive = (id, json) => { const f = lives[id]; if (!f) return; try { f(JSON.parse(json)); } catch (e) {} };
  const pcmB64 = int16 => {
    const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  async function liveStart(stream, onText) {
    const id = newId('l');
    if (!app.liveStart(id)) throw new Error('A live transcript needs Android 13 or later with on-device speech recognition.');
    let ctx = null, src = null, proc = null, stopped = false;
    const stop = () => {
      if (stopped) return; stopped = true;
      try { proc?.disconnect(); src?.disconnect(); ctx?.close(); } catch (e) {}
      app.liveStop(id);
      setTimeout(() => { delete lives[id]; }, 8000);   // the last words arrive after the audio ends
    };
    lives[id] = u => { if (u.error) { onText({ error: u.error }); stop(); } else onText({ final: u.final || '', partial: u.partial || '' }); };
    ctx = new AudioContext();
    src = ctx.createMediaStreamSource(stream);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    const ratio = ctx.sampleRate / 16000;
    let pos = 0;   // where the next 16 kHz sample starts in the current buffer
    proc.onaudioprocess = e => {
      if (stopped) return;
      const f = e.inputBuffer.getChannelData(0), out = new Int16Array(Math.ceil(f.length / ratio) + 1);
      let k = 0;
      // Average each output sample's span of the input: a cheap low-pass before dropping samples.
      while (pos + ratio <= f.length) {
        const a = Math.floor(pos), b = Math.max(a + 1, Math.floor(pos + ratio));
        let s = 0;
        for (let i = a; i < b; i++) s += f[i];
        out[k++] = Math.max(-32768, Math.min(32767, Math.round(s / (b - a) * 32767)));
        pos += ratio;
      }
      pos = Math.max(0, pos - f.length);
      if (k) app.liveFeed(id, pcmB64(out.subarray(0, k)));
    };
    src.connect(proc); proc.connect(ctx.destination);   // the output stays silent
    return { stop };
  }

  async function transcribeFile(blob) {
    const data = await b64(blob), id = newId('t'), N = 512 * 1024;   // a multiple of 4: base64 pieces stay whole
    for (let k = 0; k * N < data.length || k === 0; k++) {
      if (!app.transcribeChunk(id, k, data.slice(k * N, (k + 1) * N))) return { error: 'Could not hand the recording over.' };
    }
    const p = wait(id);
    app.transcribe(id);
    return p;
  }

  const folder = () => { try { return !!JSON.parse(app.autoBackupInfo()).folder; } catch (e) { return false; } };

  window.LW_PLATFORM = {
    name: 'android',
    async saveFile(name, data) { app.saveFile(name, data instanceof Blob ? await data.text() : String(data)); },
    async saveImage(name, blob) { app.saveImage(name, await b64(blob)); },
    async shareImage(name, blob, text) { app.shareImage(name, await b64(blob), text || ''); },
    canSpeak: true,
    speak(text, { rate = 1, onend } = {}) { const id = newId('s'); if (onend) spoken[id] = onend; app.speak(text, id, rate); },
    stopSpeaking() { Object.keys(spoken).forEach(k => delete spoken[k]); app.stopSpeaking(); },
    canLive: !!app.liveAvailable?.(),
    liveNote: 'Live transcripts use the phone\'s own speech recognition: the audio stays on the phone.',
    liveStart,
    transcribeFile,
    async keepRecording(name, blob) { if (folder()) app.saveRecordingCopy(name, await b64(blob)); },
    dropRecording(name) { app.deleteRecordingCopy(name); },
    addToCalendar({ title, start, mins = 60, details = '', allDay = false }) {
      // All-day events are given at UTC midnight of their date.
      const at = allDay ? Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) : start.getTime();
      app.addToCalendar(JSON.stringify({ title, start: at, mins, details, allDay }));
    },
    mockState(state) { app.mockState(JSON.stringify(state)); },
    ai: {
      // Which provider and model, and which providers have a key; the keys stay in the app.
      config: () => JSON.parse(app.aiConfig()),
      setConfig: c => app.setAiConfig(JSON.stringify(c)),
      configured: () => !!app.aiConfigured(),
      setKey: k => app.setAiKey(k || ''),
      ask: p => { const id = newId('a'), r = wait(id); app.aiAsk(id, JSON.stringify(p)); return r; },
    },
  };
})();
