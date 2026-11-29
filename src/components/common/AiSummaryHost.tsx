import { useSheetExtra } from '../../utils/sheetExtra';
import { cachedJson, putCached } from '../../utils/aiCache';
import { openAiCard } from './AiCardExpand';
import { Skeleton, TextSkeleton } from './Skeleton';
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../../lib/firebase';
import { isAdminUser, adminSessionValid } from '../../utils/adminAuth';
const AiSummaryEditor = lazy(() => import('./AiSummaryEditor'));
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { BookOpen, ChevronRight, Flag, Gamepad2, Loader2, Search, X, MessageCircle, ExternalLink } from 'lucide-react';
import { GameThumb } from './GameLinkCard';
import { matchGameItem, gameLinkLabel } from '../../utils/gameThumb';
import type { GameItem } from '../../types';
import { embedSrc, trackYoutubeFrame } from '../../utils/watchHistory';
import { aiSearch, fmtTime, type AiResult } from '../../utils/aiSearch';
import { useBackToClose } from '../../hooks/useBackToClose';
import { requestReport } from './ItemMenu';
import { politeKo as pk } from '../../utils/politeKo';
import { gameCategoryOf, storeGenres, mergeCategories } from '../../utils/gameCategory';

/**
 * ⋮ › AI 영상 요약: AI가 영상을 다 보고 정리한 내용
 *  - 맨 위: 전체 요약 → 이야기·사건별 흐름(구간) → 게임별 줄거리·결과·하이라이트
 *  - 장면 하나하나는 보여 주지 않음 (검색에는 쓰임)
 *  - 아직 보는 중이면 진행 상황만
 *  - 시간을 누르면 열린 플레이어에서 그 시간으로 바로 이동 (멈추거나 다시 불러오지 않음)
 *  - 게임·분위기·키워드를 누르면 검색 탭에서 그 말로 검색
 *  - 위 검색칸: 다른 영상 요약까지 자연어로 찾기 (예: 소녀가 실종되는 스토리 게임)
 */
export const AI_SUMMARY_EVENT = 'uzuhama-ai-summary';
export const GO_SEARCH_EVENT = 'uzuhama-go-search';
type Target = { id: string; title: string; kind?: string; t?: number };
/** 예전 'AI 영상 요약' 창 대신 카드 펼친 화면으로 (찾은 장면이 있으면 그 시간부터) */
export const openAiSummary = (t: Target) => openAiCard(t.id, t.title || '', null, undefined, typeof t.t === 'number' ? { start: t.t } : {});
export const goSearch = (q: string) => window.dispatchEvent(new CustomEvent(GO_SEARCH_EVENT, { detail: { q } }));

const API_BASE = (import.meta.env.VITE_VERCEL_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname.endsWith('vercel.app') ? '' : 'https://uzuhama.vercel.app')
).replace(/\/+$/, '');

const detailCache = new Map<string, Promise<any>>();
export function loadDetail(id: string, fresh = false) {
  if (fresh || !detailCache.has(id)) {
    // 다 끝난 요약은 기기에 저장해 두고 씀 (새로고침 전까지 서버를 다시 안 부름)
    const p = cachedJson(`ai_detail:${id}`, 7 * 86400000,
      () => fetch(`${API_BASE}/api/videos/search-index?ai=video&id=${encodeURIComponent(id)}`).then((r) => r.json()),
      (d: any) => Boolean(d?.found && !d.pending && !d.error));
    p.catch(() => detailCache.delete(id));
    detailCache.set(id, p);
  }
  return detailCache.get(id)!;
}
/**
 * AI가 보기 시작한 영상·요약이 끝난 영상 목록 — 기기에 저장해 두고 6시간에 한 번만 새로 받음
 * (서버·DB가 안 될 때도 저장해 둔 목록으로 정렬·표시가 그대로 되게. 새로 받다 실패하면 예전 목록 유지)
 */
const IDS_KEY = 'uzuhama_ai_ids_v1';
const IDS_TTL = 6 * 3600000;
let startedIds: Set<string> | null = null;
let startedAt = 0;
let startedP: Promise<Set<string>> | null = null;
/** 요약까지 다 끝난 영상 */
let doneIds: Set<string> = new Set();
try {
  const c = JSON.parse(localStorage.getItem(IDS_KEY) || 'null');
  if (Array.isArray(c?.ids)) { startedIds = new Set(c.ids); doneIds = new Set(Array.isArray(c.done) ? c.done : []); startedAt = Number(c.at || 0); }
} catch { /* */ }
const doneSubs = new Set<() => void>();
export const isAiDone = (id?: string | null) => Boolean(id && doneIds.has(id));
if (typeof window !== 'undefined') window.addEventListener('uzuhama-data-refresh', () => { startedAt = 0; void aiStartedIds(); });
export function useAiDone(id: string | undefined, enabled: boolean): boolean {
  const v = React.useSyncExternalStore((f) => { doneSubs.add(f); return () => { doneSubs.delete(f); }; }, () => isAiDone(id), () => false);
  React.useEffect(() => { if (enabled) void aiStartedIds(); }, [enabled]);
  return enabled && v;
}
export function aiStartedIds(): Promise<Set<string>> {
  if (startedIds && Date.now() - startedAt < IDS_TTL) return Promise.resolve(startedIds);
  if (!startedP) {
    startedP = fetch(`${API_BASE}/api/videos/search-index?ai=ids`).then((r) => r.json()).then((j) => {
      // 오류·빈 응답이면 저장해 둔 목록을 그대로 씀 (DB 한도 초과 때 목록이 비어 정렬이 흐트러지지 않게)
      if (!Array.isArray(j?.ids) || (!j.ids.length && startedIds?.size)) return startedIds || new Set<string>();
      startedIds = new Set<string>(j.ids);
      if (Array.isArray(j?.done)) { doneIds = new Set<string>(j.done); doneSubs.forEach((f) => f()); }
      startedAt = Date.now();
      try { localStorage.setItem(IDS_KEY, JSON.stringify({ ids: j.ids, done: [...doneIds], at: startedAt })); } catch { /* */ }
      return startedIds;
    }).catch(() => startedIds || new Set<string>()).finally(() => { startedP = null; });
  }
  return startedP;
}
export function useAiStarted(id: string, enabled: boolean) {
  const [on, setOn] = React.useState(() => Boolean(startedIds?.has(id)));
  React.useEffect(() => {
    if (!enabled || !/^[\w-]{11}$/.test(id)) return;
    let alive = true;
    aiStartedIds().then((s) => { if (alive) setOn(s.has(id)); });
    return () => { alive = false; };
  }, [id, enabled]);
  return on;
}

/** 다 끝난 AI 요약이 있는 영상인지 (신고 이유에 'AI 요약이 틀려요'를 넣을지) */
export async function hasAiSummary(id: string): Promise<boolean> {
  try { const d = await loadDetail(id); return Boolean(d?.found && !d.pending); } catch { return false; }
}

function GameCats({ name, link, onSearch }: { name: string; link: string; onSearch: (s: string) => void }) {
  const [store, setStore] = useState<string[]>([]);
  useEffect(() => { let on = true; storeGenres(link).then((g) => { if (on) setStore(g); }); return () => { on = false; }; }, [link]);
  const cats = mergeCategories(gameCategoryOf(name), store);
  if (!cats.length) return null;
  return <div className="flex flex-wrap gap-1">{cats.map((t) => <Chip key={t} label={t} tone={/공포|호러|horror/i.test(t) ? 'purple' : 'zinc'} onClick={() => onSearch(t)} />)}</div>;
}

function Chip({ label, onClick, tone = 'purple' }: { label: string; onClick: () => void; tone?: 'purple' | 'zinc' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={tone === 'purple'
        ? 'px-2.5 py-1 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-[length:calc(11.5px*var(--fs,1))] font-bold cursor-pointer active:scale-95 hover:bg-purple-100 dark:hover:bg-purple-900/50'
        : 'px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[length:calc(11.5px*var(--fs,1))] font-bold cursor-pointer active:scale-95 hover:bg-zinc-200 dark:hover:bg-zinc-700'}
      title={`'${label}' 검색`}
    >
      {label}
    </button>
  );
}

function TimeBtn({ t, onClick, to }: { t: number; to?: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 px-1.5 py-0.5 rounded-md bg-purple-600/10 text-purple-700 dark:text-purple-300 text-[length:calc(11px*var(--fs,1))] font-black tabular-nums cursor-pointer active:scale-95">
      {fmtTime(t)}{to && to > t ? `~${fmtTime(to)}` : ''}
    </button>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[length:calc(12px*var(--fs,1))] font-black text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">{icon} {title}</h3>
      {children}
    </section>
  );
}


/** 몰아보기 요약: 오프닝·주제 + 원본 영상별 요약 (시간은 원본 영상 기준) */
export function CompilationSummary({ data, onSeek: seek, onSearch: search, spoil = false }: { data: any; onSeek: (t: number, id?: string) => void; onSearch: (q: string) => void; spoil?: boolean }) {
  return (
                <div className="space-y-4">
                  {data.overview && (data.overview.opening || data.overview.theme) && (
                    <div className="rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 p-3.5 space-y-2">
                      {data.overview.theme && <p className="text-[length:calc(13px*var(--fs,1))] font-bold text-zinc-900 dark:text-white break-keep">{pk(data.overview.theme)}</p>}
                      {data.overview.opening && <p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-700 dark:text-zinc-300 break-keep leading-relaxed"><b className="text-purple-600">오프닝</b> {pk(data.overview.opening)}</p>}
                      {(data.topics || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {(data.topics || []).map((t: any, i: number) => (
                            <button key={i} type="button" onClick={() => (t.t != null ? seek(t.t) : search(t.title))} className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-purple-200/70 dark:border-purple-900/60 text-[length:calc(11.5px*var(--fs,1))] font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer">
                              {t.t != null && <b className="text-purple-600 tabular-nums mr-1">{fmtTime(t.t)}</b>}{t.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 break-keep">몰아보기 영상이라 들어 있는 방송 {data.dates?.length || 0}개의 원본 영상 {data.sourceCount || 0}개 중 AI가 다 본 {data.sources?.length || 0}개를 모아 보여줘요. 시간은 원본 영상 기준이에요.</p>
                  {!(data.sources || []).length && <p className="text-xs font-bold text-amber-600">아직 원본 영상을 AI가 다 보지 않았어요.</p>}
                  {(data.sources || []).map((src: any) => (
                    <div key={src.id} className="rounded-2xl border border-zinc-100 dark:border-zinc-800 p-3.5 space-y-3">
                      <button type="button" onClick={() => seek(0, src.id)} className="text-left text-[length:calc(13px*var(--fs,1))] font-black text-zinc-900 dark:text-white line-clamp-2 cursor-pointer">{src.title}</button>
                      <SummaryBody d={src} spoil={spoil} onSeek={(t) => seek(t, src.id)} onSearch={search} />
                    </div>
                  ))}
                </div>
  );
}

/** 스포일러: 흐리게 가려 두고 누르면 보임 (가리기 꺼져 있으면 그냥 보임) */
function Spoiler({ on, children, inline }: { on?: boolean; children: React.ReactNode; inline?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { if (on) setShown(false); }, [on]);
  if (!on || shown) return <>{children}</>;
  const Tag: any = inline ? 'span' : 'div';
  return (
    <Tag role="button" tabIndex={0} aria-label="스포일러 보기" onClick={(e: any) => { e.stopPropagation(); setShown(true); }} onKeyDown={(e: any) => { if (e.key === 'Enter') setShown(true); }}
      className={`relative cursor-pointer select-none ${inline ? 'inline-block' : 'block'}`}>
      <span className="block blur-[6px] opacity-70 pointer-events-none" aria-hidden>{children}</span>
      <span className="absolute inset-0 flex items-center justify-center"><span className="px-2 py-0.5 rounded-full bg-zinc-900/80 text-white text-[length:calc(10.5px*var(--fs,1))] font-black">스포 · 눌러서 보기</span></span>
    </Tag>
  );
}

/** 흐름 한 줄: 시간은 대충(구간), 글을 누르면 그 사이 장면을 정확한 시간과 함께 펼침 */
function Flow({ from, to, shownTo, title, game, summary, scenes, spoil, dot, onSeek, onSearch }: { from: number; to: number; shownTo?: number; title?: string; game?: string; summary?: string; scenes: any[]; spoil?: boolean; dot?: boolean; onSeek: (t: number) => void; onSearch: (q: string) => void }) {
  const [open, setOpen] = useState(false);
  const inside = scenes.filter((x) => x.t >= from && x.t < Math.max(to, from + 1));
  return (
    <li className="relative">
      {dot && <span className="absolute -left-4 top-1.5 w-[11px] h-[11px] rounded-full border-2 border-purple-500 bg-white dark:bg-zinc-900" />}
      {/* 시간은 위에 한 줄로 (옆에 두면 글 칸이 너무 좁아짐) */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <TimeBtn t={from} to={shownTo} onClick={() => onSeek(from)} />
        {game && <button type="button" onClick={() => onSearch(game)} className="text-[length:calc(10.5px*var(--fs,1))] font-semibold text-zinc-400 hover:text-purple-600 cursor-pointer truncate max-w-[60%]">#{game}</button>}
      </div>
      <div className="mt-1">
        <div className="min-w-0">
          <Spoiler on={spoil}>
            <button type="button" disabled={!inside.length} onClick={() => setOpen((v) => !v)} aria-expanded={open}
              className="w-full text-left cursor-pointer disabled:cursor-default group">
              {title && <span className="text-[length:calc(13px*var(--fs,1))] font-bold text-zinc-900 dark:text-white break-keep">{pk(title)}</span>}
              {summary && <span className={`block ${title ? 'mt-0.5' : ''} text-[length:calc(12.5px*var(--fs,1))] text-zinc-600 dark:text-zinc-300 leading-relaxed break-keep`}>{pk(summary)}</span>}
              {inside.length > 0 && <span className="mt-0.5 inline-flex items-center gap-0.5 text-[length:calc(11px*var(--fs,1))] font-semibold text-zinc-400 group-hover:text-purple-600">{open ? '접기' : `자세히 ${inside.length}`}<ChevronRight className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`} /></span>}
            </button>
          </Spoiler>
          {open && (
            <ul className="mt-1.5 space-y-1 border-l border-zinc-200 dark:border-zinc-700 pl-2.5">
              {inside.map((x, j) => (
                <li key={j} className={`flex items-start gap-2 text-[length:calc(12px*var(--fs,1))] break-keep ${x.vague ? 'text-zinc-400' : 'text-zinc-600 dark:text-zinc-300'}`}>
                  <TimeBtn t={x.t} onClick={() => onSeek(Math.max(0, x.t - 3))} />
                  <span className="min-w-0">{pk(x.d)}{x.q && <span className="block text-zinc-500 dark:text-zinc-400">“{x.q}”</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </li>
  );
}

/** 한 영상의 요약 본문 (몰아보기 원본에도 같이 씀). spoil: 결말·결과·하이라이트·흐름 내용 가리기 */
/** 관리자가 요약을 고치면: 캐시를 바꾸고 열린 창들에 알림 */
export const AI_DETAIL_EVENT = 'uzuhama-ai-detail';
export function useDetailUpdates(id: string | undefined, set: (d: any) => void) {
  useEffect(() => {
    const on = (e: any) => { if (id && e.detail?.id === id) set(e.detail); };
    window.addEventListener(AI_DETAIL_EVENT, on);
    return () => window.removeEventListener(AI_DETAIL_EVENT, on);
  }, [id]);
}
const isAdminNow = () => { try { return isAdminUser(auth.currentUser) && adminSessionValid(); } catch { return false; } };

/** 게임 이름이 같은지 (괄호·부제·띄어쓰기 차이 무시) */
const gkey = (x: string) => String(x || '').toLowerCase().replace(/[^0-9a-z가-힣ぁ-ヿ一-鿿]/g, '');
const sameGame = (a: string, b: string) => { const x = gkey(a), y = gkey(b); return x.length >= 3 && y.length >= 3 && (x === y || x.startsWith(y) || y.startsWith(x) || x.includes(y) || y.includes(x)); };
/** 카드 확장 '이 방송의 게임' 칸에서 게임 카드 바로 아래: 그 게임의 AI 요약(결과·이야기·소개) + 카테고리 */
export function GameStoryBits({ d, name, link, spoil, onSearch }: { d: any; name: string; link?: string; spoil?: boolean; onSearch: (q: string) => void }) {
  if (!d?.found) return null;
  const g = (d.games || []).find((x: any) => [x.name, x.ko].filter(Boolean).some((n: string) => sameGame(n, name)));
  const s = (d.gameStories || []).find((x: any) => sameGame(x.name, name) || (g && [g.name, g.ko].filter(Boolean).some((n: string) => sameGame(n, x.name))));
  if (!g && !s) return null;
  return (
    <div className="mt-2 px-1 space-y-1.5">
      {s?.result && <Spoiler on={spoil}><p className="text-[length:calc(11.5px*var(--fs,1))] font-bold text-emerald-700 dark:text-emerald-400 break-keep">결과 · {pk(s.result)}</p></Spoiler>}
      {s?.story ? <Spoiler on={spoil}><p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-700 dark:text-zinc-200 leading-relaxed break-keep">{pk(s.story)}</p></Spoiler> : g?.about ? <p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-600 dark:text-zinc-300 leading-relaxed break-keep">{pk(g.about)}</p> : null}
      <GameCats name={name} link={link || ''} onSearch={onSearch} />
    </div>
  );
}

export function SummaryBody(props: { d: any; onSeek: (t: number) => void; onSearch: (q: string) => void; spoil?: boolean; date?: string | null; gameItems?: GameItem[] | null; skipGames?: string[] }) {
  const [editing, setEditing] = useState(false);
  const admin = isAdminNow();
  if (editing) {
    return (
      <Suspense fallback={<TextSkeleton />}>
        <AiSummaryEditor d={props.d} onCancel={() => setEditing(false)} onSaved={(next) => {
          const full = { ...props.d, ...next, found: true };
          detailCache.set(props.d.id, Promise.resolve(full));
          void putCached(`ai_detail:${props.d.id}`, full);
          window.dispatchEvent(new CustomEvent(AI_DETAIL_EVENT, { detail: full }));
          setEditing(false);
        }} />
      </Suspense>
    );
  }
  return (
    <>
      <SummaryView {...props} />
      {admin && props.d?.id && (
        <button type="button" onClick={() => setEditing(true)} className="mt-4 px-3 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 cursor-pointer" data-testid="ai-summary-edit">요약 고치기 (관리자)</button>
      )}
    </>
  );
}

/** 오팬무(오늘 팬티 무슨 색): '남'·'초' 처럼 줄인 것도 색 이름으로 + 색 점 */
const PANTY: [RegExp, string, string][] = [
  [/^남(색)?$/, '남색', '#1e3a8a'], [/^(초|초록|초록색|녹색)$/, '초록색', '#16a34a'], [/^(빨|빨강|빨간색|빨간)$/, '빨간색', '#dc2626'], [/^(파|파랑|파란색|파란)$/, '파란색', '#2563eb'],
  [/^(노|노랑|노란색|노란)$/, '노란색', '#eab308'], [/^(검|검정|검은색|검정색|까만색)$/, '검은색', '#18181b'], [/^(흰|흰색|하양|하얀색)$/, '흰색', '#fafafa'], [/^(분|분홍|분홍색|핑크)$/, '분홍색', '#f472b6'],
  [/^(보|보라|보라색)$/, '보라색', '#9333ea'], [/^(회|회색)$/, '회색', '#9ca3af'], [/^(주|주황|주황색)$/, '주황색', '#f97316'], [/^(하늘|하늘색)$/, '하늘색', '#7dd3fc'],
];
export function opanmuOf(v: string): { text: string; hex?: string } {
  const t = String(v || '').trim().replace(/^오팬/, '');
  const first = t.split(/\s+/)[0] || '';
  for (const [re, name, hex] of PANTY) if (re.test(first)) return { text: t.replace(first, name), hex };
  const hit = PANTY.find(([, name]) => t.includes(name.replace('색', '')));
  return { text: t, hex: hit?.[2] };
}

/** 오팬무·오음무·오저무: 방송에서 그 얘기를 한 시간 찾기 (스크립트에서) → 그 시간으로 */
const MENTION: Record<string, RegExp> = { pan: /팬티|오팬|빤스/, eum: /음료|오음무|마시|드링크|음료수/, jeo: /저녁|오저무|배달|먹을까|먹었/ };
async function seekMention(id: string, k: string, onSeek: (t: number) => void) {
  const { loadScript } = await import('./ScriptView');
  const { toast } = await import('../../utils/ui');
  const sc: any = await loadScript(id).catch(() => null);
  const hit = ((sc?.lines || []) as { t: number; s: string; w?: string }[]).find((l) => !l.w && MENTION[k].test(l.s));
  if (hit) onSeek(Math.max(0, hit.t - 3));
  else toast(sc?.lines?.length ? '스크립트에서 이 얘기를 한 곳을 못 찾았어요' : '스크립트가 아직 없어서 시간을 못 찾았어요', 'info');
}

function SummaryView({ d, onSeek, onSearch, spoil = false, date, gameItems, skipGames }: { d: any; onSeek: (t: number) => void; onSearch: (q: string) => void; spoil?: boolean; date?: string | null; gameItems?: GameItem[] | null; skipGames?: string[] }) {
  // 시트(사람이 적은 것)에 있으면 그걸 먼저: 오팬무·오음무·오저무
  const sheet = useSheetExtra(date);
  const pan = sheet?.pan || d.opanmu;
  const chapters: any[] = d.chapters || [];
  const stories: any[] = d.gameStories || [];
  // 같은 게임이 이름만 달리 두 번 들어간 것 합치기 ('Librarian' 과 'Librarian: Tidy Up the Arcane Library!')
  const gk = (x: string) => String(x || '').toLowerCase().replace(/[^0-9a-z가-힣ぁ-ヿ一-鿿]/g, '');
  const games: any[] = (d.games || []).reduce((acc: any[], g: any) => {
    const ns = [g.name, g.ko].filter(Boolean).map(gk).filter((x: string) => x.length >= 3);
    const same = acc.find((a) => [a.name, a.ko].filter(Boolean).map(gk).some((x: string) => ns.some((n: string) => x === n || x.startsWith(n) || n.startsWith(x))));
    if (same) { if (String(g.name || '').length > String(same.name || '').length) same.name = g.name; same.about ||= g.about; same.horror ||= g.horror; } else acc.push({ ...g });
    return acc;
  }, []);
  const parts: any[] = d.parts || [];
  const scenes: any[] = d.scenes || [];
  const storyOf = (g: any) => stories.find((s) => [g.name, g.ko].filter(Boolean).some((n: string) => n && (s.name === n || s.name.includes(n) || n.includes(s.name))));
  // 카드 확장에서는 '이 방송의 게임' 칸에 이미 옮겨 보여 준 게임은 여기서 뺌
  const skipped = (n: string) => (skipGames || []).some((x) => sameGame(x, n));
  const extraStories = stories.filter((s) => !games.some((g) => storyOf(g) === s) && !skipped(s.name));
  for (let i = games.length - 1; i >= 0; i--) if ([games[i].name, games[i].ko].filter(Boolean).some(skipped)) games.splice(i, 1);
  // '오팬남'처럼 줄여 쓴 건 위 오팬무 칸으로 보여 주니 빼기
  const chips = [...new Set([...(d.mood || []), ...(d.keywords || [])].map((x: string) => String(x).trim()).filter((x) => x && !/^오팬.$/.test(x)))].slice(0, 18);
  return (
    <div className="space-y-5">
      {d.summary && <p className="text-[length:calc(14px*var(--fs,1))] text-zinc-800 dark:text-zinc-100 leading-relaxed break-keep">{pk(d.summary)}</p>}

      {/* 생방송에만 (편집 영상·쇼츠에는 오팬무 같은 게 없음) · 누르면 그 얘기를 한 시간으로 */}
      {d.kind === 'live' && (pan || sheet?.eum || sheet?.jeo) && <div className="flex flex-wrap gap-1.5">
      {pan && (
        <button type="button" onClick={() => void seekMention(d.id, 'pan', onSeek)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-800 dark:text-zinc-100 cursor-pointer" title={sheet?.pan ? '생방송 아카이브 시트에 적힌 것' : 'AI 가 방송에서 들은 것'}>
          {(() => { const o = opanmuOf(pan); return (<>
            <span className="text-purple-600 dark:text-purple-400">오팬무</span>
            <span className="text-zinc-400 font-semibold">오늘 팬티 무슨 색?</span>
            {o.hex && <span className="w-3 h-3 rounded-full border border-black/10 dark:border-white/20" style={{ background: o.hex }} />}
            {o.text}
          </>); })()}
        </button>
      )}
      {sheet?.eum && <button type="button" onClick={() => void seekMention(d.id, 'eum', onSeek)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-800 dark:text-zinc-100 cursor-pointer"><span className="text-purple-600 dark:text-purple-400">오음무</span><span className="text-zinc-400 font-semibold">오늘 음료 무엇?</span>{sheet.eum}</button>}
      {sheet?.jeo && <button type="button" onClick={() => void seekMention(d.id, 'jeo', onSeek)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-800 dark:text-zinc-100 cursor-pointer"><span className="text-purple-600 dark:text-purple-400">오저무</span><span className="text-zinc-400 font-semibold">오늘 저녁 무엇?</span>{sheet.jeo}</button>}
      </div>}

      {d.nogari && (
        <Section icon={<MessageCircle className="w-3.5 h-3.5" />} title="노가리">
          <p className="text-[length:calc(13px*var(--fs,1))] text-zinc-700 dark:text-zinc-200 leading-relaxed break-keep whitespace-pre-line">{pk(d.nogari)}</p>
        </Section>
      )}

      {chapters.length > 0 ? (
        <Section icon={<BookOpen className="w-3.5 h-3.5" />} title="흐름 · 이야기별 요약">
          <p className="text-[length:calc(11px*var(--fs,1))] text-zinc-400 -mt-1 break-keep">글을 누르면 그 사이에 있었던 일을 정확한 시간과 함께 볼 수 있어요.</p>
          <ol className="relative space-y-2.5 pl-4 before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-zinc-200 dark:before:bg-zinc-700">
            {chapters.map((c, i) => (
              <Flow key={i} from={c.from} to={chapters[i + 1]?.from ?? c.to} shownTo={c.to} title={c.title} game={c.game} summary={c.summary} scenes={scenes} spoil={spoil && i > 0} dot onSeek={onSeek} onSearch={onSearch} />
            ))}
          </ol>
        </Section>
      ) : parts.length > 1 ? (
        <Section icon={<BookOpen className="w-3.5 h-3.5" />} title="구간별 요약">
          <ul className="space-y-2">
            {parts.map((p, i) => (
              <Flow key={i} from={p.from} to={p.to} shownTo={p.to} summary={p.summary} scenes={scenes} onSeek={onSeek} onSearch={onSearch} />
            ))}
          </ul>
        </Section>
      ) : null}

      {(games.length > 0 || extraStories.length > 0) && (
        <Section icon={<Gamepad2 className="w-3.5 h-3.5" />} title="게임별 요약">
          <div className="space-y-2.5">
            {[...games.map((g) => ({ g, s: storyOf(g) })), ...extraStories.map((s) => ({ g: { name: s.name }, s }))].map(({ g, s }, i) => (
              <div key={`${g.name}-${i}`} className="rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 p-3.5 space-y-2">
                {/* 방송 기록의 게임 링크로 썸네일 + 가기 (없으면 썸네일 칸 없이) */}
                {(() => { const it = matchGameItem(g.name || g.ko || '', gameItems); return it?.link ? (
                  <a href={it.link} target="_blank" rel="noreferrer" className="block -mx-0.5 -mt-0.5 mb-1 relative rounded-xl overflow-hidden">
                    <GameThumb link={it.link} className="w-full rounded-xl" />
                    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 text-white text-[length:calc(11px*var(--fs,1))] font-bold">{gameLinkLabel(it.link)}<ExternalLink className="w-3 h-3" /></span>
                  </a>
                ) : null; })()}
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => onSearch(g.name || g.ko)} className="flex-1 text-left min-w-0 cursor-pointer group">
                    <p className="text-[length:calc(13.5px*var(--fs,1))] font-black text-zinc-900 dark:text-white group-hover:text-purple-600 break-keep">{g.name || g.ko}</p>
                  </button>
                </div>
                {s?.result && <Spoiler on={spoil}><p className="text-[length:calc(11.5px*var(--fs,1))] font-bold text-emerald-700 dark:text-emerald-400 break-keep">결과 · {pk(s.result)}</p></Spoiler>}
                {s?.story ? <Spoiler on={spoil}><p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-700 dark:text-zinc-200 leading-relaxed break-keep">{pk(s.story)}</p></Spoiler> : g.about ? <p className="text-[length:calc(12.5px*var(--fs,1))] text-zinc-600 dark:text-zinc-300 leading-relaxed break-keep">{pk(g.about)}</p> : null}
                {/* 별표 장면 목록은 뺌 (흐름·이야기별 요약에 시간과 함께 있고, 게임 카드 쪽은 의미 없는 순간이 많았음) */}
                {/* 카테고리: AI 짐작은 빼고, 방송 기록에 적힌 카테고리 + 스팀·앱스토어 링크에 적힌 장르만 */}
                <GameCats name={g.name || g.ko || ''} link={matchGameItem(g.name || g.ko || '', gameItems)?.link || ''} onSearch={onSearch} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">{chips.map((k) => <Chip key={k} label={k} onClick={() => onSearch(k)} />)}</div>
      )}
    </div>
  );
}

export function AiSummaryHost() {
  const [target, setTarget] = useState<Target | null>(null);
  const [data, setData] = useState<any>(null);
  useDetailUpdates(data?.id, setData);
  const [play, setPlay] = useState<{ id: string; t: number } | null>(null);
  const [asked, setAsked] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; r: AiResult[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  useBackToClose(Boolean(target), () => setTarget(null));

  const open = useCallback((t: Target) => {
    setTarget(t); setData(null); setAsked('');
    setPlay(typeof t.t === 'number' ? { id: t.id, t: Math.max(0, t.t) } : null);
    scroller.current?.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const on = (e: any) => { open(e.detail); setQ(''); setFound(null); };
    window.addEventListener(AI_SUMMARY_EVENT, on);
    return () => window.removeEventListener(AI_SUMMARY_EVENT, on);
  }, [open]);
  useEffect(() => {
    if (!target) return;
    let alive = true;
    loadDetail(target.id, true).then((j) => { if (alive) setData(j); }).catch(() => { if (alive) setData({ found: false, error: true }); });
    return () => { alive = false; };
  }, [target]);

  /** 시간 이동: 같은 영상이 이미 열려 있으면 플레이어에 명령만 (끊기지 않게) */
  const seek = (t: number, vid?: string) => {
    const id = vid || target!.id;
    const w = frame.current?.contentWindow;
    if (play && play.id === id && w) {
      const post = (func: string, args: any[] = []) => w.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      post('seekTo', [t, true]);
      post('playVideo');
    } else {
      setPlay({ id, t });
    }
  };
  const search = (word: string) => { setTarget(null); goSearch(word); };

  const runFind = async () => {
    const s = q.trim();
    if (s.length < 2) return;
    setSearching(true);
    try { setFound({ q: s, r: (await aiSearch(s)).filter((x) => x.hasSummary !== false) }); } finally { setSearching(false); }
  };

  const ask = async () => {
    try {
      const j = await (await fetch(`${API_BASE}/api/videos/search-index?ai=prioritize&id=${encodeURIComponent(target!.id)}`)).json();
      setAsked(j.ok ? `요청했어요. 대기 ${j.position}번째예요. 무료 한도 안에서 차례로 봐서 몇 시간~며칠 걸릴 수 있어요.` : j.full ? '요청이 많이 밀려 있어요. 나중에 다시 해 주세요.' : '요청하지 못했어요.');
    } catch { setAsked('요청하지 못했어요.'); }
  };

  const ready = data?.found && !data.pending;
  return createPortal(
    <AnimatePresence>
      {target && (
        <motion.div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setTarget(null)} />
          <motion.div
            ref={scroller}
            initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }}
            className="sheet-fill relative w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-[28px] shadow-2xl pb-[calc(env(safe-area-inset-bottom,0px)+16px)]"
            role="dialog" aria-label="AI 영상 요약" data-testid="ai-summary"
          >
            {/* 머리 + 플레이어: 내려도 위에 붙어 있음 → 아래 시간을 눌러도 바로 보임 */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-b border-zinc-100 dark:border-zinc-800">
              <div className="px-5 pt-4 pb-3 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[length:calc(11px*var(--fs,1))] font-black text-purple-600 dark:text-purple-400">AI 영상 요약</p>
                  <h2 className="text-sm font-bold text-zinc-900 dark:text-white line-clamp-2">{data?.title || target.title}</h2>
                </div>
                <button type="button" onClick={() => setTarget(null)} className="p-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 cursor-pointer" aria-label="닫기"><X className="w-4 h-4" /></button>
              </div>
              {play && (
                <div className="relative aspect-video bg-black">
                  <iframe
                    key={play.id}
                    ref={(el) => { frame.current = el; trackYoutubeFrame(el); }}
                    src={embedSrc(play.id, { start: play.t })}
                    title={target.title}
                    className="absolute inset-0 w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                  <button type="button" onClick={() => setPlay(null)} className="absolute top-2 right-2 p-1 rounded-full bg-black/70 text-white cursor-pointer" aria-label="플레이어 닫기"><X className="w-3.5 h-3.5" /></button>
                </div>
              )}
            </div>

            <div className="px-5 py-4 space-y-5">
              {/* 모든 AI 요약에서 찾기 */}
              <form onSubmit={(e) => { e.preventDefault(); runFind(); }} className="flex items-center gap-2 h-10 px-3 rounded-full bg-zinc-100 dark:bg-zinc-800">
                <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                <input value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" placeholder="AI 요약에서 찾기 (예: 소녀가 실종되는 스토리)" className="flex-1 min-w-0 bg-transparent text-[length:calc(14px*var(--fs,1))] outline-none text-zinc-900 dark:text-white placeholder:text-zinc-400" />
                {searching ? <Loader2 className="w-4 h-4 animate-spin text-purple-500" /> : q && <button type="button" onClick={() => { setQ(''); setFound(null); }} className="text-zinc-400 cursor-pointer" aria-label="지우기"><X className="w-4 h-4" /></button>}
              </form>
              {found && (
                <div className="space-y-1.5 -mt-2">
                  {found.r.length === 0 && <p className="text-[length:calc(12px*var(--fs,1))] text-zinc-500 px-1">'{found.q}'에 맞는 요약을 아직 못 찾았어요.</p>}
                  {found.r.map((r) => (
                    <button key={r.id} type="button" onClick={() => { open({ id: r.id, title: r.title, kind: r.kind, t: r.scenes[0] ? Math.max(0, r.scenes[0].t - 5) : undefined }); }} className="w-full flex items-center gap-3 p-2 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-left cursor-pointer">
                      <img src={`https://i.ytimg.com/vi/${r.id}/mqdefault.jpg`} alt="" loading="lazy" className="w-24 aspect-video rounded-lg object-cover shrink-0 bg-zinc-100" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-900 dark:text-white line-clamp-2">{r.title}</span>
                        {r.scenes[0] && <span className="block text-[length:calc(11px*var(--fs,1))] text-zinc-500 line-clamp-1"><b className="text-purple-600 tabular-nums">{fmtTime(r.scenes[0].t)}</b> {pk(r.scenes[0].d)}</span>}
                      </span>
                      <ChevronRight className="w-4 h-4 text-zinc-300 shrink-0" />
                    </button>
                  ))}
                </div>
              )}

              {!data && (
                <div className="space-y-4">
                  <TextSkeleton lines={3} />
                  <Skeleton className="h-4 w-28" />
                  <div className="space-y-3 pl-4">{[0, 1, 2].map((i) => <div key={i} className="space-y-1.5"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3.5 w-full" /></div>)}</div>
                </div>
              )}

              {data && !data.found && !data.compilation && (
                <div className="space-y-3 text-sm text-zinc-600 dark:text-zinc-300 break-keep">
                  <p>아직 AI가 이 영상을 보지 않았어요. 최신 영상부터 차례로 보고 있어요.</p>
                  {data.requested || asked ? <p className="text-xs font-bold text-purple-600">{asked || '이미 먼저 봐 달라고 요청된 영상이에요.'}</p> : (
                    <button type="button" onClick={ask} className="w-full py-3 rounded-2xl bg-purple-600 text-white font-bold cursor-pointer">이 영상 먼저 봐 달라고 하기</button>
                  )}
                </div>
              )}

              {data?.pending && (
                <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 p-4 space-y-2">
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-purple-500" /> AI가 이 영상을 보는 중이에요</p>
                  {data.duration > 0 && (
                    <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden"><div className="h-full bg-purple-500 rounded-full" style={{ width: `${Math.min(100, Math.round(((data.pos || 0) / data.duration) * 100))}%` }} /></div>
                  )}
                  <p className="text-[length:calc(12px*var(--fs,1))] text-zinc-500 break-keep">{data.status === 'finishing' ? '다 보고 이야기별로 정리하는 중이에요.' : `${fmtTime(data.pos || 0)}${data.duration ? ` / ${fmtTime(data.duration)}` : ''}까지 봤어요.`} 다 보면 요약이 나와요.</p>
                </div>
              )}

              {data?.compilation && <CompilationSummary data={data} onSeek={seek} onSearch={search} />}

              {ready && !data.compilation && (
                <>
                  <SummaryBody d={data} onSeek={(t) => seek(t)} onSearch={search} />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <p className="text-[length:calc(10.5px*var(--fs,1))] text-zinc-400 break-keep">AI가 영상을 보고 정리한 내용이라 틀릴 수 있어요.</p>
                    <button
                      type="button"
                      onClick={() => requestReport({ id: target.id, kind: (target.kind === 'short' ? 'short' : 'video') as any, title: data.title || target.title, search: { query: '', concepts: [], understood: '' }, aiSummary: true, reason: 'wrong_ai_summary' })}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[length:calc(11px*var(--fs,1))] font-bold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" /> 요약이 틀려요
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
