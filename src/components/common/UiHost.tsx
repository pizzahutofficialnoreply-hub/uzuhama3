import { useEffect, useRef, useState } from 'react';
import { SheetHandle } from './SheetHandle';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { TOAST_EVENT } from './ItemMenu';
import { CONFIRM_EVENT, CHOOSE_EVENT, type ConfirmOpts, type ChooseOption } from '../../utils/ui';
import { EyeOff, Flag, Trash2, Share, Bookmark } from 'lucide-react';
import { cn } from '../../utils';

/**
 * 앱 공통 알림 자리
 *  - 토스트: 안내만 하는 알림 (예전 alert 창 대신). 화면 아래에 잠깐 떴다 사라짐, 눌러서 닫기
 *  - 확인 시트: 고르거나 지우는 것처럼 선택이 필요한 확인 (예전 confirm 창 대신). 밑에서 올라옴
 */
type ToastItem = { id: number; text: string; kind: 'info' | 'success' | 'error'; out?: boolean; undo?: () => unknown; action?: { label: string; onClick: () => void }; sticky?: boolean };

/** 관리자 화면에서 뜬 알림은 관리자 › 이력에 남김 (서버가 이력에 적음) */
async function noteAdmin(text: string) {
  try {
    if (typeof window === 'undefined' || !window.location.pathname.startsWith('/admin')) return;
    const { auth } = await import('../../lib/firebase');
    const { isAdminUser, adminSessionValid } = await import('../../utils/adminAuth');
    if (!isAdminUser(auth.currentUser) || !adminSessionValid()) return;
    const token = await auth.currentUser!.getIdToken();
    const base = /vercel\.app$|localhost|127\.0\.0\.1/.test(window.location.hostname) ? '' : 'https://uzuhama.vercel.app';
    await fetch(`${base}/api/admin/mutate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action: 'note', text }) });
  } catch { /* 이력은 못 남겨도 됨 */ }
}
let seq = 0;

const kindOf = (t: string): ToastItem['kind'] =>
  /실패|못했|못 했|오류|에러|없어요|안 돼|안돼|할 수 없|잘못|초과|막혔|거절/.test(t) ? 'error' : /했어요|됐어요|되었어요|완료|저장|복사|보냈|반영/.test(t) ? 'success' : 'info';

export function UiHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirm, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  // 사라질 때: 표시만 바꿔 CSS 로 흐려지며 내려간 뒤 지움 (애니메이션 라이브러리의 퇴장 처리에서 깜빡이던 문제)
  const dismissToast = (id: number) => {
    setToasts((list) => list.map((x) => (x.id === id ? { ...x, out: true } : x)));
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 260);
  };
  useEffect(() => {
    const on = (e: Event) => {
      const d: any = (e as CustomEvent).detail;
      const text = String(typeof d === 'string' ? d : d?.text || '').trim();
      if (!text) return;
      const kind: ToastItem['kind'] = (typeof d === 'object' && d?.kind) || kindOf(text);
      const id = ++seq;
      const undo = typeof d === 'object' && typeof d?.undo === 'function' ? d.undo : undefined;
      const action = typeof d === 'object' && d?.action && typeof d.action.onClick === 'function' ? d.action as { label: string; onClick: () => void } : undefined;
      const sticky = typeof d === 'object' && d?.sticky === true;
      setToasts((list) => [...list.filter((x) => x.text !== text), { id, text, kind, undo, action, sticky }].slice(-3));
      // 되돌리기·이동 버튼이 있으면 누를 시간을 넉넉히
      if (!sticky) window.setTimeout(() => dismissToast(id), undo || action ? 9000 : Math.min(7000, 2400 + text.length * 55));
      void noteAdmin(text);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => window.removeEventListener(TOAST_EVENT, on);
  }, []);

  useEffect(() => {
    const on = (e: Event) => setConfirm((e as CustomEvent).detail);
    window.addEventListener(CONFIRM_EVENT, on);
    return () => window.removeEventListener(CONFIRM_EVENT, on);
  }, []);

  const [choose, setChoose] = useState<{ title?: string; message?: string; options: ChooseOption[]; resolve: (v: string | null) => void } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setChoose((e as CustomEvent).detail);
    window.addEventListener(CHOOSE_EVENT, on);
    return () => window.removeEventListener(CHOOSE_EVENT, on);
  }, []);
  const pick = (v: string | null) => { choose?.resolve(v); setChoose(null); };
  useEffect(() => {
    if (!choose) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') pick(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [choose]); // eslint-disable-line react-hooks/exhaustive-deps
  const OptIcon = { hide: EyeOff, flag: Flag, trash: Trash2, share: Share, save: Bookmark };

  const answer = (v: boolean) => { confirm?.resolve(v); setConfirm(null); };
  useEffect(() => {
    if (!confirm) return;
    const t = window.setTimeout(() => okRef.current?.focus(), 60);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') answer(false); };
    window.addEventListener('keydown', key);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', key); };
  }, [confirm]); // eslint-disable-line react-hooks/exhaustive-deps

  const Icon = { info: Info, success: CheckCircle2, error: XCircle };
  return createPortal(
    <>
      <div className="fixed left-0 right-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[600] flex flex-col items-center gap-2 px-4 pointer-events-none" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.kind];
          return (
            <div
              key={t.id}
              role="status"
              onClick={() => { if (!t.sticky) dismissToast(t.id); }}
              className={cn('ui-toast pointer-events-auto w-max max-w-[min(94vw,520px)] flex items-center gap-2.5 pl-3.5 pr-2 py-2 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white text-sm text-left cursor-pointer', !t.undo && !t.action && 'pr-4 py-2.5', t.out && 'ui-toast-out')}
            >
              <I className={cn('w-4 h-4 shrink-0', t.kind === 'error' ? 'text-red-400' : t.kind === 'success' ? 'text-emerald-400' : 'text-purple-300')} />
              <span className="font-semibold whitespace-pre-line break-keep leading-snug">{t.text}</span>
              {t.undo && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const fn = t.undo!;
                    dismissToast(t.id);
                    try { await fn(); window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { text: '되돌렸어요', kind: 'success' } })); }
                    catch (err: any) { window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { text: `되돌리지 못했어요: ${err?.message || err}`, kind: 'error' } })); }
                  }}
                  className="ml-1 shrink-0 px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[length:calc(12.5px*var(--fs,1))] font-black text-purple-200 cursor-pointer"
                >
                  되돌리기
                </button>
              )}
              {t.action && (
                <button type="button" onClick={(e) => { e.stopPropagation(); dismissToast(t.id); t.action!.onClick(); }} className="ml-1 shrink-0 px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[length:calc(12.5px*var(--fs,1))] font-black text-purple-200 cursor-pointer">
                  {t.action.label}
                </button>
              )}
              {t.sticky && (
                <button type="button" aria-label="닫기" onClick={(e) => { e.stopPropagation(); dismissToast(t.id); }} className="shrink-0 w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/15 text-zinc-300 text-base leading-none cursor-pointer">✕</button>
              )}
            </div>
          );
        })}
      </div>

      <AnimatePresence>
        {confirm && (
          <div className="fixed inset-0 z-[610] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={confirm.title || '확인'}>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/45" onClick={() => answer(false)} />
            <motion.div
              initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="sheet-fill relative w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(20px+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl"
            >
              <SheetHandle onClose={() => answer(false)} />
              <div className="flex items-start gap-3">
                {confirm.danger && <span className="w-9 h-9 rounded-full bg-red-50 dark:bg-red-950/40 flex items-center justify-center shrink-0"><AlertTriangle className="w-4.5 h-4.5 text-red-500" /></span>}
                <div className="min-w-0">
                  {confirm.title && <p className="text-[length:calc(17px*var(--fs,1))] font-bold text-zinc-900 dark:text-white break-keep">{confirm.title}</p>}
                  {confirm.message && <p className={cn('text-sm text-zinc-600 dark:text-zinc-300 whitespace-pre-line break-keep leading-relaxed', confirm.title && 'mt-1')}>{confirm.message}</p>}
                </div>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => answer(false)} className="py-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-sm font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">{confirm.cancelText || '취소'}</button>
                <button ref={okRef} type="button" onClick={() => answer(true)} className={cn('py-3 rounded-2xl text-sm font-bold text-white cursor-pointer', confirm.danger ? 'bg-red-500' : 'bg-purple-600')}>{confirm.confirmText || '확인'}</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {choose && (
          <div className="fixed inset-0 z-[610] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={choose.title || '고르기'}>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/45" onClick={() => pick(null)} />
            <motion.div
              initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="sheet-fill relative w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] sm:pb-4 shadow-2xl"
            >
              <SheetHandle onClose={() => pick(null)} />
              {choose.title && <p className="px-1 text-[length:calc(15px*var(--fs,1))] font-bold text-zinc-900 dark:text-white line-clamp-2 break-keep">{choose.title}</p>}
              {choose.message && <p className="px-1 mt-0.5 text-xs text-zinc-500 break-keep">{choose.message}</p>}
              <div className="mt-3 space-y-1.5">
                {choose.options.map((o) => {
                  const I = o.icon ? OptIcon[o.icon] : null;
                  return (
                    <button key={o.value} type="button" onClick={() => pick(o.value)} className={cn('w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl text-left cursor-pointer bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-800/70 dark:hover:bg-zinc-800', o.danger && 'text-red-600')}>
                      {I && <span className={cn('w-9 h-9 rounded-full flex items-center justify-center shrink-0', o.danger ? 'bg-red-100 dark:bg-red-950/50' : 'bg-white dark:bg-zinc-900')}><I className="w-4 h-4" /></span>}
                      <span className="min-w-0">
                        <span className="block text-sm font-bold">{o.label}</span>
                        {o.desc && <span className="block text-[length:calc(11.5px*var(--fs,1))] text-zinc-500 break-keep">{o.desc}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" onClick={() => pick(null)} className="mt-2 w-full py-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-sm font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">취소</button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
}
