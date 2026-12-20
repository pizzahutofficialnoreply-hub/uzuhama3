import { wideAt } from './layoutSize';
import { getPrefs } from './userPrefs';
const hapticsOn = () => { try { return getPrefs().haptics !== false; } catch { return true; } };
/**
 * Android 및 모바일 기기를 위한 햅틱 피드백 유틸리티
 * PC UI 환경에서는 햅틱을 동작시키지 않으며, 미지원 브라우저에서도 안전하게 통과됩니다.
 */

let lastHapticTime = 0;

export function triggerHaptic(duration: number | number[] = 12): void {
  if (typeof window === 'undefined' || !hapticsOn()) return;

  const now = Date.now();
  if (now - lastHapticTime < 50) return; // 짧은 중복 진동 방지
  lastHapticTime = now;

  // PC 환경(마우스 중심, 큰 화면) 감지: PC에서는 햅틱 피드백 제외
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 
    (!wideAt(1024) && ('ontouchstart' in window || navigator.maxTouchPoints > 0));

  if (!isMobile) return;

  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      // 안드로이드는 세기를 못 정하고 길이만 정할 수 있어서, 길이를 줄여 약하게 (아이폰의 가벼운 '톡'과 비슷하게)
      //  기본 12ms → 6ms · 패턴은 울리는 칸만 절반 (너무 짧으면 안 울리는 폰이 있어 최소 5ms)
      const soft = (ms: number) => Math.max(5, Math.round(ms * 0.5));
      navigator.vibrate(Array.isArray(duration) ? duration.map((ms, i) => (i % 2 === 0 ? soft(ms) : ms)) : soft(duration));
    }
  } catch {
    // 진동 API 미지원 또는 차단 시 오류 없이 통과
  }
}

/** 애니메이션에 맞춘 진동 모양 (안드로이드는 길이 패턴만 가능) */
export const HAPTIC = {
  /** 좌우로 부르르 떨릴 때 (애니메이션 5번 흔들림에 맞춤) */
  shake: [14, 30, 14, 30, 14, 30, 10, 30, 8] as number[],
  /** 고정·완료처럼 '딱' 들어맞을 때 */
  lock: [18, 40, 10] as number[],
  /** 당겨서 새로고침이 걸릴 때 */
  release: [8, 25, 16] as number[],
  /** 경고·실패 */
  warn: [30, 50, 30] as number[],
};
export function hapticPattern(name: keyof typeof HAPTIC): void { triggerHaptic(HAPTIC[name]); }

// 전역: 버튼·링크 등을 '톡' 눌렀을 때만 진동 (스크롤하려고 손가락을 댔다 끈 건 진동 안 함)
export function setupGlobalHaptics(): () => void {
  if (typeof window === 'undefined') return () => {};

  let down: { x: number; y: number; t: number; el: Element } | null = null;
  const findTarget = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('[data-no-haptic="true"]')) return null;
    return target.closest('button, [role="button"], a, input[type="button"], input[type="submit"], [data-haptic="true"]');
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return; // 마우스는 진동 없음
    const el = findTarget(e);
    down = el ? { x: e.clientX, y: e.clientY, t: Date.now(), el } : null;
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || e.pointerType === 'mouse') return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (moved > 10 || Date.now() - d.t > 700) return; // 끌었거나 오래 누름 → 스크롤·길게 누르기
    if (!d.el.isConnected) return;
    triggerHaptic(12);
  };
  const cancel = () => { down = null; };

  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', cancel, { passive: true }); // 브라우저가 스크롤로 넘기면 옴
  window.addEventListener('scroll', cancel, { passive: true, capture: true });

  return () => {
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('scroll', cancel, { capture: true } as any);
  };
}

/**
 * 아이폰 '톡' 진동 (사파리 18+): 아이폰은 진동 API가 없지만, 스위치 모양 체크박스를 켜고 끌 때 기기가 진동함
 *  → 화면 밖 스위치를 눌러 진동만 냄. 누름 이벤트는 밖으로 퍼지지 않게 막음 (다른 '바깥 누르면 닫기'에 영향 없게)
 */
let iosSwitch: HTMLLabelElement | null = null;
const IS_IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
let lastTapTick = 0; // 손가락이 덮개 스위치를 직접 눌러 '톡'이 난 시각 (겹쳐서 또 울리지 않게)
/** 스크립트로 '톡' (iOS 26.4 까지만 됨 · 26.5부터는 손가락이 직접 누른 것만 울림 → 아래 덮개 방식이 맡음) */
export function iosHaptic(): void {
  if (typeof document === 'undefined') return;
  if (!IS_IOS || !hapticsOn()) return;
  if (Date.now() - lastTapTick < 400) return;
  try {
    if (!iosSwitch || !iosSwitch.isConnected) {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      const stop = (e: Event) => e.stopPropagation();
      label.addEventListener('click', stop);
      input.addEventListener('click', stop);
      document.body.appendChild(label);
      iosSwitch = label;
    }
    iosSwitch.click();
  } catch { /* 지원 안 하면 조용히 통과 */ }
}


/**
 * 아이폰 '톡' — 손가락이 직접 누르는 방식 (iOS 26.5+ 에서도 됨)
 *  - iOS 26.5(WebKit 309082)부터 스크립트로 스위치를 눌러서는(label.click) 진동이 안 남.
 *    손가락의 진짜 누름이 스위치의 label 에 닿을 때만 울림 (세기·길이는 못 바꿈: 가벼운 '톡' 한 번)
 *  - 그래서 누를 수 있는 것(버튼·링크·탭·스위치 등)마다 맨 앞에 투명한 label(+숨긴 스위치)을 깔아 둠
 *  - 누르면: label 이 스위치를 켜고 끄며 '톡' + 원래 손가락 아래에 있던 것에 같은 클릭을 다시 보냄
 *    (그래서 링크 이동·제출·안쪽 버튼·카드 누르기가 모두 원래대로 동작)
 *  - 안 까는 곳: 안에 글자 입력칸·영상(iframe)이 있는 것, data-no-haptic="true" 안쪽
 *  - 끌기·꾹 누르기·흔들기처럼 '톡 누르기'가 아닌 동작은 iOS 에서 진동을 낼 방법이 없음
 */
const HOST = 'button, a[href], summary, [role="button"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [data-haptic="true"]';
const SKIP_INNER = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea, [contenteditable="true"], iframe, video';
const inHx = (n: Element) => Boolean(n.closest('label[data-hx]'));
function forward(label: HTMLLabelElement, e: MouseEvent) {
  const host = label.parentElement as HTMLElement | null;
  e.stopPropagation(); // 원래 클릭은 여기서 멈추고, 아래에서 손가락 밑의 것에 다시 보냄
  if (!host || (host as HTMLButtonElement).disabled || host.getAttribute('aria-disabled') === 'true' || host.closest('[data-no-haptic="true"]')) { e.preventDefault(); return; }
  if (!hapticsOn()) e.preventDefault(); // 진동 끔: 스위치는 안 켜고(진동 없음) 클릭만 넘김
  else lastTapTick = Date.now();
  const x = e.clientX, y = e.clientY;
  let under: Element | undefined;
  if (x || y) under = document.elementsFromPoint(x, y).find((n) => !inHx(n) && host.contains(n));
  const target = under || host;
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: x, clientY: y, screenX: e.screenX, screenY: e.screenY, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }));
}
function makeOverlay(): HTMLLabelElement {
  const label = document.createElement('label');
  label.setAttribute('data-hx', '');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:absolute;inset:0;z-index:5;margin:0;padding:0;border-radius:inherit;cursor:inherit;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;margin:0;opacity:0;pointer-events:none;';
  input.addEventListener('click', (e) => e.stopPropagation()); // 스위치 클릭이 밖으로 올라가 또 눌리지 않게
  label.appendChild(input);
  label.addEventListener('click', (e) => { if (e.target === label) forward(label, e); });
  return label;
}
function ensure(host: Element) {
  const el = host as HTMLElement;
  if (el.matches('input, select, textarea, label')) return;
  // 상자가 없는 것(display: contents)·위치를 일부러 static 으로 둔 것은 덮개가 바깥 큰 칸 전체를 덮어 버림
  //  (예: 기록 탭 날짜 칸의 게임 썸네일 링크 → 칸 전체가 스팀 링크가 됐음) → 덮지 않음
  if (el.classList.contains('contents') || el.classList.contains('static') || el.style.display === 'contents') { el.querySelector(':scope > label[data-hx]')?.remove(); return; }
  const first = el.firstElementChild;
  const has = first && first.hasAttribute('data-hx') ? first : null;
  // 안쪽에 글자 입력칸·영상이 있으면 덮지 않음 (우리 숨긴 스위치는 checkbox 라 선택자에 안 걸림) · 첫 하나만 찾아 가볍게
  if (el.querySelector(SKIP_INNER) || el.closest('[data-no-haptic="true"]')) { (has || el.querySelector(':scope > label[data-hx]'))?.remove(); return; }
  if (has) return;
  const stray = el.querySelector(':scope > label[data-hx]');
  if (stray) { el.insertBefore(stray, el.firstChild); return; }
  // 위치: 화면 계산(getComputedStyle) 없이 CSS 로 — :where([data-hxh]) { position: relative } (다른 위치 규칙이 있으면 그게 이김)
  el.setAttribute('data-hxh', '');
  el.insertBefore(makeOverlay(), el.firstChild); // 맨 앞: 'space-x' 처럼 마지막 칸을 보는 꾸밈이 안 바뀌게
}
export function setupIosTapHaptics(): () => void {
  if (typeof document === 'undefined' || !IS_IOS) return () => {};
  const css = document.createElement('style');
  // @layer base 안에: 층 밖(unlayered) 규칙은 Tailwind 의 absolute·fixed 같은 클래스(utilities 층)보다 무조건 이겨서
  //  덮는 링크가 자리를 차지해 여백이 넓어지는 등 배치가 깨졌음 → 가장 약한 base 층에 넣어 다른 위치 규칙이 늘 이기게
  css.textContent = '@layer base{:where([data-hxh]){position:relative}label[data-hx]{touch-action:manipulation}}';
  document.head.appendChild(css);
  // 화면이 바뀔 때마다 큰 묶음을 통째로 다시 훑으면 누르는 순간 폰이 바빠져 반응이 늦어짐 →
  //  새로 붙은 것만 훑고(subtree), 지워진 쪽은 그 칸 하나만 다시 확인
  let fresh = new Set<Element>(); let touched = new Set<Element>(); let queued = false;
  const flush = () => {
    queued = false;
    const a = [...fresh]; const b = [...touched]; fresh = new Set(); touched = new Set();
    for (const n of a) {
      if (!n.isConnected) continue;
      if (n.matches(HOST)) ensure(n);
      n.querySelectorAll(HOST).forEach(ensure);
      const outer = n.parentElement?.closest(HOST); if (outer) ensure(outer); // 안에 입력칸 등이 새로 생긴 바깥 버튼
    }
    for (const n of b) { if (n.isConnected && n.matches(HOST)) ensure(n); }
  };
  const kick = () => { if (!queued) { queued = true; requestAnimationFrame(flush); } };
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'childList') {
        m.addedNodes.forEach((n) => { if (n.nodeType === 1 && !(n as Element).hasAttribute('data-hx')) fresh.add(n as Element); });
        if (m.target.nodeType === 1 && !(m.target as Element).hasAttribute('data-hx')) touched.add(m.target as Element); // 글자만 바꾸며 덮개가 지워진 버튼
      } else if (m.target.nodeType === 1) touched.add(m.target as Element);
    }
    kick();
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'href', 'data-haptic', 'data-no-haptic'] });
  // 처음 한 번 훑기는 화면이 다 뜬 뒤 한가할 때
  const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
  const first = () => { fresh.add(document.body); kick(); };
  if (ric) ric(first, { timeout: 1500 }); else setTimeout(first, 300);
  return () => { mo.disconnect(); css.remove(); };
}
