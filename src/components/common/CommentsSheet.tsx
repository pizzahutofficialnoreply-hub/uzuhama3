/**
 * 유튜브 댓글 (베타): 영상 아래에서 올라오는 댓글 창
 *  - 인기순 / 최신순 · 20개씩, 끝까지 내리면 더 불러옴 · '답글 N개'를 누르면 그때 답글을 불러옴
 *  - 댓글 속 시간(12:34)을 누르면 위 영상이 그 시간으로 (onSeek 이 있을 때)
 *  - 서버(api/videos/meta?comments)가 유튜브에서 받아 30분 캐시 · DB 는 안 씀 · 공개 댓글 원문 그대로
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, ThumbsUp, ChevronDown, ChevronUp, Loader2, MessageSquare, MoreHorizontal } from 'lucide-react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { isBetaSite } from '../../utils/channel';

const API_BASE = (import.meta.env.VITE_VERCEL_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname.endsWith('vercel.app') ? '' : 'https://uzuhama.vercel.app')
).replace(/\/+$/, '');

/** 댓글 기능을 보여 줄지 (지금은 베타에서만) */
export const commentsEnabled = () => isBetaSite();

type C = { id: string; author: string; avatar: string; channel: string; text: string; likes: number; at: string; edited?: boolean; replyCount?: number; first?: C | null };
type Page = { items: C[]; next: string; total?: number; disabled?: boolean; error?: string };

const cache = new Map<string, Page>();
async function load(q: string): Promise<Page> {
  const hit = cache.get(q);
  if (hit) return hit;
  const r = await fetch(`${API_BASE}/api/videos/meta?${q}`);
  const j = await r.json().catch(() => ({ items: [], error: 'bad' }));
  const p: Page = { items: j.items || [], next: j.next || '', total: j.total, disabled: j.disabled, error: j.error };
  if (!p.error) cache.set(q, p);
  return p;
}

const ago = (iso: string) => {
  const t = Date.parse(iso);
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return '방금 전';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400 / 7)}주 전`;
  if (s < 86400 * 365) return `${Math.floor(s / 86400 / 30)}개월 전`;
  return `${Math.floor(s / 86400 / 365)}년 전`;
};
const num = (n: number) => (n >= 10000 ? `${Math.round(n / 1000) / 10}만` : n >= 1000 ? `${Math.round(n / 100) / 10}천` : String(n));

/** 본문: 시간(1:23·12:34·1:02:03)은 누르면 그 시간으로 · 앞의 @멘션은 파랗게 · 길면 몇 줄만 보이고 '자세히 보기' */
const INVIS = '[\\s\\u200b-\\u200d\\u2060\\ufeff]';
function Body({ text, at: atIn, onSeek }: { text: string; at?: string; onSeek?: (t: number) => void }) {
  const lead = text.match(new RegExp(`^${INVIS}*`))?.[0] || '';
  const body = text.slice(lead.length);
  let at = '';
  if (atIn && body.toLowerCase().startsWith(atIn.toLowerCase())) at = body.slice(0, atIn.length);
  else { const m = body.match(/^@+[^\s@\u200b]+/); if (m && !atIn) at = m[0]; }
  const rest = body.slice(at.length);
  const parts = rest.split(/(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/g);
  const [exp, setExp] = useState(false);
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const measure = useCallback(() => {
    const el = ref.current;
    if (el && !exp) setOver(el.scrollHeight > el.clientHeight + 1);
  }, [exp]);
  useLayoutEffect(() => {
    measure();
    try { void (document as any).fonts?.ready?.then(measure); } catch { /* */ }
  }, [measure, text]);
  return (
    <>
      <p ref={ref} className={`font-pro mt-0.5 text-[length:calc(12.5px*var(--fs,1))] leading-[1.5] text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap [overflow-wrap:anywhere] ${exp ? '' : 'line-clamp-4'}`}>
        {at && <span className="text-blue-500 dark:text-blue-400">{at}</span>}
        {parts.map((p, i) => {
          if (i % 2 === 1 && onSeek) {
            const sec = p.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
            return <button key={i} type="button" onClick={() => onSeek(sec)} className="font-pro text-blue-500 dark:text-blue-400 cursor-pointer">{p}</button>;
          }
          return p;
        })}
      </p>
      {(over || exp) && (
        <button type="button" onClick={() => setExp((v) => !v)} className="mt-0.5 text-[length:calc(11.5px*var(--fs,1))] font-bold text-zinc-500 dark:text-zinc-400 cursor-pointer">{exp ? '간단히 보기' : '자세히 보기'}</button>
      )}
    </>
  );
}

const ytLink = (vid: string, cid: string) => `https://www.youtube.com/watch?v=${vid}&lc=${encodeURIComponent(cid)}`;

/** 댓글 한 줄: 이름·시간 → 본문 → 👍 수, 오른쪽 ⋯(유튜브에서 보기) */
function Row({ c, vid, small, onSeek }: { c: C; vid: string; small?: boolean; onSeek?: (t: number) => void }) {
  return (
    <div className="flex gap-3">
      <a href={c.channel || undefined} target="_blank" rel="noopener noreferrer" className="shrink-0 relative z-[1]">
        {c.avatar ? <img src={c.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" className={`${small ? 'w-6 h-6' : 'w-9 h-9'} rounded-full bg-zinc-200 dark:bg-zinc-800`} />
          : <span className={`block rounded-full bg-zinc-300 dark:bg-zinc-700 ${small ? 'w-6 h-6' : 'w-9 h-9'}`} />}
      </a>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="flex-1 min-w-0 text-[length:calc(11px*var(--fs,1))] leading-[1.6] text-zinc-500 dark:text-zinc-400 truncate">{c.author} · {ago(c.at)}{c.edited ? '(수정됨)' : ''}</p>
          <a href={ytLink(vid, c.id)} target="_blank" rel="noopener noreferrer" aria-label="YouTube에서 이 댓글 보기" className="-mt-1 -mr-1 p-1 text-zinc-500 dark:text-zinc-400"><MoreHorizontal className="w-4 h-4" /></a>
        </div>
        <Body text={c.text} at={(c as { at_?: string }).at_} onSeek={onSeek} />
        <div className="mt-1.5 flex items-center text-[length:calc(11px*var(--fs,1))] text-zinc-600 dark:text-zinc-300">
          <span className="inline-flex items-center gap-1.5"><ThumbsUp className="w-[15px] h-[15px]" />{c.likes > 0 ? num(c.likes) : ''}</span>
        </div>
      </div>
    </div>
  );
}

/** 위 댓글(head) 아래로 가지(nodes)를 그림: 사진에서 내려오는 줄 + 가지마다 둥글게 꺾인 줄. 줄은 마지막 가지에서 끝남 */
function Tree({ head, stem, top, pad, nodes }: { head: ReactNode; stem: number; top: number; pad: number; nodes: { key: string; el: ReactNode }[] }) {
  if (!nodes.length) return <>{head}</>;
  const x = stem - pad;
  const w = -x - 3; // 꺾인 줄이 아래 사진 바로 앞까지
  const r = Math.min(w, 20);
  const line = { borderColor: 'var(--cm-line)', borderLeftWidth: 1.5 } as const;
  return (
    <div>
      <div className="relative">
        {/* 위 줄은 첫 가지의 곧은 부분까지만 (곡선 옆으로 삐져나오지 않게) */}
        <span className="absolute" style={{ ...line, left: stem, top, bottom: -(24 - r) }} aria-hidden />
        {head}
      </div>
      <div className="pt-3 space-y-4" style={{ paddingLeft: pad }}>
        {nodes.map((n, i) => (
          <div key={n.key} className="relative">
            {/* 유튜브처럼 가는 줄이 부드럽게 휘어 들어감 */}
            <span className="absolute" style={{ ...line, borderBottomWidth: 1.5, left: x, top: -16, height: 28, width: w, borderBottomLeftRadius: r }} aria-hidden />
            {i < nodes.length - 1 && <span className="absolute" style={{ ...line, left: x, top: -16, bottom: -(28 - r) }} aria-hidden />}
            {n.el}
          </div>
        ))}
      </div>
    </div>
  );
}

type N = C & { kids?: N[]; up?: N; depth: number; at_?: string };
const handle = (s: string) => s.trim().replace(/^@+/, '').toLowerCase();
const MENTION = new RegExp(`^${INVIS}*(@+)([^\\s@\\u200b]+)`);
const MAX_DEPTH = 3; // 답글 → 재답글 → 재재답글까지 가지로
/**
 * 답글 정리
 *  - '@누구'로 시작하는 답글(멘션)은 그 사람이 단 가장 최근 답글 밑으로 (세 단계까지, 더 깊으면 같은 단계에 나란히)
 *    · '@이름정확히는'처럼 이름 뒤에 글자가 붙어 있어도 이름 부분만 알아봄
 *  - 1단 답글 순서: 미리 보인 답글(pin)이 있는 묶음이 맨 위 → 인기순(좋아요 많은 순) 또는 최신순, 안쪽 답글은 오래된 순
 */
export function nestReplies(_parentAuthor: string, list: C[], order: 'relevance' | 'time' = 'relevance', pin = ''): N[] {
  const byTime = [...list].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  const roots: N[] = [];
  const last = new Map<string, N>(); // 사람 → 그 사람이 단 가장 최근 답글
  for (const r of byTime) {
    const m = r.text.match(MENTION);
    let to: N | undefined; let at = '';
    if (m) {
      const tok = m[2].toLowerCase();
      let best = '';
      for (const k of last.keys()) {
        if (!tok.startsWith(k) || k.length <= best.length) continue;
        const nx = tok[k.length];
        if (nx === undefined || (k.length >= 2 && !/[a-z0-9._-]/.test(nx))) best = k; // 이름이 더 길게 이어지는 다른 사람이면 제외
      }
      if (best) { to = last.get(best); at = m[1] + m[2].slice(0, best.length); }
    }
    let n: N;
    if (to) {
      const parent = to.depth < MAX_DEPTH ? to : to.up!;
      n = { ...r, depth: parent.depth + 1, up: parent, at_: at };
      (parent.kids ||= []).push(n);
    } else {
      n = { ...r, depth: 1 };
      roots.push(n);
    }
    last.set(handle(r.author), n);
  }
  const t = (x: C) => Date.parse(x.at) || 0;
  const has = (n: N): boolean => n.id === pin || (n.kids || []).some(has);
  roots.sort((a, b) => (pin ? Number(has(b)) - Number(has(a)) : 0)
    || (order === 'time' ? t(b) - t(a) : (b.likes - a.likes) || (t(a) - t(b))));
  return roots;
}

/** 원댓 + 답글 */
function Thread({ c, vid, order, onSeek }: { c: C & { first?: C | null }; vid: string; order: 'relevance' | 'time'; onSeek?: (t: number) => void }) {
  const [more, setMore] = useState<C[] | null>(null);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const load2 = async (page = '') => {
    setBusy(true);
    try {
      const p = await load(`replies=${encodeURIComponent(c.id)}${page ? `&page=${encodeURIComponent(page)}` : ''}`);
      setMore((x) => [...(x || []), ...p.items]); setNext(p.next);
    } finally { setBusy(false); }
  };
  const count = c.replyCount || 0;
  // 보이는 답글: 펼치기 전엔 미리보기 답글 하나(답글이 하나뿐이면 미리보기 없이 '답글 1개') · 펼치면 전부(미리보기 답글이 맨 위)
  const pin = count > 1 && c.first ? c.first : null;
  const all: C[] = more ? (pin ? [pin, ...more.filter((x) => x.id !== pin.id)] : more) : [];
  const raw: C[] = more && open ? all : pin ? [pin] : [];
  const left = Math.max(0, count - raw.length);
  const tail = (more && open) ? (next ? 'more' : 'hide') : left > 0 ? 'more' : more ? 'hide' : null;
  const tree = nestReplies(c.author, raw, order, pin?.id);
  const btn = 'w-full py-0.5 flex items-center gap-1 text-left text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-900 dark:text-white cursor-pointer';
  const branch = (r: N): { key: string; el: ReactNode } => ({
    key: r.id,
    el: <Tree head={<Row c={r} vid={vid} small onSeek={onSeek} />} stem={11} top={28} pad={36} nodes={(r.kids || []).map(branch)} />,
  });
  const nodes = tree.map(branch);
  if (tail) nodes.push({
    key: '_tail',
    el: tail === 'more' ? (
      <button type="button" onClick={() => { if (more && open) void load2(next); else if (more) setOpen(true); else void load2(); }} className={btn}>
        {more && open ? '답글 더보기' : `답글 ${left}개`} <ChevronDown className="w-4 h-4" /> {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      </button>
    ) : (
      <button type="button" onClick={() => setOpen(false)} className={btn}>답글 숨기기 <ChevronUp className="w-4 h-4" /></button>
    ),
  });
  return <Tree head={<Row c={c} vid={vid} onSeek={onSeek} />} stem={17} top={40} pad={48} nodes={nodes} />;
}

export function CommentsSheet({ videoId, open, onClose, onSeek, zIndex = 420, focusId = '' }: { videoId: string; open: boolean; onClose: () => void; onSeek?: (t: number) => void; zIndex?: number; /** 미리보기에서 누른 댓글: 맨 위로 올려 보여줌 */ focusId?: string }) {
  useBackToClose(open, onClose);
  const [order, setOrder] = useState<'relevance' | 'time'>('relevance');
  useEffect(() => { if (open && focusId) setOrder('relevance'); }, [open, focusId]);
  const [items, setItems] = useState<C[]>([]);
  const [next, setNext] = useState('');
  const [total, setTotal] = useState<number | undefined>();
  const [state, setState] = useState<'idle' | 'loading' | 'ok' | 'disabled' | 'error'>('idle');
  const scroller = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const gen = useRef(0); // 정렬을 바꾸면 이전 요청 결과는 버림
  const fetchPage = useCallback(async (page: string, ord: string, reset: boolean) => {
    if (reset) gen.current += 1;
    else if (busy.current) return;
    const my = gen.current;
    busy.current = true;
    if (reset) setState('loading');
    try {
      const p = await load(`comments=${videoId}&order=${ord}${page ? `&page=${encodeURIComponent(page)}` : ''}`);
      if (my !== gen.current) return;
      if (p.disabled) { setState('disabled'); return; }
      if (p.error && !p.items.length) { if (reset) setState('error'); else setNext(''); return; }
      // 인기순: 받은 묶음(100개)을 좋아요 많은 순으로 — 내려도 계속 인기순으로 이어짐
      let got = ord === 'relevance' ? [...p.items].sort((a, b) => b.likes - a.likes) : p.items;
      if (reset && focusId && ord === 'relevance') { const f = got.find((c) => c.id === focusId); if (f) got = [f, ...got.filter((c) => c !== f)]; }
      setItems((x) => (reset ? got : [...x, ...got.filter((c) => !x.some((y) => y.id === c.id))]));
      setNext(p.next);
      if (p.total != null) setTotal(p.total);
      setState('ok');
    } catch { if (my === gen.current && reset) setState('error'); } finally { if (my === gen.current) busy.current = false; }
  }, [videoId, focusId]);

  useEffect(() => {
    if (!open) return;
    setItems([]); setNext('');
    scroller.current?.scrollTo({ top: 0 });
    void fetchPage('', order, true);
  }, [open, order, videoId, fetchPage]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el || !next || busy.current) return;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) void fetchPage(next, order, false);
  };
  // 불러온 뒤에도 이미 바닥 근처면 바로 다음 쪽
  useEffect(() => { if (state === 'ok') onScroll(); }, [items, next, state]); // eslint-disable-line react-hooks/exhaustive-deps

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="cm" className="font-pro fixed inset-x-0 bottom-0 flex flex-col bg-white dark:bg-[#0f0f0f] [--cm-line:#d4d4d8] dark:[--cm-line:#3f3f46] rounded-t-[24px] shadow-[0_-8px_30px_rgba(0,0,0,0.25)]"
          style={{ zIndex, height: '62dvh', paddingBottom: 'env(safe-area-inset-bottom)' }}
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 32, stiffness: 320 }}
          drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }} onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onClose(); }}
          onTouchStart={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
          data-no-swipe role="dialog" aria-label="댓글">
          <div className="pt-2.5 pb-1 flex justify-center"><span className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" /></div>
          <div className="px-4 flex items-center gap-2">
            <h2 className="text-lg font-black text-zinc-900 dark:text-white">댓글</h2>
            {total != null && <span className="text-sm text-zinc-500 tabular-nums">{total.toLocaleString()}</span>}
            <button type="button" onClick={onClose} aria-label="닫기" className="ml-auto p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"><X className="w-5 h-5 text-zinc-700 dark:text-zinc-200" /></button>
          </div>
          <div className="px-4 pt-2 pb-2.5 flex gap-2 border-b border-zinc-100 dark:border-zinc-800">
            {([['relevance', '인기순'], ['time', '최신순']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setOrder(k)} aria-pressed={order === k}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-bold cursor-pointer ${order === k ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200'}`}>{l}</button>
            ))}
          </div>
          <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-6" onPointerDownCapture={(e) => e.stopPropagation()}>
            {state === 'loading' && <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-zinc-400" /></div>}
            {state === 'disabled' && <p className="py-10 text-center text-sm text-zinc-500">이 영상은 댓글을 막아 두었어요.</p>}
            {state === 'error' && <p className="py-10 text-center text-sm text-zinc-500">댓글을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>}
            {state === 'ok' && !items.length && <p className="py-10 text-center text-sm text-zinc-500">아직 댓글이 없어요.</p>}
            {items.map((c) => (c.id === focusId
              ? <motion.div key={c.id} initial={{ backgroundColor: 'rgba(96,165,250,0.22)' }} animate={{ backgroundColor: 'rgba(96,165,250,0)' }} transition={{ duration: 2.2 }} className="-mx-2 px-2 py-2 rounded-2xl"><Thread c={c} vid={videoId} order={order} onSeek={onSeek} /></motion.div>
              : <Thread key={c.id} c={c} vid={videoId} order={order} onSeek={onSeek} />))}
            {next && state === 'ok' && <div className="py-3 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-zinc-300" /></div>}
            <p className="pt-2 pb-4 text-center text-[11px] text-zinc-400">YouTube 댓글 · ⋯ 을 누르면 YouTube에서 답글·좋아요</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** 댓글 열기 버튼 (카드·쇼츠에서) */
export function CommentsButton({ onClick, className = '', label = '댓글' }: { onClick: () => void; className?: string; label?: string }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-1.5 cursor-pointer ${className}`}>
      <MessageSquare className="w-4 h-4" /> {label}
    </button>
  );
}


/**
 * 카드의 댓글 칸 (유튜브 접힌 댓글처럼): 인기 댓글을 몇 초마다 한 개씩 바꿔 보여 줌 · 누르면 댓글 창이 열리며 그 댓글이 맨 위로
 *  - 댓글 창이 처음 받는 인기순 첫 묶음을 같이 써서 따로 더 받지 않음
 */
export function CommentsPreview({ videoId, onOpen, className = '' }: { videoId: string; onOpen: (focusId: string) => void; className?: string }) {
  const [list, setList] = useState<C[] | null>(null);
  const [total, setTotal] = useState<number | undefined>();
  const [i, setI] = useState(0);
  const [off, setOff] = useState(false);
  useEffect(() => {
    let alive = true;
    setList(null); setI(0); setOff(false);
    load(`comments=${videoId}&order=relevance`).then((p) => {
      if (!alive) return;
      if (p.disabled) { setOff(true); return; }
      const top = [...p.items].sort((a, b) => b.likes - a.likes).filter((c) => c.text.trim()).slice(0, 5);
      setList(top); setTotal(p.total);
      if (p.error && !top.length) setOff(true);
    }).catch(() => { if (alive) setOff(true); });
    return () => { alive = false; };
  }, [videoId]);
  const n = list?.length || 0;
  useEffect(() => {
    if (n < 2) return;
    const h = window.setInterval(() => setI((x) => (x + 1) % n), 4200);
    return () => window.clearInterval(h);
  }, [n]);
  if (off) return null;
  const c = list?.[i];
  return (
    <button type="button" onClick={() => onOpen(c?.id || '')} className={`w-full text-left rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 px-3.5 py-3 cursor-pointer active:opacity-80 ${className}`} aria-label="댓글 보기">
      <div className="flex items-center gap-2">
        <span className="text-[length:calc(13px*var(--fs,1))] font-bold text-zinc-900 dark:text-white">댓글</span>
        {total != null && <span className="text-[length:calc(12px*var(--fs,1))] text-zinc-500 tabular-nums">{total.toLocaleString()}</span>}
        {n > 1 && (
          <span className="ml-auto flex items-center gap-1" aria-hidden>
            {list!.map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all duration-300 ${k === i ? 'w-3.5 bg-zinc-700 dark:bg-zinc-200' : 'w-1.5 bg-zinc-300 dark:bg-zinc-600'}`} />)}
          </span>
        )}
      </div>
      <div className="mt-2 h-[2.6em] overflow-hidden relative">
        {!c ? (
          <p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-400">댓글 불러오는 중…</p>
        ) : (
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div key={c.id} className="flex items-start gap-2.5" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -16, opacity: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.9, 0.3, 1] }}>
              {c.avatar ? <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="w-6 h-6 rounded-full shrink-0 bg-zinc-200 dark:bg-zinc-700" /> : <span className="w-6 h-6 rounded-full shrink-0 bg-zinc-300 dark:bg-zinc-600" />}
              <p className="font-pro min-w-0 text-[length:calc(12.5px*var(--fs,1))] leading-[1.3] text-zinc-800 dark:text-zinc-100 line-clamp-2 break-words">{c.text.replace(/\s+/g, ' ').trim()}</p>
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </button>
  );
}
