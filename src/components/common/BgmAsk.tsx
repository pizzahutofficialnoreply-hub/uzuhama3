import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Music2 } from 'lucide-react';
import { bgmNeedsAsk, answerBgm, setBgm } from '../../utils/bgm';
import { toast } from '../../utils/ui';

/**
 * 앱을 켜면 바로 브금을 틀지 않고: 인트로·처음 안내가 끝난 뒤 'BGM 틀까요?'
 *  - 틀기를 누른 그 순간 재생 (아이폰도 소리 허락이 됨)
 *  - 어느 쪽을 골라도 다음부터는 묻지 않음 (틀기 → 다음엔 바로 틀어요 · 안 틀기 → 꺼 두고 설정에서 다시 켜기)
 *  - 설정 > 배경음을 꺼 두면 묻지 않음
 */
export function BgmAsk() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!bgmNeedsAsk()) return;
    let n = 0; let calm = 0;
    // 화면이 조용해질 때까지 (인트로 · 처음 안내 · 베타 환영 · 튜토리얼 · 열린 창이 없을 때) 기다렸다가
    const id = window.setInterval(() => {
      n++;
      if (!bgmNeedsAsk() || n > 600) { window.clearInterval(id); return; }
      const busy = document.documentElement.classList.contains('intro-on') || !!document.querySelector('[aria-modal="true"], [data-tutorial-root], #boot-splash') || document.hidden;
      calm = busy ? 0 : calm + 1;
      if (calm >= 3) { window.clearInterval(id); setOpen(true); }
    }, 500);
    return () => window.clearInterval(id);
  }, []);
  const answer = (yes: boolean) => {
    setOpen(false);
    if (yes) { answerBgm(true, true); return; }
    answerBgm(false, false);
    setBgm({ on: false });
    toast('BGM은 설정 › 배경음에서 다시 켤 수 있어요');
  };
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="bgm-ask" role="dialog" aria-label="BGM 틀까요?"
          className="fixed inset-x-3 z-[350] mx-auto max-w-[420px] bottom-[calc(96px+env(safe-area-inset-bottom))] rounded-[24px] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl shadow-[0_18px_50px_-14px_rgba(0,0,0,.45)] border border-zinc-200/70 dark:border-zinc-800 p-4"
          initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.97 }} transition={{ type: 'spring', stiffness: 460, damping: 36 }}>
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300 flex items-center justify-center shrink-0"><Music2 className="w-5 h-5" /></span>
            <div className="min-w-0">
              <p className="text-[length:calc(16px*var(--fs,1))] font-black text-zinc-900 dark:text-white">BGM 틀까요?</p>
              <p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 break-keep">우주하마 라이브 브금이에요</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => answer(false)} className="py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-[length:calc(14px*var(--fs,1))] font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">안 틀기</button>
            <button type="button" onClick={() => answer(true)} className="py-2.5 rounded-2xl bg-purple-600 text-white text-[length:calc(14px*var(--fs,1))] font-bold cursor-pointer">틀기</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
