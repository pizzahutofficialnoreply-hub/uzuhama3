/**
 * 유튜브 댓글 (베타): 영상 아래에서 올라오는 댓글 창
 *  - 인기순 / 최신순 · 20개씩, 끝까지 내리면 더 불러옴 · '답글 N개'를 누르면 그때 답글을 불러옴
 *  - 댓글 속 시간(12:34)을 누르면 위 영상이 그 시간으로 (onSeek 이 있을 때)
 *  - 서버(api/videos/meta?comments)가 유튜브에서 받아 30분 캐시 · DB 는 안 씀 · 공개 댓글 원문 그대로
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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

/** 본문: 시간(1:23·12:34·1:02:03)은 누르면 그 시간으로 */
function Body({ text, onSeek }: { text: string; onSeek?: (t: number) => void }) {
  const parts = text.split(/(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/g);
  return (
    <p className="font-pro mt-0.5 text-[length:calc(13.5px*var(--fs,1))] leading-[1.55] text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap [overflow-wrap:anywhere]">
      {parts.map((p, i) => {
        if (i % 2 === 1 && onSeek) {
          const sec = p.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
          return <button key={i} type="button" onClick={() => onSeek(sec)} className="font-pro text-blue-500 dark:text-blue-400 cursor-pointer">{p}</button>;
        }
        return p;
      })}
    </p>
  );
}

const LINE = 'border-zinc-300 dark:border-zinc-700';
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
          <p className="flex-1 min-w-0 text-[length:calc(12px*var(--fs,1))] leading-[1.6] text-zinc-500 dark:text-zinc-400 truncate">{c.author} · {ago(c.at)}{c.edited ? '(수정됨)' : ''}</p>
          <a href={ytLink(vid, c.id)} target="_blank" rel="noopener noreferrer" aria-label="YouTube에서 이 댓글 보기" className="-mt-1 -mr-1 p-1 text-zinc-500 dark:text-zinc-400"><MoreHorizontal className="w-4 h-4" /></a>
        </div>
        <Body text={c.text} onSeek={onSeek} />
        <div className="mt-1.5 flex items-center text-[length:calc(12px*var(--fs,1))] text-zinc-600 dark:text-zinc-300">
          <span className="inline-flex items-center gap-1.5"><ThumbsUp className="w-4 h-4" />{c.likes > 0 ? num(c.likes) : ''}</span>
        </div>
      </div>
    </div>
  );
}

/** 위 댓글(head) 아래로 가지(nodes)를 그림: 사진에서 내려오는 줄 + 가지마다 둥글게 꺾인 줄. 줄은 마지막 가지에서 끝남 */
function Tree({ head, stem, top, pad, nodes }: { head: ReactNode; stem: number; top: number; pad: number; nodes: { key: string; el: ReactNode }[] }) {
  if (!nodes.length) return <>{head}</>;
  const x = stem - pad;
  return (
    <div>
      <div className="relative">
        <span className={`absolute border-l-2 ${LINE}`} style={{ left: stem, top, bottom: -12 }} aria-hidden />
        {head}
      </div>
      <div className="pt-3 space-y-4" style={{ paddingLeft: pad }}>
        {nodes.map((n, i) => (
          <div key={n.key} className="relative">
            <span className={`absolute -top-4 h-[28px] border-l-2 border-b-2 rounded-bl-[14px] ${LINE}`} style={{ left: x, width: -x - 5 }} aria-hidden />
            {i < nodes.length - 1 && <span className={`absolute top-0 -bottom-4 border-l-2 ${LINE}`} style={{ left: x }} aria-hidden />}
            {n.el}
          </div>
        ))}
      </div>
    </div>
  );
}

type N = C & { kids?: N[] };
const handle = (s: string) => s.trim().replace(/^@+/, '').toLowerCase();
/** 답글 정리: 오래된 순 · '@누구'로 시작하는 답글은 그 사람 답글 밑으로 (한 단계까지, 원댓 작성자를 부른 건 그대로) */
export function nestReplies(parentAuthor: string, list: C[]): N[] {
  const sorted = [...list].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  const roots: N[] = [];
  const home = new Map<string, N>(); // 답글 단 사람 → 그 사람이 들어가 있는 1단 답글
  const top = handle(parentAuthor);
  for (const r of sorted) {
    const n: N = { ...r };
    const m = r.text.match(/^\s*@+([^\s@]+)/);
    const h = m ? m[1].toLowerCase() : '';
    const to = h && h !== top ? home.get(h) : undefined;
    if (to) { (to.kids ||= []).push(n); if (!home.has(handle(r.author))) home.set(handle(r.author), to); }
    else { roots.push(n); home.set(handle(r.author), n); }
  }
  return roots;
}

/** 원댓 + 답글 */
function Thread({ c, vid, onSeek }: { c: C & { first?: C | null }; vid: string; onSeek?: (t: number) => void }) {
  const [more, setMore] = useState<C[] | null>(null);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const load2 = async (page = '') => {
    setBusy(true);
    try {
      const p = await load(`replies=${encodeURIComponent(c.id)}${page ? `&page=${page}` : ''}`);
      setMore((x) => [...(x || []), ...p.items]); setNext(p.next);
    } finally { setBusy(false); }
  };
  const count = c.replyCount || 0;
  // 보이는 답글: 펼치기 전엔 첫 답글 하나 · 펼치면 전부
  const raw: C[] = more && open ? more : c.first ? [c.first] : [];
  const left = count - raw.length;
  const tail = (more && open) ? (next ? 'more' : 'hide') : left > 0 ? 'more' : more ? 'hide' : null;
  const tree = nestReplies(c.author, raw);
  const btn = 'inline-flex items-center gap-1 text-[length:calc(13.5px*var(--fs,1))] font-bold text-zinc-900 dark:text-white cursor-pointer';
  const nodes = tree.map((r) => ({
    key: r.id,
    el: <Tree head={<Row c={r} vid={vid} small onSeek={onSeek} />} stem={11} top={28} pad={36}
      nodes={(r.kids || []).map((k) => ({ key: k.id, el: <Row c={k} vid={vid} small onSeek={onSeek} /> }))} />,
  }));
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

export function CommentsSheet({ videoId, open, onClose, onSeek, zIndex = 420 }: { videoId: string; open: boolean; onClose: () => void; onSeek?: (t: number) => void; zIndex?: number }) {
  useBackToClose(open, onClose);
  const [order, setOrder] = useState<'relevance' | 'time'>('relevance');
  const [items, setItems] = useState<C[]>([]);
  const [next, setNext] = useState('');
  const [total, setTotal] = useState<number | undefined>();
  const [state, setState] = useState<'idle' | 'loading' | 'ok' | 'disabled' | 'error'>('idle');
  const scroller = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const fetchPage = useCallback(async (page: string, ord: string, reset: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (reset) setState('loading');
    try {
      const p = await load(`comments=${videoId}&order=${ord}${page ? `&page=${page}` : ''}`);
      if (p.disabled) { setState('disabled'); return; }
      if (p.error && !p.items.length) { setState('error'); return; }
      setItems((x) => (reset ? p.items : [...x, ...p.items]));
      setNext(p.next);
      if (p.total != null) setTotal(p.total);
      setState('ok');
    } catch { setState('error'); } finally { busy.current = false; }
  }, [videoId]);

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

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="cm" className="font-pro fixed inset-x-0 bottom-0 flex flex-col bg-white dark:bg-[#0f0f0f] rounded-t-[24px] shadow-[0_-8px_30px_rgba(0,0,0,0.25)]"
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
            {items.map((c) => <Thread key={c.id} c={c} vid={videoId} onSeek={onSeek} />)}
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
