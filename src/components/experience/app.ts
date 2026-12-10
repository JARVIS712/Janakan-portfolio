import { GalaxyScene, webglAvailable, type SystemDef, type StoryStep } from './scene';

type Msg = { role: 'user' | 'assistant'; content: string };

const SEEN_KEY = 'jx:seen-story';
const VISITED_KEY = 'jx:visited';

type Voice = { src: string; segments: [number, number][] };
type Sfx = { buffer: AudioBuffer; from: number };

const PAD = 0.22;
const PAD_UNDER_VOICE = 0.1;

/** Where a decoded sound really starts: mp3 decoders put a few milliseconds of silence in front. */
function soundStart(buffer: AudioBuffer): number {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const limit = Math.min(buffer.length, Math.round(buffer.sampleRate * 0.2));
  for (let i = 0; i < limit; i++) {
    if (channels.some((data) => Math.abs(data[i]) > 0.0015)) return Math.max(0, i - buffer.sampleRate * 0.001) / buffer.sampleRate;
  }
  return 0;
}

/**
 * Soft ambient pad and a small chime, synthesised in the browser, plus the recorded narration and
 * the click sounds (made with ElevenLabs by scripts/sound-effects.mjs).
 */
class Ambience {
  private ctx?: AudioContext;
  private master?: GainNode;
  private voiceBytes?: Promise<ArrayBuffer | null>;
  private voiceDecoded?: Promise<void>;
  private voice: AudioBuffer | null = null;
  private line?: { source: AudioBufferSourceNode; gain: GainNode };
  private sounds = new Map<string, Sfx>();
  on = false;

  start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      filter.connect(this.master).connect(this.ctx.destination);
      for (const [f, d] of [[110, -6], [164.81, 4], [220.5, 0], [329.6, 7]] as const) {
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = d;
        const g = this.ctx.createGain();
        g.gain.value = f > 300 ? 0.05 : 0.18;
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = 0.05 + Math.random() * 0.08;
        const lg = this.ctx.createGain();
        lg.gain.value = 0.06;
        lfo.connect(lg).connect(g.gain);
        o.connect(g).connect(filter);
        o.start(); lfo.start();
      }
      this.decodeVoice();
    }
    void this.ctx.resume();
    this.padTo(PAD, 1.2);
    this.on = true;
  }

  stop() {
    this.hush();
    this.padTo(0, 0.4);
    this.on = false;
  }

  private padTo(level: number, time: number, at = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    if (!at) this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(level, t, time);
  }

  chime() {
    if (!this.on || !this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 880 + Math.random() * 220;
    g.gain.value = 0;
    g.gain.setTargetAtTime(0.08, this.ctx.currentTime, 0.01);
    g.gain.setTargetAtTime(0, this.ctx.currentTime + 0.08, 0.4);
    o.connect(g).connect(this.ctx.destination);
    o.start();
    o.stop(this.ctx.currentTime + 2);
  }

  /** Downloads and decodes the click sounds ahead of time, so the first click isn't silent. */
  loadSfx(urls: Record<string, string>) {
    let decoder: BaseAudioContext;
    try {
      // decoding needs no sound to be playing, so it can happen before the visitor clicks anything
      decoder = new OfflineAudioContext(2, 1, 44100);
    } catch {
      return;
    }
    for (const [name, url] of Object.entries(urls)) {
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((bytes) => decoder.decodeAudioData(bytes))
        .then((buffer) => { this.sounds.set(name, { buffer, from: soundStart(buffer) }); })
        .catch(() => {});
    }
  }

  /** Plays one of the click sounds, if sound is on. Returns whether it played. */
  sfx(name: string, level = 1): boolean {
    const sound = this.sounds.get(name);
    if (!this.on || !this.ctx || !sound) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = sound.buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(this.ctx.destination);
    source.start(0, sound.from);
    return true;
  }

  /** Starts downloading the narration, so it is ready when the story starts. */
  loadVoice(src: string) {
    this.voiceBytes ??= fetch(src).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    this.decodeVoice();
  }

  private decodeVoice() {
    if (!this.ctx || !this.voiceBytes || this.voiceDecoded) return;
    const ctx = this.ctx;
    this.voiceDecoded = this.voiceBytes
      .then((bytes) => (bytes ? ctx.decodeAudioData(bytes) : null))
      .catch(() => null)
      .then((buffer) => { this.voice = buffer; });
  }

  /** Waits for the narration to be decoded, for at most `ms`. */
  voiceReady(ms: number): Promise<void> {
    if (!this.voiceDecoded || this.voice) return Promise.resolve();
    return Promise.race([this.voiceDecoded, new Promise<void>((done) => setTimeout(done, ms))]);
  }

  /** Says one line of the narration after `delay` seconds. Returns how long the line is, or 0 if it can't play. */
  say(from: number, to: number, delay: number): number {
    if (!this.on || !this.ctx || !this.voice) return 0;
    this.hush();
    const length = Math.max(0, Math.min(to, this.voice.duration) - from);
    if (!length) return 0;
    const source = this.ctx.createBufferSource();
    source.buffer = this.voice;
    // short fades at both ends, so a line cut from the middle of a phrase doesn't click
    const gain = this.ctx.createGain();
    const at = this.ctx.currentTime + delay;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + 0.02);
    gain.gain.setValueAtTime(1, Math.max(at + 0.02, at + length - 0.04));
    gain.gain.linearRampToValueAtTime(0, at + length);
    source.connect(gain).connect(this.ctx.destination);
    source.start(at, from, length);
    const line = { source, gain };
    source.onended = () => { if (this.line === line) this.line = undefined; };
    this.line = line;
    // the pad steps back while the voice speaks
    this.padTo(PAD_UNDER_VOICE, 0.25);
    this.padTo(PAD, 0.9, delay + length);
    return length;
  }

  /** Stops the line being said, if any. */
  hush() {
    if (!this.line || !this.ctx) return;
    const { source, gain } = this.line;
    const now = this.ctx.currentTime;
    source.onended = null;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.04);
    try { source.stop(now + 0.05); } catch { /* not started yet */ }
    this.line = undefined;
    if (this.on) this.padTo(PAD, 0.6);
  }
}

export function initExperience() {
  const root = document.querySelector<HTMLElement>('[data-xp]');
  if (!root) return;
  if (!webglAvailable()) {
    document.documentElement.classList.add('no-xp');
    return;
  }

  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];

  const defs: SystemDef[] = JSON.parse(root.dataset.systems!);
  const story: StoryStep[] = JSON.parse(root.dataset.story!);
  const tourIds: string[] = JSON.parse(root.dataset.tour!);
  const founders: string[] = JSON.parse(root.dataset.founders!);
  const voice: Voice | null = root.dataset.voice ? JSON.parse(root.dataset.voice) : null;
  const sfx: Record<string, string> | null = root.dataset.sfx ? JSON.parse(root.dataset.sfx) : null;

  const scene = new GalaxyScene($<HTMLCanvasElement>('.xp__canvas'), $('.xp__labels'), $('.xp__plabels'), defs);
  const audio = new Ambience();

  const gate = $('[data-gate]');
  const storyLayer = $('[data-story-layer]');
  const caption = $('[data-caption]');
  const panel = $('[data-panel]');
  const soundBtn = $('[data-sound]');
  const toast = $('[data-toast]');
  const askForm = $<HTMLFormElement>('[data-ask]');
  const input = $<HTMLInputElement>('#ask-input');
  const chat = $('[data-chat]');
  const log = $('[data-log]');
  const chatToggle = $('[data-chat-toggle]');
  const question = $('[data-q]');
  const tourBtn = $('[data-tour-btn]');

  /* ---------- gate & story ---------- */

  let storyTimer = 0;
  let storyRunning = false;

  scene.gate();
  // build the face and the brain while the visitor reads the gate
  setTimeout(() => void scene.prepare(), 300);
  if (sfx) setTimeout(() => audio.loadSfx(sfx), 700);
  if (voice) setTimeout(() => audio.loadVoice(voice.src), 1200);
  if (localStorage.getItem(SEEN_KEY)) $('[data-enter]').lastChild!.textContent = ' Watch the story again';

  function setSound(on: boolean) {
    if (on) audio.start(); else audio.stop();
    soundBtn.setAttribute('aria-pressed', String(on));
  }

  let storyRun = 0;

  async function playStory() {
    const run = ++storyRun;
    storyRunning = true;
    clearTimeout(storyTimer);
    gate.classList.add('is-gone');
    storyLayer.hidden = false;
    root.classList.remove('is-explore');
    if (voice && audio.on) {
      audio.loadVoice(voice.src);
      await audio.voiceReady(2000);
      if (run !== storyRun || !storyRunning) return;
    }
    let i = 0;
    const step = () => {
      if (!storyRunning || run !== storyRun) return;
      if (i >= story.length) return enterExplore();
      const at = i++;
      const s = story[at];
      caption.classList.remove('is-in');
      setTimeout(() => { caption.textContent = s.text; caption.classList.add('is-in'); }, 350);
      scene.applyStep(s);
      // the line starts with its caption, and the step lasts until it has been said
      const line = voice?.segments[at];
      const said = line ? audio.say(line[0], line[1], 0.35) : 0;
      storyTimer = window.setTimeout(step, said ? Math.max(s.ms, 350 + said * 1000 + 450) : s.ms);
    };
    step();
  }

  function enterExplore() {
    storyRunning = false;
    clearTimeout(storyTimer);
    audio.hush();
    localStorage.setItem(SEEN_KEY, '1');
    gate.classList.add('is-gone');
    storyLayer.hidden = true;
    caption.classList.remove('is-in');
    scene.explore();
    root.classList.add('is-explore');
    const hash = location.hash.slice(1);
    if (hash && defs.some((d) => d.id === hash && !d.hidden)) setTimeout(() => open(hash), 900);
  }

  $('[data-enter]').addEventListener('click', () => { setSound(true); audio.sfx('enter'); playStory(); });
  $$('[data-skip-story]').forEach((b) => b.addEventListener('click', enterExplore));
  $('[data-replay]').addEventListener('click', () => { close(); stopTour(); playStory(); });
  soundBtn.addEventListener('click', () => setSound(!audio.on));

  /* ---------- progress & hidden star ---------- */

  const visited = new Set<string>(JSON.parse(sessionStorage.getItem(VISITED_KEY) ?? '[]'));
  function renderProgress() {
    const count = founders.filter((f) => visited.has(f)).length;
    $('[data-visited]').textContent = String(count);
    $$('.dots i').forEach((d, i) => d.classList.toggle('on', i < count));
    const done = count === founders.length;
    $('.progress').classList.toggle('is-done', done);
    if (done) scene.revealNode('first-light');
    return done;
  }
  renderProgress();

  function markVisited(id: string) {
    if (!founders.includes(id) || visited.has(id)) return;
    visited.add(id);
    sessionStorage.setItem(VISITED_KEY, JSON.stringify([...visited]));
    if (renderProgress()) showToast('A hidden star appeared: First light');
  }

  let toastTimer = 0;
  function showToast(text: string) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 4200);
  }

  /* ---------- focus & panel ---------- */

  let current: string | null = null;

  function open(id: string) {
    if (!root.classList.contains('is-explore')) return;
    current = id;
    scene.focus(id);
    if (!audio.sfx('open')) audio.chime();
    panel.hidden = false;
    root.classList.add('has-panel');
    $$('[data-for]').forEach((a) => (a.hidden = a.dataset.for !== id));
    panel.scrollTop = 0;
    markVisited(id);
    history.replaceState(null, '', `#${id}`);
  }

  function close() {
    if (!current) return;
    current = null;
    scene.focus(null);
    panel.hidden = true;
    root.classList.remove('has-panel');
    history.replaceState(null, '', location.pathname);
  }

  $$('[data-node]').forEach((el) => el.addEventListener('click', () => { stopTour(); open(el.dataset.node!); }));
  scene.onPick = (id) => { stopTour(); if (id === current) return; open(id); };

  // ?debug: let automated checks drive the story without waiting on a slow GPU
  if (new URLSearchParams(location.search).has('debug')) {
    scene.maxDt = 1;
    Object.assign(window, { __xp: { scene, story, voice, audio, open, close, enterExplore, playStory } });
  }
  function pullBack() {
    stopTour();
    if (current) audio.sfx('close');
    close();
  }
  $('[data-back]').addEventListener('click', pullBack);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') pullBack(); });

  // A soft tap for every other button and link. Opening a star, pulling back and stepping in have
  // their own sounds. This runs after a button's own handler, so turning sound on taps once.
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest('button, a[href], summary, [role="button"]');
    if (!el || el.closest('[data-node], [data-back], [data-enter]')) return;
    audio.sfx('tap');
  });

  /* ---------- guided tour ---------- */

  let tourTimer = 0;
  let touring = false;
  function stopTour() {
    if (!touring) return;
    touring = false;
    clearTimeout(tourTimer);
    tourBtn.textContent = 'Show me around';
  }
  function runTour(i = 0) {
    if (!touring) return;
    if (i >= tourIds.length) { stopTour(); close(); return; }
    open(tourIds[i]);
    tourTimer = window.setTimeout(() => runTour(i + 1), 6500);
  }
  tourBtn.addEventListener('click', () => {
    if (touring) { stopTour(); close(); return; }
    touring = true;
    tourBtn.textContent = 'Stop the tour';
    runTour(0);
  });
  $('.xp__canvas').addEventListener('pointerdown', stopTour);

  /* ---------- AI chat ---------- */

  const history_: Msg[] = [];
  let busy = false;

  function bubble(role: 'user' | 'ai', text: string) {
    const el = document.createElement('div');
    el.className = `msg msg--${role}`;
    el.textContent = text;
    log.append(el);
    chat.scrollTop = chat.scrollHeight;
    return el;
  }

  async function ask(q: string) {
    q = q.trim();
    if (!q || busy) return;
    busy = true;
    stopTour();
    close();
    chat.hidden = false;
    root.classList.add('has-chat');
    chatToggle.hidden = false;
    chatToggle.textContent = 'Hide the conversation';
    question.hidden = true;
    history_.push({ role: 'user', content: q });
    bubble('user', q);
    const out = bubble('ai', '');
    out.classList.add('is-typing');
    let text = '';
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: history_ }),
      });
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += dec.decode(value, { stream: true });
        out.textContent = text;
        chat.scrollTop = chat.scrollHeight;
      }
    } catch {
      text = 'My AI guide is offline right now. You can book a call or email hello@janakan.xyz, and I’ll reply myself.';
      out.textContent = text;
    }
    out.classList.remove('is-typing');
    history_.push({ role: 'assistant', content: text });
    busy = false;
  }

  askForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value;
    input.value = '';
    void ask(q);
  });
  chatToggle.addEventListener('click', () => {
    chat.hidden = !chat.hidden;
    root.classList.toggle('has-chat', !chat.hidden);
    question.hidden = !chat.hidden;
    chatToggle.textContent = chat.hidden ? 'Show the conversation' : 'Hide the conversation';
  });
  $$('[data-ask-about]').forEach((b) =>
    b.addEventListener('click', () => void ask(`Tell me about ${b.dataset.askAbout === 'Janakan' ? 'Janakan' : `Janakan's work at ${b.dataset.askAbout}`}.`)),
  );

  // voice input where the browser supports it
  const SR = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
  if (SR) {
    const mic = $('[data-mic]');
    mic.hidden = false;
    $('[data-hint]').textContent = 'Type, or tap the mic to talk';
    let rec: any = null;
    mic.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = 'en-US';
      rec.interimResults = true;
      mic.classList.add('is-on');
      rec.onresult = (e: any) => {
        const r = e.results[e.results.length - 1];
        input.value = r[0].transcript;
        if (r.isFinal) { const q = input.value; input.value = ''; void ask(q); }
      };
      rec.onend = () => { mic.classList.remove('is-on'); rec = null; };
      rec.start();
    });
  }
}
