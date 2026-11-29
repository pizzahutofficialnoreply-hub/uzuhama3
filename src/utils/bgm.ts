/**
 * 배경음 (BGM): 우주하마 라이브 브금 (8곡을 이어 녹음한 한 파일) 을 작게 반복 재생
 *  - 기본 켜짐 · 설정 > 배경음 (켜기·음량·앱을 내려도 계속) · 처음 안내 '거의 다 됐어요' 에서도
 *  - 브라우저는 화면을 한 번 누르기 전엔 소리를 막아서: 켜져 있으면 첫 터치 때 시작
 *  - 듣던 위치를 기억 (앱을 닫았다 열거나 새로고침해도 이어서)
 *  - 영상(유튜브)이 화면에 뜨면 멈추고, 닫으면 이어서 · 앱을 내리면 멈춤 ('계속 듣기' 를 켜면 계속)
 *  - 음량: 아이폰은 audio.volume 을 못 바꿔서 Web Audio 로 줄임 ('계속 듣기' 일 땐 Web Audio 를 안 씀 — 앱 밖에서 끊겨서)
 */
const KEY = 'uzuhama_bgm';
const POS_KEY = 'uzuhama_bgm_pos2'; // 파일이 바뀌어 위치를 새로
// v2: 원곡 mp3(320kbps) 8곡을 곡마다 음량 맞추고 1.5초 간격으로 이어 붙임 (예전 녹음본 대신)
const SRC = '/sound/bgm-v2.m4a';
type Pref = { on: boolean; vol: number; bg: boolean; /** 묻지 않고 틀기 ('BGM 틀까요?'에서 '다음에도 틀기') */ auto: boolean };
const DEF: Pref = { on: true, vol: 0.5, bg: false, auto: false };

/** 곡 순서 (파일 안에서 시작하는 초 · 곡 사이 1.5초 쉼) */
export const BGM_TRACKS: { at: number; title: string; artist: string }[] = [
  { at: 0, title: 'Demise', artist: 'Ethan Meixsell' },
  { at: 152.66, title: 'Operatic 3', artist: 'Vibe Mountain' },
  { at: 344.26, title: 'Half Pipe', artist: 'Huma-Huma' },
  { at: 479.8, title: 'Synergy', artist: 'Geographer' },
  { at: 643.21, title: 'Italy Jr.', artist: 'Underbelly' },
  { at: 802.38, title: 'Knuckles', artist: 'Slynk' },
  { at: 996.72, title: 'Membrane', artist: 'Slynk' },
  { at: 1225.92, title: 'Jolly Old St Nicholas (Instrumental)', artist: "E's Jammy Jams" },
];
export function trackAt(sec: number) {
  let i = 0;
  for (let k = 0; k < BGM_TRACKS.length; k++) if (sec >= BGM_TRACKS[k].at) i = k;
  return { index: i, ...BGM_TRACKS[i] };
}

export function getBgm(): Pref {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { on: v.on !== false, vol: Math.min(1, Math.max(0, Number(v.vol ?? DEF.vol))), bg: !!v.bg, auto: !!v.auto };
  } catch { /* */ }
  return { ...DEF };
}
type State = Pref & { playing: boolean; track: ReturnType<typeof trackAt> };
const listeners = new Set<(s: State) => void>();
export function onBgm(fn: (s: State) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** 잠금화면·다이나믹 아일랜드에서 멈춤: 이번에만 멈춤 (설정은 켜 둔 채 → 앱을 다시 열면 다시 나옴) */
let sessionPaused = false;
/** 이번에 틀어도 된다고 했는지 ('BGM 틀까요?'에서 틀기 · 설정에서 직접 켬) */
let allowed = false;
let answered = false;
/** 'BGM 틀까요?'를 물어야 하는지: 배경음은 켜져 있는데 '다음에도 틀기'를 안 골랐고, 이번에 아직 안 물음 */
export const bgmNeedsAsk = () => { const p = getBgm(); return p.on && !p.auto && !answered && !allowed; };
/** 'BGM 틀까요?' 답: 틀기(누른 그 순간 재생 — 아이폰도 소리 허락) · remember = 다음에도 묻지 않고 틀기 */
export function answerBgm(yes: boolean, remember: boolean) {
  answered = true;
  if (!yes) { emit(); return; }
  allowed = true;
  if (remember) { try { localStorage.setItem(KEY, JSON.stringify({ ...getBgm(), auto: true })); } catch { /* */ } }
  bgmReady = true;
  play(); emit();
}
let bgmReady = false;
export function bgmState(): State { const p = getBgm(); return { ...p, on: p.on && !sessionPaused, playing: !!el && !el.paused, track: trackAt(el ? el.currentTime : savedPos()) }; }
const emit = () => { const s = bgmState(); listeners.forEach((fn) => fn(s)); };

let el: HTMLAudioElement | null = null;
let ac: AudioContext | null = null;
let gain: GainNode | null = null;
let routed = false; // Web Audio 를 거치는지
let started = false;
let videoOpen = false;
let lastTrack = -1;
let unlocked = false;      // 이 오디오가 터치로 한 번 재생 허락을 받았는지 (아이폰은 그 뒤엔 터치 없이도 재생됨)
let waitIntro = false;     // 인트로가 끝나길 기다리는 중
const introOn = () => document.documentElement.classList.contains('intro-on');

const savedPos = () => { try { return Number(localStorage.getItem(POS_KEY) || 0) || 0; } catch { return 0; } };
const savePos = () => { try { if (el) localStorage.setItem(POS_KEY, String(Math.floor(el.currentTime))); } catch { /* */ } };

function meta() {
  if (!el || !('mediaSession' in navigator)) return;
  const t = trackAt(el.currentTime);
  if (t.index === lastTrack) return;
  lastTrack = t.index;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: '우주하마 라이브 브금', artwork: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] });
  } catch { /* */ }
  emit();
}

function ensureEl() {
  const want = !getBgm().bg; // '계속 듣기' 가 꺼져 있을 때만 Web Audio 로 (음량 조절 가능)
  if (el && routed === want) return el;
  if (el) { savePos(); try { el.pause(); } catch { /* */ } el = null; }
  const a = new Audio();
  (window as any).__bgmEl = a; // 점검용
  a.src = SRC; a.loop = true; a.preload = 'none';
  (a as any).playsInline = true; a.setAttribute('playsinline', '');
  const pos = savedPos();
  if (pos > 0) a.addEventListener('loadedmetadata', () => { try { if (a.currentTime < 1) a.currentTime = Math.min(pos, Math.max(0, (a.duration || pos + 1) - 2)); } catch { /* */ } }, { once: true });
  a.addEventListener('timeupdate', meta);
  a.addEventListener('play', emit);
  a.addEventListener('pause', () => { savePos(); emit(); });
  routed = false; gain = null;
  if (want) {
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC) { ac = ac || new AC(); const s = ac!.createMediaElementSource(a); gain = ac!.createGain(); s.connect(gain); gain.connect(ac!.destination); routed = true; }
    } catch { routed = false; gain = null; }
  }
  el = a; lastTrack = -1;
  applyVol();
  try {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('pause', () => { sessionPaused = true; pause(); emit(); });
      navigator.mediaSession.setActionHandler('play', () => { sessionPaused = false; play(); emit(); });
      navigator.mediaSession.setActionHandler('nexttrack', () => skip(1));
      navigator.mediaSession.setActionHandler('previoustrack', () => skip(-1));
    }
  } catch { /* */ }
  return a;
}
function applyVol() {
  const v = getBgm().vol;
  // 녹음본보다 이미 작게 줄여 둔 파일 · 여기서 0~100% 로 한 번 더
  if (gain) gain.gain.value = v; else if (el) el.volume = v;
}
function play() {
  const p = getBgm();
  if (!p.on || !(p.auto || allowed) || sessionPaused || videoOpen || (document.hidden && !p.bg)) return;
  const a = ensureEl();
  try { ac?.resume(); } catch { /* */ }
  // 인트로(채널 인트로 노래)가 도는 중이면 겹치지 않게: 재생 허락만 받아 두고(바로 멈춤) 인트로가 끝나면 시작
  if (introOn()) {
    waitIntro = true;
    if (!unlocked) { a.muted = true; a.play().then(() => { a.pause(); a.muted = false; unlocked = true; }).catch(() => { a.muted = false; }); }
    return;
  }
  // 아이폰 무음 스위치를 켜 두면 배경음은 안 들리게 ('ambient': 무음 모드를 따르고, 다른 앱 음악도 끊지 않음 · iOS 16.4+)
  //  '앱을 내려도 계속 듣기' 를 켰을 때만 'playback' (무음이어도 들리고 앱 밖에서도 계속)
  try { const as = (navigator as any).audioSession; if (as) as.type = p.bg ? 'playback' : 'ambient'; } catch { /* */ }
  const fadeIn = waitIntro || faded; waitIntro = false;
  if (fadeIn) fade(faded ? 0.8 : 2);
  faded = false;
  a.play().then(() => { started = true; unlocked = true; emit(); }).catch(() => { /* 아직 터치 전 → 첫 터치 때 */ });
}
function pause() { savePos(); try { el?.pause(); } catch { /* */ } }
let faded = false; // 줄여서 멈춘 상태 → 다시 틀 때 살짝 키우며
let fadeTimer = 0;
/** 앱을 내릴 때: 뚝 끊으면 '징' 하는 소리가 나서 0.25초 동안 줄인 뒤 멈춤 */
function fadeOutPause() {
  if (!el || el.paused) { pause(); return; }
  faded = true;
  window.clearTimeout(fadeTimer);
  if (gain && ac) {
    try { const t = ac.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + 0.25); } catch { /* */ }
  } else {
    const v0 = el.volume; let k = 0;
    const id = setInterval(() => { k++; try { if (el) el.volume = Math.max(0, v0 * (1 - k / 5)); } catch { /* */ } if (k >= 5) clearInterval(id); }, 50);
  }
  fadeTimer = window.setTimeout(() => { if (document.hidden && !getBgm().bg) pause(); }, 300);
}
/** sec 초 동안 0 → 설정 음량 (인트로 뒤 2초 · 앱으로 돌아올 때 0.8초) */
function fade(sec = 2) {
  const v = getBgm().vol;
  if (gain && ac) { try { gain.gain.cancelScheduledValues(ac.currentTime); } catch { /* */ } gain.gain.setValueAtTime(0, ac.currentTime); gain.gain.linearRampToValueAtTime(v, ac.currentTime + sec); return; }
  if (!el) return;
  try { el.volume = 0; } catch { /* */ }
  const n = Math.max(4, Math.round(sec * 10));
  let k = 0; const id = setInterval(() => { k++; try { if (el) el.volume = Math.min(v, (v * k) / n); } catch { /* */ } if (k >= n) clearInterval(id); }, 100);
}
/** 다음·이전 곡 */
export function skip(dir: 1 | -1) {
  const a = ensureEl();
  const cur = trackAt(a.currentTime);
  const i = (cur.index + dir + BGM_TRACKS.length) % BGM_TRACKS.length;
  try { a.currentTime = BGM_TRACKS[i].at; } catch { /* */ }
  savePos(); meta(); emit();
}

export function setBgm(patch: Partial<Pref>) {
  const next = { ...getBgm(), ...patch };
  if (patch.on !== undefined) sessionPaused = false; // 사이트 안에서 켜고 끄면 그게 설정
  if (patch.on === true) { allowed = true; answered = true; } // 직접 켰으면 이번엔 묻지 않음
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* */ }
  if (patch.bg !== undefined && el) { const was = !el.paused; ensureEl(); if (was) play(); }
  applyVol();
  if (next.on) play(); else pause();
  emit();
}

/** 앱 시작 때 한 번 */
export function initBgm() {
  if (typeof window === 'undefined' || (window as any).__bgmInit) return;
  (window as any).__bgmInit = true;
  // 화면 로딩을 방해하지 않게: 페이지가 다 뜨고 브라우저가 한가해진 뒤에야 음악 파일(큼)을 받기 시작
  let ready = false;
  const whenReady = (fn: () => void) => {
    const go = () => {
      const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
      const later = () => window.setTimeout(fn, 3000); // 첫 화면·데이터가 다 뜬 뒤 (소개 화면 버튼 등이 느려지지 않게)
      if (ric) ric(later, { timeout: 4000 }); else later();
    };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  };
  // 화면을 누를 때 시작 (브라우저 소리 허락). 준비 전에 누르면 허락만 받아 둠 (파일은 아직 안 받음)
  const kick = () => {
    if (!getBgm().on || sessionPaused || (started && !el?.paused) || videoOpen) return;
    // 준비 전(앱 켠 직후)에는 아무것도 안 함: 예전엔 첫 터치에 소리 장치를 만들고 큰 음악 파일을 받기 시작해서
    //  소개 화면 등의 버튼 반응·로딩이 늦어졌음 → 준비된 뒤 처음 누를 때 시작
    if (ready || bgmReady) play();
  };
  ['click', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, kick, { capture: true, passive: true }));
  whenReady(() => { ready = true; if (getBgm().on) play(); });
  // 앱을 내리면: 줄이며 멈춤 / 돌아오면: 화면이 먼저 뜨게 0.6초 뒤 살짝 키우며 이어서
  let back = 0;
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(back);
    if (document.hidden) { if (getBgm().bg) savePos(); else fadeOutPause(); }
    else if (ready) back = window.setTimeout(() => { if (!document.hidden) play(); }, 600);
  });
  window.addEventListener('pagehide', () => { savePos(); if (!getBgm().bg) fadeOutPause(); });
  setInterval(() => { if (el && !el.paused) savePos(); }, 5000);
  // 유튜브 영상이 화면에 뜨면 멈춤 → 없어지면 이어서
  const check = () => {
    // 쇼츠 뷰어의 플레이어는 닫아도 숨겨 두고 다시 씀 → 쉬는 중(data-idle)인 건 빼고
    const has = !!document.querySelector('iframe[src*="youtube.com/embed"]:not([data-idle]), iframe[src*="youtube-nocookie.com/embed"]:not([data-idle])');
    if (has === videoOpen) return;
    videoOpen = has;
    if (has) pause(); else if (ready) play();
  };
  // 화면이 바뀔 때마다 전체를 찾으면 무거워서: 한 프레임에 한 번만
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; check(); }); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-idle'] });
  // 인트로가 끝나면(또는 건너뛰면) 기다리던 배경음 시작
  new MutationObserver(() => { if (waitIntro && !introOn()) setTimeout(play, 300); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
