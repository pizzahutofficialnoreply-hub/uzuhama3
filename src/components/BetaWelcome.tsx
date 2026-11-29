import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { FlaskConical, Sparkles } from 'lucide-react';
import { useAppVersion } from '../utils/appVersion';
import { triggerHaptic } from '../utils/haptics';

/**
 * 베타 링크(uzuhama.vercel.app · uzuhama-beta.web.app)에 처음 들어오면 한 번: 베타 프로그램 환영
 *  - 앱 아이콘이 붙은 '베타' 카드가 천천히 돌아감 · 베타 기능 살펴보기(베타 패치노트) / 시작하기
 *  - 메인(uzuhama.web.app)에는 안 뜸
 */
export const BETA_WELCOME_KEY = 'uzuhama_beta_welcome_v1';
export const betaWelcomeSeen = () => { try { return localStorage.getItem(BETA_WELCOME_KEY) === '1'; } catch { return true; } };

export function BetaWelcome({ onDone, onExplore }: { onDone: () => void; onExplore: () => void }) {
  const [open, setOpen] = useState(true);
  const ver = useAppVersion();
  const finish = (explore: boolean) => {
    try { localStorage.setItem(BETA_WELCOME_KEY, '1'); } catch { /* */ }
    setOpen(false);
    window.setTimeout(() => { onDone(); if (explore) onExplore(); }, 260);
  };
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="beta" role="dialog" aria-modal="true" aria-label="베타 프로그램 안내"
          className="fixed inset-0 z-[600] flex flex-col items-center justify-center px-7 bg-gradient-to-b from-zinc-950 via-[#16112b] to-zinc-950 text-white text-center"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {/* 저절로 도는 베타 카드 (앞: 앱 아이콘 · 뒤: BETA) · 손가락으로 밀면 그 방향으로 돌고, 놓으면 관성으로 돌다 다시 천천히 */}
          <SpinCard ver={ver} />
          <p className="mt-10 text-[length:calc(23px*var(--fs,1))] font-black leading-snug break-keep">베타 프로그램에<br />오신 걸 환영해요</p>
          <p className="mt-3 max-w-[320px] text-[length:calc(14px*var(--fs,1))] text-white/70 leading-relaxed break-keep">
            여기는 우주하마 방송 예측의 새 기능을 먼저 써 보는 곳이에요. 바뀐 점이 자주 올라오고, 가끔은 덜 다듬어진 부분이 있을 수 있어요. 써 보다가 이상한 점은 위쪽 의견 버튼으로 알려 주세요.
          </p>
          <div className="mt-8 w-full max-w-[320px] space-y-2.5">
            <button type="button" onClick={() => finish(true)} className="w-full py-3.5 rounded-2xl bg-white text-zinc-900 text-[length:calc(16px*var(--fs,1))] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 active:scale-[.98]">
              <Sparkles className="w-4 h-4 text-purple-600" />베타 기능 살펴보기
            </button>
            <button type="button" onClick={() => finish(false)} className="w-full py-3 rounded-2xl bg-white/10 text-white text-[length:calc(15px*var(--fs,1))] font-semibold cursor-pointer active:scale-[.98]">시작하기</button>
          </div>
          <p className="mt-6 text-[11.5px] text-white/40 break-keep">정식 버전은 uzuhama.web.app 에서 볼 수 있어요</p>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** 돌아가는 카드: 직접 style 을 바꿔서(리액트 다시 그리기 없이) 60fps */
function SpinCard({ ver }: { ver: string }) {
  const card = useRef<HTMLDivElement>(null);
  const shine = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current; if (!el) return;
    const AUTO = 38; // 저절로 돌 때 초당 각도
    let ang = -18, tilt = 0, vel = AUTO, drag: { x: number; y: number; t: number; id: number } | null = null;
    let last = performance.now(), raf = 0, face = 0;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const paint = () => {
      el.style.transform = `rotateX(${tilt.toFixed(2)}deg) rotateY(${ang.toFixed(2)}deg)`;
      if (shine.current) shine.current.style.backgroundPosition = `${(((ang % 360) + 360) % 360) / 3.6}% 50%`;
      const f = Math.floor((((ang + 90) % 360) + 360) % 360 / 180); // 앞/뒤 바뀔 때 살짝 '톡'
      if (drag && f !== face) triggerHaptic(6);
      face = f;
    };
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!drag) {
        const target = reduce ? 0 : AUTO * Math.sign(vel || 1);
        vel += (target - vel) * Math.min(1, dt * 1.6); // 관성이 천천히 줄어 원래 속도로
        ang += vel * dt;
        tilt += (0 - tilt) * Math.min(1, dt * 5);
      }
      paint();
      raf = requestAnimationFrame(loop);
    };
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
      try { el.setPointerCapture(e.pointerId); } catch { /* */ }
      vel = 0;
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const now = performance.now(); const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
      const dt = Math.max(1, now - drag.t) / 1000;
      ang += dx * 0.55;
      tilt = Math.max(-22, Math.min(22, tilt - dy * 0.25));
      vel = vel * 0.6 + ((dx * 0.55) / dt) * 0.4;
      drag = { ...drag, x: e.clientX, y: e.clientY, t: now };
    };
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (performance.now() - drag.t > 90) vel = AUTO * Math.sign(vel || 1); // 멈췄다 놓으면 그냥 다시 천천히
      vel = Math.max(-1400, Math.min(1400, vel));
      drag = null;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  }, []);
  const glare = 'pointer-events-none absolute inset-0 rounded-[28px] mix-blend-overlay opacity-60 bg-[linear-gradient(105deg,transparent_30%,rgba(255,255,255,.55)_45%,transparent_60%)] bg-[length:300%_100%]';
  return (
    <div className="[perspective:900px] select-none" data-no-lp>
      <div ref={card} data-beta-card className="relative w-[180px] h-[240px] [transform-style:preserve-3d] touch-none cursor-grab active:cursor-grabbing will-change-transform" aria-label="돌려 볼 수 있는 베타 카드">
        <div className="absolute inset-0 rounded-[28px] bg-gradient-to-br from-purple-500 via-violet-600 to-indigo-700 shadow-[0_30px_60px_-20px_rgba(139,92,246,.7)] flex flex-col items-center justify-center gap-4 [backface-visibility:hidden] overflow-hidden">
          <img src="/icon-192.png" alt="" draggable={false} className="w-[88px] h-[88px] rounded-[22px] shadow-lg" />
          <span className="px-3 py-1 rounded-full bg-white/20 text-[13px] font-black tracking-[0.2em]">BETA</span>
          <div ref={shine} className={glare} />
        </div>
        <div className="absolute inset-0 rounded-[28px] bg-gradient-to-br from-indigo-700 via-violet-700 to-purple-600 flex flex-col items-center justify-center gap-2 [backface-visibility:hidden] [transform:rotateY(180deg)] overflow-hidden">
          <FlaskConical className="w-12 h-12" />
          <span className="text-[26px] font-black tracking-[0.18em]">BETA</span>
          <span className="text-[12px] font-semibold text-white/70">{ver}</span>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-white/35">밀어서 돌려 보세요</p>
    </div>
  );
}
