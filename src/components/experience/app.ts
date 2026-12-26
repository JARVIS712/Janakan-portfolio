import { GalaxyScene, webglAvailable, type SystemDef, type StoryStep } from './scene';
import { localRoute, readGuide, routes, stops, travelRequest, type Route } from './guide';

type Msg = { role: 'user' | 'assistant'; content: string };

const SEEN_KEY = 'jx:seen-story';
const VISITED_KEY = 'jx:visited';
const VOLUME_KEY = 'jx:volume';

type Voice = { src: string; segments: [number, number][] };
type Sfx = { buffer: AudioBuffer; from: number };
type Hum = { src: string; loop: number; from: number };

/** The hum's level. On headphones it is about as loud as the synthesised pad it replaced. */
const HUM = 0.6;
/** Where the hum steps back to while the narration speaks. */
const HUM_UNDER_VOICE = 0.27;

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
 * The background hum (a loop cut from a longer track by scripts/hum-loop.py), a small chime, the
 * recorded narration and the click sounds (made with ElevenLabs by scripts/sound-effects.mjs).
 * Everything plays through one volume control.
 */
class Ambience {
  private ctx?: AudioContext;
  /** Every sound goes through this; the volume slider sets it. */
  private out?: GainNode;
  /** The hum's level, which steps back while the narration speaks. */
  private humLevel?: GainNode;
  private hum?: { loop: number; from: number; buffer: Promise<AudioBuffer | null> };
  private volume = 1;
  private voiceBytes?: Promise<ArrayBuffer | null>;
  private voiceDecoded?: Promise<void>;
  private voice: AudioBuffer | null = null;
  private line?: { source: AudioBufferSourceNode; gain: GainNode };
  private sounds = new Map<string, Sfx>();
  on = false;

  start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.out.connect(this.ctx.destination);
      this.humLevel = this.ctx.createGain();
      this.humLevel.gain.value = 0;
      this.humLevel.connect(this.out);
      this.playHum();
      this.decodeVoice();
    }
    void this.ctx.resume();
    this.humTo(HUM, 1.2);
    this.on = true;
  }

  stop() {
    this.hush();
    this.humTo(0, 0.4);
    this.on = false;
  }

  /** Sets the overall volume from the slider, 0 to 1. Squaring it makes the slider's steps sound even. */
  setVolume(level: number) {
    this.volume = level * level;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  /** Downloads and decodes the hum ahead of time, so it can start the moment sound is turned on. */
  loadHum({ src, loop, from }: Hum) {
    if (this.hum) return;
    let buffer: Promise<AudioBuffer | null>;
    try {
      const decoder = new OfflineAudioContext(2, 1, 44100);
      buffer = fetch(src)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((bytes) => decoder.decodeAudioData(bytes))
        .catch(() => null);
    } catch {
      buffer = Promise.resolve(null);
    }
    this.hum = { loop, from, buffer };
  }

  /**
   * Loops the hum. The file holds the loop and then its first second again, so playing from `from` and
   * looping back to it never reaches either end of the file. If the hum can't be loaded, a soft
   * synthesised pad plays instead.
   */
  private playHum() {
    const ctx = this.ctx!;
    const level = this.humLevel!;
    const hum = this.hum;
    void (hum?.buffer ?? Promise.resolve(null)).then((buffer) => {
      if (!hum || !buffer || buffer.duration < hum.from + hum.loop) return this.synthPad();
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = hum.from;
      source.loopEnd = hum.from + hum.loop;
      // it can arrive after sound was turned on, so it fades in
      const fade = ctx.createGain();
      fade.gain.value = 0;
      fade.gain.setTargetAtTime(1, ctx.currentTime, 0.5);
      source.connect(fade).connect(level);
      source.start(0, hum.from);
    });
  }

  /** The pad the site used before the hum, kept for when the hum can't be loaded. */
  private synthPad() {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(this.humLevel!);
    for (const [f, d] of [[110, -6], [164.81, 4], [220.5, 0], [329.6, 7]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.detune.value = d;
      const g = ctx.createGain();
      g.gain.value = f > 300 ? 0.018 : 0.066;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05 + Math.random() * 0.08;
      const lg = ctx.createGain();
      lg.gain.value = 0.022;
      lfo.connect(lg).connect(g.gain);
      o.connect(g).connect(filter);
      o.start(); lfo.start();
    }
  }

  private humTo(level: number, time: number, at = 0) {
    if (!this.ctx || !this.humLevel) return;
    const t = this.ctx.currentTime + at;
    if (!at) this.humLevel.gain.cancelScheduledValues(t);
    this.humLevel.gain.setTargetAtTime(level, t, time);
  }

  chime() {
    if (!this.on || !this.ctx || !this.out) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 880 + Math.random() * 220;
    g.gain.value = 0;
    g.gain.setTargetAtTime(0.08, this.ctx.currentTime, 0.01);
    g.gain.setTargetAtTime(0, this.ctx.currentTime + 0.08, 0.4);
    o.connect(g).connect(this.out);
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
    if (!this.on || !this.ctx || !this.out || !sound) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = sound.buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(this.out);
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

  // Keep motion on the audio clock, including when a browser suspends audio in the background.
  get clock() {
    return this.ctx?.currentTime ?? performance.now() / 1000;
  }

  /** Plays the narration after `delay` seconds. Returns how long the line is, or 0 if it can't play. */
  say(from: number, to: number, delay: number): number {
    if (!this.on || !this.ctx || !this.out || !this.voice) return 0;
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
    source.connect(gain).connect(this.out);
    source.start(at, from, length);
    const line = { source, gain };
    source.onended = () => { if (this.line === line) this.line = undefined; };
    this.line = line;
    // the hum steps back while the voice speaks
    this.humTo(HUM_UNDER_VOICE, 0.25);
    this.humTo(HUM, 0.9, delay + length);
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
    if (this.on) this.humTo(HUM, 0.6);
  }
}

export function initExperience() {
  const found = document.querySelector<HTMLElement>('[data-xp]');
  if (!found) return;
  // named again so the functions declared below know it is never null
  const root: HTMLElement = found;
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
  const hum: Hum | null = root.dataset.hum ? JSON.parse(root.dataset.hum) : null;

  const scene = new GalaxyScene($<HTMLCanvasElement>('.xp__canvas'), $('.xp__labels'), $('.xp__plabels'), defs);
  const audio = new Ambience();

  const gate = $('[data-gate]');
  const storyLayer = $('[data-story-layer]');
  const caption = $('[data-caption]');
  const panel = $('[data-panel]');
  const soundBtn = $('[data-sound]');
  const volBox = $('[data-vol]');
  const volume = $<HTMLInputElement>('[data-volume]');
  const toast = $('[data-toast]');
  const askForm = $<HTMLFormElement>('[data-ask]');
  const input = $<HTMLInputElement>('#ask-input');
  const chat = $('[data-chat]');
  const log = $('[data-log]');
  const chatToggle = $('[data-chat-toggle]');
  const tourBtn = $('[data-tour-btn]');

  /* ---------- gate & story ---------- */

  let storyFrame = 0;
  let elapsed = () => 0;
  let storyRunning = false;

  scene.gate();
  // build the face and the brain while the visitor reads the gate
  const prepared = scene.prepare();
  if (sfx) setTimeout(() => audio.loadSfx(sfx), 700);
  if (hum) setTimeout(() => audio.loadHum(hum), 900);
  if (voice) setTimeout(() => audio.loadVoice(voice.src), 1200);
  if (localStorage.getItem(SEEN_KEY)) $('[data-play-label]').textContent = 'Replay intro';

  /* ---------- sound & volume ---------- */

  // the slider runs 0 to 100; this device remembers where it was left
  const saved = Number(localStorage.getItem(VOLUME_KEY));
  let level = localStorage.getItem(VOLUME_KEY) !== null && saved >= 0 && saved <= 100 ? saved : 100;

  function showSound() {
    volume.value = String(level);
    volume.style.setProperty('--v', `${level}%`);
    volume.setAttribute('aria-valuetext', `${level}%`);
    soundBtn.setAttribute('aria-pressed', String(audio.on));
    soundBtn.dataset.level = !audio.on || level === 0 ? '0' : level < 50 ? '1' : '2';
  }

  function setSound(on: boolean) {
    if (on) {
      // turning sound on with the slider at zero would sound broken, so it comes back to a middle level
      if (level === 0) level = 60;
      audio.setVolume(level / 100);
      if (hum) audio.loadHum(hum);
      audio.start();
      if (storyRunning && voice && storyFrame) {
        const t = elapsed();
        audio.say(Math.max(0, t), voice.segments.at(-1)![1], Math.max(0, -t));
      }
    } else {
      audio.stop();
    }
    showSound();
  }

  audio.setVolume(level / 100);
  showSound();

  // Mouse: the slider opens on hover and the speaker turns sound on and off.
  // Touch: the first tap opens the slider (and turns sound on if it was off); the next tap turns sound
  // on and off. Keyboard: the slider shows while focus is in the group.
  let closeTimer = 0;
  let pointer = '';
  let byTouch = false;
  const isOpen = () => volBox.classList.contains('is-open');
  const closeVolume = () => {
    clearTimeout(closeTimer);
    byTouch = false;
    volBox.classList.remove('is-open');
  };
  // `ms`: close again after this long, for a slider opened by touch
  const openVolume = (ms = 0) => {
    clearTimeout(closeTimer);
    byTouch = ms > 0;
    volBox.classList.add('is-open');
    volBox.classList.remove('is-dismissed');
    if (ms) closeTimer = window.setTimeout(closeVolume, ms);
  };
  volBox.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') openVolume(); });
  volBox.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(closeTimer);
    closeTimer = window.setTimeout(closeVolume, 350);
  });
  soundBtn.addEventListener('pointerdown', (e) => { pointer = e.pointerType; });
  soundBtn.addEventListener('click', () => {
    const touch = pointer === 'touch' || pointer === 'pen';
    pointer = '';
    if (touch && !isOpen()) {
      if (!audio.on) setSound(true);
      openVolume(4000);
      return;
    }
    setSound(!audio.on);
    if (touch) openVolume(4000);
  });
  volume.addEventListener('input', () => {
    level = Number(volume.value);
    audio.setVolume(level / 100);
    if (level > 0 && !audio.on) setSound(true);
    showSound();
    // a slider opened by touch stays open while it's being moved
    if (byTouch) openVolume(4000);
  });
  volume.addEventListener('change', () => localStorage.setItem(VOLUME_KEY, String(level)));
  document.addEventListener('pointerdown', (e) => { if (isOpen() && !volBox.contains(e.target as Node)) closeVolume(); });
  // Escape hides the slider, even while keyboard focus keeps it showing, until focus leaves the group
  volBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeVolume();
    volBox.classList.add('is-dismissed');
    if (document.activeElement === volume) soundBtn.focus();
  });
  volBox.addEventListener('focusout', (e) => {
    if (!volBox.contains(e.relatedTarget as Node | null)) volBox.classList.remove('is-dismissed');
  });

  let storyRun = 0;

  async function playStory() {
    const run = ++storyRun;
    storyRunning = true;
    cancelAnimationFrame(storyFrame);
    storyFrame = 0;
    gate.classList.add('is-gone');
    gate.inert = true;
    caption.textContent = '';
    storyLayer.hidden = false;
    root.classList.remove('is-explore');
    root.classList.add('is-story');
    if (voice && audio.on) audio.loadVoice(voice.src);
    await Promise.all([
      audio.voiceReady(2000),
      Promise.race([prepared, new Promise(resolve => setTimeout(resolve, 1300))]),
    ]);
    if (run !== storyRun || !storyRunning) return;

    // One continuous take. Use the same cuts with sound off, even when replaying.
    let end = 0;
    const cuts = story.map((s, i) => {
      end = voice?.segments[i][1] ?? end + s.ms / 1000;
      return end;
    });
    const lead = 0.55;
    scene.collapse();
    const start = audio.clock + lead;
    const wall = performance.now();
    const playing = voice && audio.say(0, end, lead);
    elapsed = playing ? () => audio.clock - start : () => (performance.now() - wall) / 1000 - lead;
    let last = -1;
    const tick = () => {
      if (!storyRunning || run !== storyRun) return;
      const time = elapsed();
      if (time >= end + 0.25) return enterExplore();
      const i = cuts.findIndex(cut => time < cut);
      if (time >= 0 && i >= 0) {
        const from = cuts[i - 1] ?? 0;
        if (last !== i) {
          last = i;
          caption.textContent = story[i].text;
          caption.classList.add('is-in');
          scene.applyStep(story[i], cuts[i] - from);
        }
        scene.storyTime(story[i], time - from, cuts[i] - from);
        if (cuts[i] - time < 0.14) caption.classList.remove('is-in');
      }
      storyFrame = requestAnimationFrame(tick);
    };
    storyFrame = requestAnimationFrame(tick);
  }

  function enterExplore() {
    storyRunning = false;
    cancelAnimationFrame(storyFrame);
    storyFrame = 0;
    audio.hush();
    localStorage.setItem(SEEN_KEY, '1');
    gate.classList.add('is-gone');
    gate.inert = true;
    storyLayer.hidden = true;
    root.classList.remove('is-story');
    caption.classList.remove('is-in');
    scene.explore();
    root.classList.add('is-explore');
    const hash = location.hash.slice(1);
    if (hash && defs.some((d) => d.id === hash && !d.hidden)) setTimeout(() => { if (!current && !touring) open(hash); }, 900);
  }

  $('[data-enter]').addEventListener('click', () => { setSound(true); audio.sfx('enter'); playStory(); });
  $$('[data-skip-story]').forEach((b) => b.addEventListener('click', enterExplore));
  $('[data-replay]').addEventListener('click', () => { closeMenus(); close(); stopTour(); playStory(); });

  /* ---------- progress & hidden star ---------- */

  const visited = new Set<string>(JSON.parse(sessionStorage.getItem(VISITED_KEY) ?? '[]'));
  const mapBtn = $('[data-map]');
  const secrets = $$('.secret');
  const menus = [[mapBtn, $('#discoveries')], [$('[data-tours]'), $('#tour-list')]];
  function closeMenus() {
    for (const [button, menu] of menus) {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
    scene.traceRoute([]);
  }
  for (const [button, menu] of menus) {
    button.addEventListener('click', () => {
      const show = menu.hidden;
      closeMenus();
      if (!show) return;
      toast.hidden = true;
      viewRevision++;
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
    });
  }
  function dismissOutside(e: Event) {
    const target = e.target as Node;
    if (menus.some(([button, menu]) => !menu.hidden && !menu.contains(target) && !button.contains(target))) closeMenus();
  }
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  $$('[data-visit]').forEach(el => el.addEventListener('click', () => {
    stopTour();
    stopGuide();
    open(el.dataset.visit!);
    $('[data-back]').focus({ preventScroll: true });
  }));

  function renderProgress() {
    const count = founders.filter(id => visited.has(id)).length;
    $('[data-visited]').textContent = String(count);
    $$('.map-list button').forEach(b => {
      const seen = visited.has(b.dataset.visit!);
      b.classList.toggle('on', seen);
      b.querySelector('span')!.textContent = seen ? 'Visited ✓' : '→';
    });
    const unlocked = [count === founders.length, visited.has('interest-tour')];
    secrets.forEach((el, i) => {
      if (!unlocked[i] || !el.hasAttribute('disabled')) return;
      scene.revealNode(el.dataset.visit!);
      el.removeAttribute('disabled');
      el.querySelector('small')!.textContent = i === 0 ? 'Colour The North · Jaffna' : 'What I teach and study';
      el.querySelector('.secret-state')!.textContent = 'Visit →';
    });
    const status = unlocked.filter(Boolean).length + ' / ' + secrets.length;
    $('[data-found]').textContent = status;
    mapBtn.setAttribute('aria-label', 'Menu, ' + status + ' discoveries unlocked');
    return unlocked[0];
  }
  renderProgress();

  function markVisited(id: string) {
    if (!founders.includes(id) || visited.has(id)) return;
    visited.add(id);
    sessionStorage.setItem(VISITED_KEY, JSON.stringify([...visited]));
    if (renderProgress()) showToast('First light unlocked · Open Menu');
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
  let viewRevision = 0;

  let selected = 0;
  function showProject(index: number) {
    const slides = $$('.world:not([hidden]) [data-slide]');
    if (!slides.length) return;
    selected = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => { slide.hidden = i !== selected; });
    $('.world:not([hidden]) [data-count]').textContent = `${selected + 1} / ${slides.length}`;
    scene.selectPlanet(selected);
  }

  $$('[data-step]').forEach(button => button.addEventListener('click', () => {
    stopTour();
    showProject(selected + Number(button.dataset.step));
  }));
  scene.onPlanet = index => {
    stopTour();
    showProject(index);
    panel.scrollTop = 0;
  };
  scene.onHover = id => {
    $$('[data-peek]').forEach(el => el.classList.toggle('is-active', el.dataset.peek === id));
  };

  function open(id: string) {
    if (!root.classList.contains('is-explore')) return;
    closeMenus();
    current = id;
    viewRevision++;
    scene.focus(id);
    if (!audio.sfx('open')) audio.chime();
    panel.hidden = panel.inert = false;
    root.classList.toggle('in-world', founders.includes(id) || id === 'first-light' || id === 'classroom');
    root.classList.toggle('discovery', id === 'first-light' || id === 'classroom');
    root.classList.add('has-panel');
    $$('[data-for]').forEach((a) => (a.hidden = a.dataset.for !== id));
    showProject(0);
    if (document.activeElement?.matches('[data-node]:focus-visible')) $('[data-back]').focus({ preventScroll: true });
    panel.scrollTop = 0;
    markVisited(id);
    history.replaceState(null, '', `#${id}`);
  }

  function close() {
    stopGuide();
    if (!current) return;
    current = null;
    scene.focus(null);
    panel.hidden = panel.inert = true;
    root.classList.remove('has-panel', 'in-world', 'discovery');
    history.replaceState(null, '', location.pathname);
  }

  $$('[data-node]').forEach((el) => el.addEventListener('click', () => { stopTour(); stopGuide(); open(el.dataset.node!); }));
  scene.onPick = (id) => { stopTour(); if (id === current) return; stopGuide(); open(id); };

  // ?debug: let automated checks drive the story without waiting on a slow GPU
  if (new URLSearchParams(location.search).has('debug')) {
    scene.maxDt = 1;
    Object.assign(window, { __xp: { scene, story, voice, audio, open, close, enterExplore, playStory } });
  }
  function pullBack() {
    const restore = current && document.activeElement?.matches(':focus-visible');
    stopTour();
    if (current) audio.sfx('close');
    close();
    if (restore) (chat.hidden ? mapBtn : input).focus({ preventScroll: true });
  }
  $('[data-back]').addEventListener('click', pullBack);
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const active = menus.find(([, menu]) => !menu.hidden);
    if (active) { closeMenus(); active[0].focus(); }
    else pullBack();
  });

  // A soft tap for every other button and link. Opening a star, pulling back and stepping in have
  // their own sounds. This runs after a button's own handler, so turning sound on taps once.
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest('button, a[href], summary, [role="button"]');
    if (!el || el.closest('[data-node], [data-back], [data-enter]')) return;
    audio.sfx('tap');
  });

  /* ---------- self-paced routes ---------- */

  const routeBar = $('[data-route-bar]');
  const previous = $<HTMLButtonElement>('[data-previous-stop]');
  const next = $('[data-next-stop]');
  let route: Route | null = null;
  let stop = 0;
  let fromChat = false;

  function stopGuide() {
    route = null;
    routeBar.hidden = true;
    scene.guiding = false;
    root.classList.remove('guiding');
    $('[data-back]').textContent = '← Galaxy';
    if (fromChat) showChat(true);
    fromChat = false;
  }

  function goToStop(index: number) {
    if (!route) return;
    if (index < 0) return;
    if (index === route.keys.length) {
      if (!visited.has('interest-tour') && route.keys.length > 1) {
        visited.add('interest-tour');
        sessionStorage.setItem(VISITED_KEY, JSON.stringify([...visited]));
        renderProgress();
        showToast('After class unlocked · Open Menu');
      }
      pullBack();
      return;
    }
    stop = index;
    const destination = stops[route.keys[stop]];
    if (current !== destination.id) open(destination.id);
    if ('project' in destination) {
      const system = defs.find(d => d.id === destination.id)!;
      showProject(system.planets.findIndex(p => p.name === destination.project));
    } else showProject(0);
    panel.scrollTop = 0;
    $('[data-route-title]').textContent = route.title;
    $('[data-route-count]').textContent = (stop + 1) + ' / ' + route.keys.length;
    previous.disabled = stop === 0;
    next.textContent = stop === route.keys.length - 1 ? 'Finish ✓' : 'Next →';
    next.title = stop === route.keys.length - 1 ? 'Return to the galaxy' : stops[route.keys[stop + 1]].name;
  }

  function startGuide(plan: Route, answer = false) {
    stopTour();
    stopGuide();
    input.blur();
    fromChat = answer;
    if (!chat.hidden) showChat(false);
    route = plan;
    routeBar.hidden = plan.keys.length === 1;
    scene.guiding = !routeBar.hidden;
    root.classList.toggle('guiding', scene.guiding);
    if (fromChat) $('[data-back]').textContent = '← Back to chat';
    goToStop(0);
    if (routeBar.hidden) $('[data-back]').focus({preventScroll: true});
    else next.focus({preventScroll: true});
  }
  previous.addEventListener('click', () => goToStop(stop - 1));
  next.addEventListener('click', () => goToStop(stop + 1));

  function previewRoute(button: HTMLElement, plan: Route) {
    const ids = [...new Set(plan.keys.map(key => stops[key].id))];
    const draw = () => { if (!current) scene.traceRoute(ids); };
    const clear = () => scene.traceRoute([]);
    button.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') draw(); });
    button.addEventListener('pointerleave', clear);
    button.addEventListener('focus', draw);
    button.addEventListener('blur', clear);
  }
  $$('[data-topic]').forEach((button, i) => {
    previewRoute(button, routes[i]);
    button.addEventListener('click', () => startGuide(routes[i]));
  });

  /* ---------- guided tour ---------- */

  let tourTimer = 0;
  let touring = false;
  function stopTour() {
    if (!touring) return;
    touring = false;
    clearTimeout(tourTimer);
    $('[data-back]').textContent = '← Galaxy';
  }
  function runTour(i = 0) {
    if (!touring) return;
    if (i >= tourIds.length) { stopTour(); close(); return; }
    open(tourIds[i]);
    tourTimer = window.setTimeout(() => runTour(i + 1), 6500);
  }
  tourBtn.addEventListener('click', () => {
    if (touring) { stopTour(); close(); return; }
    stopGuide();
    if (!chat.hidden) showChat(false);
    touring = true;
    $('[data-back]').textContent = '← Stop tour';
    runTour(0);
    $('[data-back]').focus({ preventScroll: true });
  });
  $('.xp__canvas').addEventListener('pointerdown', stopTour);

  /* ---------- hidden commands, for Star Trek fans ---------- */

  // Type one anywhere on the page (or send it in the chat) once the galaxy is open.
  type Egg = { reply: string; run?: () => void; scene?: boolean };
  const warpEgg: Egg = { reply: 'Engage.', run: engage, scene: true };
  const beamEgg: Egg = { reply: 'Energizing.', run: beamUp, scene: true };
  const eggs: Record<string, Egg> = {
    engage: warpEgg,
    warp: warpEgg,
    makeitso: { reply: 'Making it so.', run: makeItSo, scene: true },
    beammeup: beamEgg,
    beammeupscotty: beamEgg,
    energize: beamEgg,
    redalert: { reply: 'Red alert. Nothing is actually on fire.', run: redAlert },
    livelongandprosper: { reply: 'Peace and long life. 🖖' },
  };
  const eggFor = (text: string): Egg | undefined => eggs[text.toLowerCase().replace(/[^a-z]/g, '')];

  /** Fly to the ship first, so whatever happens next happens in view. */
  function atShip(then: () => void) {
    stopGuide();
    if (current === 'you') { then(); return; }
    open('you');
    window.setTimeout(then, matchMedia('(prefers-reduced-motion: reduce)').matches ? 250 : 2000);
  }
  function engage() {
    stopTour();
    stopGuide();
    if (current !== 'you') open('you');
    const wait = scene.warp(); // the camera swings behind the ship first
    if (wait !== null) window.setTimeout(() => audio.sfx('enter'), wait * 1000);
  }
  function beamUp() {
    stopTour();
    atShip(() => { if (scene.beam()) audio.sfx('enter'); });
  }
  function makeItSo() {
    if (!touring) tourBtn.click();
  }
  function redAlert() {
    root.classList.remove('is-red-alert');
    void root.offsetWidth; // restart the pulse
    root.classList.add('is-red-alert');
    window.setTimeout(() => root.classList.remove('is-red-alert'), 3200);
  }

  let typed = '';
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
    if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (!/^[a-z]$/i.test(e.key)) { typed = ''; return; }
    typed = (typed + e.key.toLowerCase()).slice(-20);
    const word = Object.keys(eggs).find((w) => typed.endsWith(w));
    if (!word) return;
    typed = '';
    const egg = eggs[word];
    if (root.classList.contains('is-explore')) {
      showToast(egg.reply);
      egg.run?.();
    } else if (word === 'engage' && !gate.classList.contains('is-gone')) {
      $('[data-enter]').click(); // at the start, "engage" opens the galaxy like the button
    }
  });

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

  function showChat(show: boolean) {
    viewRevision++;
    chat.hidden = !show;
    root.classList.toggle('has-chat', show);
    chatToggle.hidden = false;
    chatToggle.setAttribute('aria-expanded', String(show));
    chatToggle.textContent = show ? 'Hide chat' : 'Show chat';
  }

  async function ask(q: string) {
    q = q.trim();
    if (!q || busy) return;
    const suggested = localRoute(q);
    const travel = travelRequest.test(q) || suggested?.title.toLowerCase() === q.toLowerCase();
    if (travel && suggested) { startGuide(suggested); return; }
    busy = true;
    stopTour();
    close();
    showChat(true);
    const revision = viewRevision;
    bubble('user', q);
    // a few Star Trek commands are answered here, without the AI
    const egg = eggFor(q);
    if (egg) {
      bubble('ai', egg.reply);
      busy = false;
      const run = egg.run;
      if (run) window.setTimeout(() => { if (egg.scene) showChat(false); run(); }, 900);
      return;
    }
    history_.push({ role: 'user', content: q });
    const out = bubble('ai', '');
    out.classList.add('is-typing');
    let text = '';
    let plan = suggested;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: history_.slice(-12), guide: true }),
      });
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += dec.decode(value, { stream: true });
        out.textContent = readGuide(text).text;
        chat.scrollTop = chat.scrollHeight;
      }
      const answer = readGuide(text + dec.decode());
      text = answer.text.trim();
      plan = answer.route ?? suggested;
      if (!text) throw new Error('Empty response');
    } catch {
      text = 'My AI guide is offline right now. You can book a call or email hello@janakan.xyz, and I’ll reply myself.';
      out.textContent = text;
    }
    out.textContent = text;
    out.classList.remove('is-typing');
    history_.push({ role: 'assistant', content: text });
    busy = false;
    if (plan) {
      const destination = plan;
      const fly = document.createElement('button');
      fly.type = 'button';
      fly.className = 'fly';
      fly.textContent = destination.keys.length === 1 ? 'Explore ' + destination.title + ' →' : 'Explore ' + destination.keys.length + ' stops →';
      fly.addEventListener('click', () => startGuide(destination, true));
      previewRoute(fly, destination);
      out.append(fly);
      chat.scrollTop = chat.scrollHeight;
      // A delayed reply must never pull someone out of a new view.
      if (travel && revision === viewRevision && root.classList.contains('is-explore')) startGuide(destination, true);
    }
  }

  askForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    const q = input.value;
    input.value = '';
    void ask(q);
  });
  chatToggle.addEventListener('click', () => showChat(Boolean(chat.hidden)));
  $$('[data-ask-about]').forEach((b) =>
    b.addEventListener('click', () => void ask(`Tell me about ${b.dataset.askAbout === 'Janakan' ? 'Janakan' : `Janakan's work at ${b.dataset.askAbout}`}.`)),
  );

  // voice input where the browser supports it
  const SR = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
  if (SR) {
    const mic = $('[data-mic]');
    mic.hidden = false;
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
        if (r.isFinal && !busy) { const q = input.value; input.value = ''; void ask(q); }
      };
      rec.onend = () => { mic.classList.remove('is-on'); rec = null; };
      rec.start();
    });
  }
}
