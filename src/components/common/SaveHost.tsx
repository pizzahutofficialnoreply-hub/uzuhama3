import React, { useEffect, useState } from 'react';
import { SheetHandle } from './SheetHandle';
import { rememberFeedback } from '../../utils/myFeedback';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Flag, ListPlus, Plus, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { REPORT_EVENT, type ReportTarget } from './ItemMenu';
import { useBackToClose } from '../../hooks/useBackToClose';
import { checkSubmit, noteSubmit, visitorId } from '../../utils/submitGuard';
import { usePrefs } from '../../utils/userPrefs';
import { addToYoutubePlaylist, cachedYoutubePlaylists, createYoutubePlaylist, isYoutubeSignedIn, listMyYoutubePlaylists, onYoutubeConfig, youtubeSaveEnabled, type YtPlaylist } from '../../utils/youtubeAccount';
import { cn } from '../../utils';
import {
  SAVE_EVENT, addToList, createList, getMyPlaylists, listsContaining, removeFromList, setDefaultList, setDefaultYoutube, useMyPlaylists, type MyItem,
} from '../../utils/myPlaylists';
import { YoutubeLogo } from './MediaIcons';
import { hasAiSummary } from './AiSummaryHost';

/**
 * 저장 버튼을 누르면 뜨는 창 + 저장 알림 (App 에 한 번만 둠)
 * - 기본 목록이 정해져 있으면 묻지 않고 바로 저장하고 아래에 '저장했어요 · 바꾸기' 알림
 * - 아니면 '어디에 저장할까요?' 창: 내 재생목록(여러 개 체크) · 새 목록 · 유튜브에서 저장 · 다음부터 묻지 않기
 */
type Item = Omit<MyItem, 'addedAt'>;

const REASONS = (t: ReportTarget, hasAi: boolean) => t.widget ? [
  { key: 'wrong_widget', label: '숫자·그래프가 이상해요' },
  { key: 'wrong_date', label: '방송 기록이 빠졌거나 틀려요' },
  { key: 'other', label: '기타' },
] : t.recap ? [
  { key: 'wrong_recap', label: '결산 숫자·내용이 틀려요' },
  { key: 'wrong_game_name', label: '게임 이름이 달라요' },
  { key: 'wrong_date', label: '방송 날짜가 달라요' },
  { key: 'other', label: '기타' },
] : [
  ...(hasAi ? [{ key: 'wrong_ai_summary', label: 'AI 영상 요약이 틀려요' }] : []),
  ...(t.search.concepts.length ? [{ key: 'not_match', label: `'${t.search.concepts.join(' · ')}'에 안 맞아요` }] : t.search.query ? [{ key: 'not_match', label: `'${t.search.query}' 검색 결과에 안 맞아요` }] : []),
  { key: 'wrong_link_live', label: '연결된 생방송이 틀려요' },
  { key: 'wrong_link_short', label: '연결된 쇼츠가 틀려요' },
  { key: 'wrong_link_edit', label: '연결된 편집본이 틀려요' },
  { key: 'wrong_game_name', label: '게임 이름이 달라요' },
  { key: 'wrong_game_link', label: '게임 링크가 달라요' },
  { key: 'wrong_date', label: '방송 날짜가 달라요' },
  { key: 'other', label: '기타' },
];

/** 맞는 내용을 적는 칸(선택): 이유별 안내 */
const FIX_HINT: Record<string, string> = {
  wrong_link_live: '맞는 생방송 링크 또는 제목 (선택)',
  wrong_link_short: '맞는 쇼츠 링크 또는 제목 (선택)',
  wrong_link_edit: '맞는 편집본 링크 또는 제목 (선택)',
  wrong_game_name: '맞는 게임 이름 (선택)',
  wrong_game_link: '맞는 게임 링크 (선택)',
  wrong_date: '맞는 방송 날짜 (선택)',
};

/** ⋮ > 신고: 이유 고르기 + 한 줄 의견 → 제보함(feedbacks)에. 하루 한 번 검색 조정에 쓰임 */
function ReportSheet({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  useBackToClose(true, onClose);
  // 이 영상에 다 끝난 AI 요약이 있으면 'AI 요약이 틀려요'
  const [hasAi, setHasAi] = useState(Boolean(target.aiSummary));
  useEffect(() => {
    if (target.aiSummary || !/^[\w-]{11}$/.test(target.id)) return;
    let alive = true;
    hasAiSummary(target.id).then((v) => { if (alive && v) setHasAi(true); });
    return () => { alive = false; };
  }, [target.id, target.aiSummary]);
  const reasons = REASONS(target, hasAi);
  const [reason, setReason] = useState(target.reason && reasons.some((r) => r.key === target.reason) ? target.reason : reasons[0].key);
  const [note, setNote] = useState('');
  const [fix, setFix] = useState(''); // 맞는 링크·이름 (선택)
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const send = async () => {
    const guardKey = `${target.id}|${reason}|${(target.search.query || '').trim().toLowerCase()}`;
    const blocked = checkSubmit('report', guardKey);
    if (blocked) { alert(blocked); return; }
    setBusy(true);
    try {
      const label = reasons.find((r) => r.key === reason)?.label || reason;
      const fref = await addDoc(collection(db, 'feedbacks'), {
        type: 'search_report',
        vid: visitorId(),
        reason,
        // 연결·게임·날짜 문제는 관리자 '연동' 탭으로
        route: target.recap || target.widget ? null : reason === 'wrong_ai_summary' ? 'ai' : reason.startsWith('wrong_') ? (reason === 'wrong_game_name' || reason === 'wrong_game_link' ? 'game' : 'link') : null,
        videoId: target.id,
        kind: target.kind,
        query: target.search.query || null,
        concepts: target.search.concepts,
        understood: target.search.understood || null,
        note: note.trim() || null,
        suggest: FIX_HINT[reason] && fix.trim() ? fix.trim().slice(0, 300) : null,
        title: target.widget ? `[분석 신고] ${target.widget} · ${label}`.slice(0, 120) : target.recap ? `[결산 신고] ${target.recap} · ${label}`.slice(0, 120) : reason === 'wrong_ai_summary' ? `[AI 요약 신고] ${target.title}`.slice(0, 120) : `[검색 신고] ${label}`,
        content: [target.widget ? `분석: ${target.widget}` : target.recap ? `결산: ${target.recap}` : `영상: ${target.title}`, target.recap || target.widget ? '' : `https://youtu.be/${target.id}`, target.search.query ? `검색어: ${target.search.query}` : '', target.search.understood ? `해석: ${target.search.understood}` : '', FIX_HINT[reason] && fix.trim() ? `맞는 내용: ${fix.trim().slice(0, 300)}` : '', note.trim() ? `의견: ${note.trim()}` : ''].filter(Boolean).join('\n'),
        createdAt: serverTimestamp(),
      });
      noteSubmit('report', guardKey);
      rememberFeedback(fref.id, '신고', `${label} · ${target.title || ''}`, note.trim());
      setDone(true);
      window.setTimeout(onClose, 1100);
    } catch (e) {
      console.error(e);
      alert('보내지 못했어요. 잠시 후 다시 해 주세요.');
    } finally { setBusy(false); }
  };
  return (
    <motion.div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <motion.div role="dialog" aria-modal="true" aria-label="신고하기"
        initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        className="sheet-fill relative w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <SheetHandle onClose={onClose} />
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-black text-zinc-900 dark:text-white flex items-center gap-1.5"><Flag className="w-4 h-4 text-red-500" /> 무엇이 문제인가요?</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer" aria-label="닫기"><X className="w-4 h-4" /></button>
        </div>
        <p className="mt-0.5 text-xs text-zinc-500 line-clamp-1">{target.title}</p>
        {done ? (
          <p className="py-8 text-center text-sm font-bold text-purple-600">고마워요! 검색을 고칠 때 참고할게요.</p>
        ) : (
          <>
            <div className="mt-4 space-y-1" role="radiogroup">
              {reasons.map((r) => (
                <button key={r.key} type="button" role="radio" aria-checked={reason === r.key} onClick={() => setReason(r.key)}
                  className={cn('w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-semibold cursor-pointer', reason === r.key ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200')}>
                  <span className={cn('w-4 h-4 rounded-full border-2 shrink-0', reason === r.key ? 'border-purple-600 bg-purple-600 shadow-[inset_0_0_0_2px_white] dark:shadow-[inset_0_0_0_2px_#18181b]' : 'border-zinc-300 dark:border-zinc-600')} />
                  {r.label}
                </button>
              ))}
            </div>
            {FIX_HINT[reason] && <input value={fix} onChange={(e) => setFix(e.target.value)} maxLength={300} placeholder={FIX_HINT[reason]} className="mt-3 w-full px-3 py-2 text-sm rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none focus:ring-2 focus:ring-purple-500" />}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} placeholder="더 알려 주실 게 있으면 (선택)" className={`${FIX_HINT[reason] ? 'mt-2' : 'mt-3'} w-full px-3 py-2 text-sm rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none focus:ring-2 focus:ring-purple-500`} />
            {reason === 'not_match' && <p className="mt-1.5 text-[length:calc(11px*var(--fs,1))] text-zinc-500">모인 신고는 하루 한 번 검색에 반영돼요. 이 검색어에서는 이 영상이 빠지게 돼요.</p>}
            {reason.startsWith('wrong_') && <p className="mt-1.5 text-[length:calc(11px*var(--fs,1))] text-zinc-500">확인하고 고칠게요. 맞는 내용을 알면 적어 주세요 (안 적어도 돼요).</p>}
            <button type="button" disabled={busy} onClick={send} className="mt-3 w-full h-11 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-sm font-bold cursor-pointer disabled:opacity-60">보내기</button>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}

export function SaveHost() {
  const [report, setReport] = useState<ReportTarget | null>(null);
  useEffect(() => {
    const on = (e: Event) => setReport((e as CustomEvent).detail as ReportTarget);
    window.addEventListener(REPORT_EVENT, on);
    return () => window.removeEventListener(REPORT_EVENT, on);
  }, []);
  return (
    <>
      <SaveSheetHost />
      {createPortal(<AnimatePresence>{report && <ReportSheet key="report" target={report} onClose={() => setReport(null)} />}</AnimatePresence>, document.body)}
    </>
  );
}

function SaveSheetHost() {
  const store = useMyPlaylists();
  const [item, setItem] = useState<Item | null>(null);
  const [toast, setToast] = useState<{ text: string; item: Item } | null>(null);
  const [newName, setNewName] = useState('');
  const [remember, setRemember] = useState(false);
  const [rememberYt, setRememberYt] = useState(false);
  const [rememberId, setRememberId] = useState<string | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const { item: it, forceAsk } = (e as CustomEvent).detail as { item: Item; forceAsk?: boolean };
      const s = getMyPlaylists();
      // 기본이 '내 유튜브 재생목록'이면 바로 담기 (로그인이 필요하면 구글 창이 뜸)
      if (s.defaultYoutube && youtubeSaveEnabled() && !forceAsk && it.kind !== 'short') {
        const yt = s.defaultYoutube;
        addToYoutubePlaylist(yt.id, it.id)
          .then((r) => setToast({ text: r === 'exists' ? `유튜브 '${yt.title}'에 이미 들어 있어요` : `유튜브 '${yt.title}'에 저장했어요`, item: it }))
          .catch((err) => setToast({ text: String(err?.message || err), item: it }));
        return;
      }
      const def = s.defaultListId && s.lists.find((l) => l.id === s.defaultListId);
      if (def && !forceAsk) {
        if (def.items.some((x) => x.id === it.id)) {
          removeFromList(def.id, it.id);
          setToast({ text: `'${def.name}'에서 뺐어요`, item: it });
        } else {
          addToList(def.id, it);
          setToast({ text: `'${def.name}'에 저장했어요`, item: it });
        }
        return;
      }
      setItem(it);
      setNewName('');
      setRemember(false);
      setRememberYt(false);
      setRememberId(s.defaultListId);
      // 유튜브에 로그인돼 있으면: 지난번 목록을 바로 보여 주고 뒤에서 새로 불러옴 (로그인 창은 안 뜸)
      if (youtubeSaveEnabled() && isYoutubeSignedIn() && it.kind !== 'short') {
        setYt({ state: 'list', lists: cachedYoutubePlaylists() || [], sel: [] });
        listMyYoutubePlaylists().then((lists) => setYt((st) => (st.state === 'list' ? { ...st, lists } : st))).catch(() => { /* 그대로 */ });
      } else setYt({ state: 'idle' });
    };
    window.addEventListener(SAVE_EVENT, on);
    return () => window.removeEventListener(SAVE_EVENT, on);
  }, []);

  // 다른 곳에서 띄우는 짧은 알림은 UiHost 가 맡음 (여기는 저장 알림만)
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useBackToClose(Boolean(item), () => setItem(null));
  /** commit: '완료'를 눌렀을 때만 고른 유튜브 재생목록에 실제로 담음 (닫기·바깥 누르기는 유튜브 쪽은 안 담음) */
  const close = (commit = false) => {
    const it = item;
    const sel = (yt.sel || []).map((id) => (yt.lists || []).find((p) => p.id === id)).filter(Boolean) as YtPlaylist[];
    if (it && commit && sel.length) {
      const last = sel[sel.length - 1];
      if (rememberYt) setDefaultYoutube({ id: last.id, title: last.title });
      Promise.allSettled(sel.map((p) => addToYoutubePlaylist(p.id, it.id))).then((rs) => {
        const bad = rs.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        if (bad) { setToast({ text: String(bad.reason?.message || bad.reason), item: it }); return; }
        const allExist = rs.every((r) => r.status === 'fulfilled' && r.value === 'exists');
        const name = sel.length === 1 ? `'${last.title}'` : `${sel.length}개 재생목록`;
        setToast({ text: allExist ? `유튜브 ${name}에 이미 들어 있어요` : `유튜브 ${name}에 저장했어요`, item: it });
      });
    } else if (it && remember) {
      // 체크한 목록 중 하나(마지막으로 고른 것)를 기본으로
      const inLists = listsContaining(it.id);
      const pick = rememberId && inLists.includes(rememberId) ? rememberId : inLists[inLists.length - 1];
      if (pick) setDefaultList(pick);
    }
    setItem(null);
  };

  const inLists = item ? store.lists.filter((l) => l.items.some((x) => x.id === item.id)).map((l) => l.id) : [];
  const toggle = (id: string) => {
    if (!item) return;
    if (inLists.includes(id)) removeFromList(id, item.id);
    else { addToList(id, item); setRememberId(id); }
  };
  const addNew = () => {
    if (!item) return;
    const l = createList(newName || (store.lists.length ? `재생목록 ${store.lists.length + 1}` : '나중에 볼 영상'));
    addToList(l.id, item);
    setRememberId(l.id);
    setNewName('');
  };
  // 내 유튜브 재생목록 (관리자가 클라이언트 ID 를 넣었을 때)
  const [ytOn, setYtOn] = useState(youtubeSaveEnabled());
  const ytLab = usePrefs().labYtSave !== false;
  useEffect(() => onYoutubeConfig(() => setYtOn(youtubeSaveEnabled())), []);
  // sel: 고른(체크한) 유튜브 재생목록 — 실제 저장은 '완료'를 누를 때 한 번에 (그 전엔 체크·해제만)
  const [yt, setYt] = useState<{ state: 'idle' | 'loading' | 'list' | 'error'; lists?: YtPlaylist[]; sel?: string[]; making?: boolean; error?: string }>({ state: 'idle' });
  const [ytNew, setYtNew] = useState('');
  const openYoutube = () => {
    setYt({ state: 'loading' });
    listMyYoutubePlaylists().then((lists) => setYt({ state: 'list', lists, sel: [] })).catch((e) => setYt({ state: 'error', error: String(e?.message || e) }));
  };
  const toggleYt = (p: YtPlaylist) => setYt((st) => {
    const sel = st.sel || [];
    return { ...st, error: undefined, sel: sel.includes(p.id) ? sel.filter((x) => x !== p.id) : [...sel, p.id] };
  });
  const newYt = async () => {
    if (yt.making) return;
    setYt((s) => ({ ...s, making: true, error: undefined }));
    try {
      const p = await createYoutubePlaylist(ytNew.trim() || '우주하마 모아 보기');
      setYtNew('');
      setYt((s) => ({ ...s, lists: [p, ...(s.lists || []).filter((x) => x.id !== p.id)] }));
      setYt((st) => ({ ...st, sel: [...(st.sel || []).filter((x) => x !== p.id), p.id] }));
    } catch (e: any) { setYt((s) => ({ ...s, error: String(e?.message || e) })); }
    finally { setYt((s) => ({ ...s, making: false })); }
  };
  // 아이폰: 키보드가 올라오면 창을 키보드 위로 올리고, 창 아래(키보드와 사이)는 창 색으로 채움
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!item || !vv) return;
    const on = () => setKb(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    on(); vv.addEventListener('resize', on); vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); setKb(0); };
  }, [item]);
  const ytFirst = ytLab && ytOn && yt.state === 'list' && item?.kind !== 'short';
  const ytUrl = item ? (item.kind === 'short' ? `https://www.youtube.com/shorts/${item.id}` : `https://www.youtube.com/watch?v=${item.id}`) : '';

  return createPortal(
    <>
      <AnimatePresence>
        {item && (
          <motion.div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center" style={{ paddingBottom: kb }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => close()} />
            <motion.div
              role="dialog" aria-modal="true" aria-label="저장할 곳 고르기"
              initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="sheet-fill relative w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              {/* 창 아래를 창 색으로 길게 채움 (키보드가 올라와도 뒷화면이 비쳐 보이지 않게) */}
              <div aria-hidden className="sm:hidden pointer-events-none absolute left-[-1px] right-[-1px] top-full h-[100vh] bg-white dark:bg-zinc-900 border-x border-zinc-200 dark:border-zinc-800" />
              <SheetHandle onClose={close} />
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-black text-zinc-900 dark:text-white">어디에 저장할까요?</h3>
                <button type="button" onClick={() => close()} className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer" aria-label="닫기"><X className="w-4 h-4" /></button>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500 line-clamp-1">{item.title}</p>

{/* 유튜브에 로그인돼 있으면 유튜브 재생목록을 위에 (목록을 미리 불러 둔 채) */}
              {ytFirst && <>              {ytLab && <div className={ytFirst ? 'mt-4 pb-3 border-b border-zinc-100 dark:border-zinc-800' : 'mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800'}>
                {ytOn && item.kind !== 'short' ? (
                  yt.state === 'list' ? (
                    <div>
                      <p className="mb-1.5 text-[length:calc(11px*var(--fs,1))] font-bold text-zinc-500 flex items-center gap-1"><YoutubeLogo className="w-3.5 h-3.5 text-red-600" /> 내 유튜브 재생목록</p>
                      <div className="max-h-44 overflow-y-auto -mx-1 px-1 space-y-1">
                        {(yt.lists || []).map((p) => {
                          const on = (yt.sel || []).includes(p.id);
                          return (
                            <button key={p.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggleYt(p)} className={cn('w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left cursor-pointer', on ? 'bg-red-50 dark:bg-red-950/30' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800')}>
                              <span className={cn('w-5 h-5 rounded-md border flex items-center justify-center shrink-0', on ? 'bg-red-600 border-red-600' : 'border-zinc-300 dark:border-zinc-600')}>{on && <Check className="w-3.5 h-3.5 text-white" />}</span>
                              <span className="flex-1 min-w-0 text-sm font-semibold truncate">{p.title}</span>
                              <span className="text-[length:calc(11px*var(--fs,1))] text-zinc-400">{p.count}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <input value={ytNew} onChange={(e) => setYtNew(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newYt()} placeholder="새 유튜브 재생목록 (비공개)" className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700" />
                        <button type="button" onClick={newYt} disabled={yt.making} className="shrink-0 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"><Plus className="w-3.5 h-3.5" /> {yt.making ? '만드는 중' : '만들기'}</button>
                      </div>
                      {yt.error && <p className="mt-1.5 text-[length:calc(11px*var(--fs,1))] text-red-600">{yt.error}</p>}
                      {/* 사이트 재생목록과 같은 방식: 체크하고 담으면, 다음부터 저장 버튼만 눌러도 마지막에 고른 유튜브 재생목록에 바로 */}
                      <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
                        <input type="checkbox" checked={rememberYt} onChange={(e) => { setRememberYt(e.target.checked); if (e.target.checked) setRemember(false); }} className="accent-red-600" />
                        다음부터 묻지 않고 마지막에 고른 유튜브 재생목록에 바로 저장
                      </label>
                    </div>
                  ) : (
                    <button type="button" onClick={openYoutube} disabled={yt.state === 'loading'} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-left cursor-pointer">
                      <YoutubeLogo className="w-5 h-5 text-red-600 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-zinc-800 dark:text-zinc-100">{yt.state === 'loading' ? '유튜브 재생목록 불러오는 중…' : '내 유튜브 재생목록에 저장'}</span>
                        <span className={cn('block text-[length:calc(11px*var(--fs,1))]', yt.state === 'error' ? 'text-red-600' : 'text-zinc-500')}>{yt.state === 'error' ? yt.error : '구글 계정으로 로그인하면 바로 담아요'}</span>
                      </span>
                    </button>
                  )
                ) : (
                  <a href={ytUrl} target="_blank" rel="noreferrer" onClick={() => close()} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors">
                    <YoutubeLogo className="w-5 h-5 text-red-600 shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-zinc-800 dark:text-zinc-100">유튜브에서 저장</span>
                      <span className="block text-[length:calc(11px*var(--fs,1))] text-zinc-500">유튜브가 열리면 '저장'을 눌러 주세요</span>
                    </span>
                  </a>
                )}
              </div>}

</>}
              <p className={cn(ytFirst ? 'mt-3' : 'mt-4', 'mb-1.5 text-[length:calc(11px*var(--fs,1))] font-bold text-zinc-500')}>이 사이트의 내 재생목록 (이 기기에 저장)</p>
              <div className="max-h-56 overflow-y-auto -mx-1 px-1 space-y-1">
                {store.lists.map((l) => {
                  const on = inLists.includes(l.id);
                  return (
                    <button key={l.id} type="button" onClick={() => toggle(l.id)} className={cn('w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer transition-colors', on ? 'bg-purple-50 dark:bg-purple-950/40' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800')}>
                      <span className={cn('w-5 h-5 rounded-md border flex items-center justify-center shrink-0', on ? 'bg-purple-600 border-purple-600' : 'border-zinc-300 dark:border-zinc-600')}>{on && <Check className="w-3.5 h-3.5 text-white" />}</span>
                      <span className="flex-1 min-w-0 text-sm font-semibold text-zinc-800 dark:text-zinc-100 truncate">{l.name}</span>
                      <span className="text-[length:calc(11px*var(--fs,1))] text-zinc-400">{l.items.length}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNew()} placeholder={store.lists.length ? '새 재생목록 이름' : '나중에 볼 영상'} className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none focus:ring-2 focus:ring-purple-500" />
                <button type="button" onClick={addNew} className="shrink-0 px-3 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> 새로 만들기</button>
              </div>

              <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
                <input type="checkbox" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (e.target.checked) setRememberYt(false); }} className="accent-purple-600" />
                다음부터 묻지 않고 마지막에 고른 목록에 바로 저장
              </label>

              {!ytFirst && <>              {ytLab && <div className={ytFirst ? 'mt-4 pb-3 border-b border-zinc-100 dark:border-zinc-800' : 'mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800'}>
                {ytOn && item.kind !== 'short' ? (
                  yt.state === 'list' ? (
                    <div>
                      <p className="mb-1.5 text-[length:calc(11px*var(--fs,1))] font-bold text-zinc-500 flex items-center gap-1"><YoutubeLogo className="w-3.5 h-3.5 text-red-600" /> 내 유튜브 재생목록</p>
                      <div className="max-h-44 overflow-y-auto -mx-1 px-1 space-y-1">
                        {(yt.lists || []).map((p) => {
                          const on = (yt.sel || []).includes(p.id);
                          return (
                            <button key={p.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggleYt(p)} className={cn('w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left cursor-pointer', on ? 'bg-red-50 dark:bg-red-950/30' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800')}>
                              <span className={cn('w-5 h-5 rounded-md border flex items-center justify-center shrink-0', on ? 'bg-red-600 border-red-600' : 'border-zinc-300 dark:border-zinc-600')}>{on && <Check className="w-3.5 h-3.5 text-white" />}</span>
                              <span className="flex-1 min-w-0 text-sm font-semibold truncate">{p.title}</span>
                              <span className="text-[length:calc(11px*var(--fs,1))] text-zinc-400">{p.count}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <input value={ytNew} onChange={(e) => setYtNew(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newYt()} placeholder="새 유튜브 재생목록 (비공개)" className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700" />
                        <button type="button" onClick={newYt} disabled={yt.making} className="shrink-0 px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"><Plus className="w-3.5 h-3.5" /> {yt.making ? '만드는 중' : '만들기'}</button>
                      </div>
                      {yt.error && <p className="mt-1.5 text-[length:calc(11px*var(--fs,1))] text-red-600">{yt.error}</p>}
                      {/* 사이트 재생목록과 같은 방식: 체크하고 담으면, 다음부터 저장 버튼만 눌러도 마지막에 고른 유튜브 재생목록에 바로 */}
                      <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
                        <input type="checkbox" checked={rememberYt} onChange={(e) => { setRememberYt(e.target.checked); if (e.target.checked) setRemember(false); }} className="accent-red-600" />
                        다음부터 묻지 않고 마지막에 고른 유튜브 재생목록에 바로 저장
                      </label>
                    </div>
                  ) : (
                    <button type="button" onClick={openYoutube} disabled={yt.state === 'loading'} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-left cursor-pointer">
                      <YoutubeLogo className="w-5 h-5 text-red-600 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-zinc-800 dark:text-zinc-100">{yt.state === 'loading' ? '유튜브 재생목록 불러오는 중…' : '내 유튜브 재생목록에 저장'}</span>
                        <span className={cn('block text-[length:calc(11px*var(--fs,1))]', yt.state === 'error' ? 'text-red-600' : 'text-zinc-500')}>{yt.state === 'error' ? yt.error : '구글 계정으로 로그인하면 바로 담아요'}</span>
                      </span>
                    </button>
                  )
                ) : (
                  <a href={ytUrl} target="_blank" rel="noreferrer" onClick={() => close()} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors">
                    <YoutubeLogo className="w-5 h-5 text-red-600 shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-zinc-800 dark:text-zinc-100">유튜브에서 저장</span>
                      <span className="block text-[length:calc(11px*var(--fs,1))] text-zinc-500">유튜브가 열리면 '저장'을 눌러 주세요</span>
                    </span>
                  </a>
                )}
              </div>}

</>}

              <button type="button" onClick={() => close(true)} className="mt-3 w-full h-11 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-sm font-bold cursor-pointer">{(yt.sel || []).length ? `완료 · 유튜브 ${(yt.sel || []).length}곳에 저장` : '완료'}</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
            className="fixed left-1/2 -translate-x-1/2 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[390] w-max max-w-[min(94vw,520px)] flex items-center gap-3 pl-4 pr-2 py-2 rounded-2xl bg-zinc-900/95 text-white text-sm shadow-xl"
          >
            <ListPlus className="w-4 h-4 text-purple-300 shrink-0" />
            <span className="font-semibold break-keep">{toast.text}</span>
            {toast.item && <button type="button" onClick={() => { const it = toast.item; setToast(null); setItem(it); setRemember(false); setRememberId(getMyPlaylists().defaultListId); }} className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg bg-white/15 text-xs font-bold cursor-pointer">바꾸기</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
}
