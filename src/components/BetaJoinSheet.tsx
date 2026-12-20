import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { FlaskConical, AlertTriangle, ShieldAlert, Database, BellRing, Check, ExternalLink } from 'lucide-react';
import { SheetHandle } from './common/SheetHandle';
import { SHEET_T, SHEET_EXIT } from '../utils/motion';

export const BETA_URL = 'https://uzuhama-beta.web.app';
export const MAIN_URL = 'https://uzuhama.web.app';

/**
 * 설정 > 베타 테스트 참여하기: 베타가 어떤 곳인지 · 조심할 점을 충분히 알린 뒤에 베타 링크를 엶
 *  - '확인했어요'에 체크해야 열기 버튼이 눌림
 */
export function BetaJoinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [ok, setOk] = useState(false);
  useEffect(() => { if (open) setOk(false); }, [open]);
  const go = () => {
    if (!ok) return;
    try { window.open(BETA_URL, '_blank', 'noopener'); } catch { location.href = BETA_URL; }
    onClose();
  };
  const items = [
    { icon: <AlertTriangle />, tone: 'text-amber-500', title: '안정성은 보장되지 않아요', desc: '아직 다듬는 중인 기능이 먼저 올라와요. 화면이 멈추거나, 확률·기록 같은 숫자가 잠깐 틀리거나, 기능이 예고 없이 바뀌거나 빠질 수 있어요.' },
    { icon: <ShieldAlert />, tone: 'text-rose-500', title: '보안 점검이 덜 된 상태예요', desc: '정식 버전보다 검토를 덜 거친 코드가 올라가요. 이 사이트는 비밀번호나 결제 정보를 받지 않지만, 베타에서 이상한 창이나 입력 요청이 보이면 아무것도 넣지 말고 알려 주세요.' },
    { icon: <Database />, tone: 'text-sky-500', title: '설정과 목록은 따로 저장돼요', desc: '베타는 주소가 달라서 이 기기의 설정·재생목록·시청 기록이 그대로 넘어가지 않아요. 베타에서 바꾼 것도 정식 버전에는 안 생겨요.' },
    { icon: <BellRing />, tone: 'text-purple-500', title: '알림이 두 번 올 수 있어요', desc: '베타에서도 알림을 켜면 정식 버전 알림과 따로 와요. 하나만 받고 싶으면 한쪽 알림을 꺼 주세요.' },
  ];
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center">
          <motion.div className="absolute inset-0 bg-black/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" aria-label="베타 테스트 참여하기"
            className="mb-in sheet-fill relative w-full sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] shadow-2xl"
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={SHEET_EXIT} transition={SHEET_T}>
            <div className="shrink-0 px-5 pt-4"><SheetHandle onClose={onClose} /></div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-0 pb-[calc(20px+env(safe-area-inset-bottom))] sm:pb-5">
            <div className="flex flex-col items-center text-center">
              <span className="w-12 h-12 rounded-2xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-300 flex items-center justify-center"><FlaskConical className="w-6 h-6" /></span>
              <p className="mt-3 text-[length:calc(18px*var(--fs,1))] font-black text-zinc-900 dark:text-white break-keep">베타 테스트에 참여할까요?</p>
              <p className="mt-1 text-[length:calc(13px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 break-keep leading-relaxed">새 기능을 정식 버전보다 먼저 써 보고 의견을 보내는 곳이에요. 들어가기 전에 아래 내용을 꼭 읽어 주세요.</p>
            </div>
            <ul className="mt-4 space-y-2.5">
              {items.map((it) => (
                <li key={it.title} className="flex gap-3 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60">
                  <span className={`shrink-0 mt-0.5 [&>svg]:w-5 [&>svg]:h-5 ${it.tone}`}>{it.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-[length:calc(14px*var(--fs,1))] font-bold text-zinc-900 dark:text-white break-keep">{it.title}</span>
                    <span className="block mt-0.5 text-[length:calc(12.5px*var(--fs,1))] text-zinc-600 dark:text-zinc-400 break-keep leading-relaxed">{it.desc}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[length:calc(12px*var(--fs,1))] text-zinc-500 break-keep leading-relaxed text-center">베타 주소: uzuhama-beta.web.app · 언제든 베타의 설정 &gt; 베타 테스트에서 정식 버전으로 돌아올 수 있어요.</p>
            <button type="button" role="checkbox" aria-checked={ok} onClick={() => setOk(!ok)}
              className="mt-4 w-full flex items-center gap-2.5 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-700 text-left cursor-pointer">
              <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${ok ? 'bg-purple-600 text-white' : 'border-2 border-zinc-300 dark:border-zinc-600'}`}>{ok && <Check className="w-3.5 h-3.5" strokeWidth={3} />}</span>
              <span className="text-[length:calc(13.5px*var(--fs,1))] font-semibold text-zinc-800 dark:text-zinc-200 break-keep">위 내용을 읽었고, 불안정할 수 있다는 걸 알아요</span>
            </button>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={onClose} className="py-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-[length:calc(14px*var(--fs,1))] font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">다음에</button>
              <button type="button" onClick={go} disabled={!ok} className="py-3 rounded-2xl bg-purple-600 disabled:bg-zinc-300 dark:disabled:bg-zinc-700 disabled:text-zinc-500 text-white text-[length:calc(14px*var(--fs,1))] font-bold cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 transition-colors">베타 열기<ExternalLink className="w-4 h-4" /></button>
            </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
