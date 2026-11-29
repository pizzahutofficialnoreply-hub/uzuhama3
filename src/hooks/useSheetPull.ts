import { useEffect, type RefObject } from 'react';
import { animate, type MotionValue } from 'motion/react';

/**
 * 바텀시트 안쪽(스크롤되는 칸) 어디를 잡아도: 맨 위까지 올라가 있으면 아래로 끌어 시트를 내림
 *  - 스크롤이 맨 위가 아니면 그냥 스크롤 (스크롤과 따로)
 *  - 맨 위에서 아래로 당기면 브라우저 스크롤 대신 시트가 따라 내려옴 → 충분히(90px) 또는 빠르게 내리면 onPull, 덜 내리면 제자리
 */
export function useSheetPull(scrollRef: RefObject<HTMLElement | null>, y: MotionValue<number>, onPull: () => void, on = true) {
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !on) return;
    let y0 = 0, x0 = 0, top0 = false, pulling = false, dead = false, last = 0, lastT = 0, vel = 0;
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) { dead = true; return; }
      const t = e.touches[0];
      y0 = t.clientY; x0 = t.clientX; top0 = el.scrollTop <= 0; pulling = false; dead = false; last = t.clientY; lastT = e.timeStamp; vel = 0;
      // 안쪽에서 옆으로 미는 줄(밀어서 메뉴)·입력칸은 건드리지 않음
      if ((e.target as HTMLElement)?.closest?.('[data-swipe-row], input, textarea, [data-no-sheet-pull]')) dead = true;
    };
    const move = (e: TouchEvent) => {
      if (dead) return;
      const t = e.touches[0]; if (!t) return;
      const dy = t.clientY - y0;
      if (!pulling) {
        if (Math.abs(t.clientX - x0) > Math.abs(dy) && Math.abs(t.clientX - x0) > 8) { dead = true; return; }
        // 맨 위에서 시작했고 (또는 지금 맨 위) 아래로 당길 때만
        if (dy > 6 && (top0 || el.scrollTop <= 0)) { pulling = true; y0 = t.clientY; }
        else if (dy < -4) { dead = true; return; }
        else return;
      }
      if (e.cancelable) e.preventDefault(); // 스크롤·바운스 대신 시트를 움직임
      const d = Math.max(0, t.clientY - y0);
      y.set(d);
      const dt = Math.max(1, e.timeStamp - lastT); vel = (t.clientY - last) / dt; last = t.clientY; lastT = e.timeStamp;
    };
    const end = () => {
      if (!pulling) return;
      pulling = false;
      const d = y.get();
      if (d > 90 || vel > 0.6) { onPull(); animate(y, 0, { duration: 0.25 }); }
      else animate(y, 0, { type: 'spring', stiffness: 500, damping: 40 });
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, [scrollRef, y, onPull, on]);
}
