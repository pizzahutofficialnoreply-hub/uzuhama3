import { openAiCard } from '../../common/AiCardExpand';
import { CARD, CARD_THUMB, CARD_THUMB_IMG, CARD_THUMB_TAG, CARD_BODY, CARD_HEAD, CARD_TITLE, CARD_MENU, CARD_SUB, CARD_ACTION } from '../../common/cardStyles';
import { ItemMenu } from '../../common/ItemMenu';
import { CardSkeleton } from '../../common/Skeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, ChevronRight, ListVideo, Loader2, X } from 'lucide-react';
import { cn, fuzzyKoreanMatch } from '../../../utils';
import { extractYoutubeId } from '../../../utils/urlUtils';
import { GlassPlayButton } from '../../common/MediaIcons';
import { Pagination } from '../../common/Pagination';
import { VideoListRow } from '../../common/VideoListRow';
import { CollectionPanel } from '../../common/CollectionPanel';
import { useViewStyle } from '../../../hooks/useViewStyle';
import { ShareButton } from '../../common/ShareButton';
import { formatPlaylistShareText, formatRecommendShareText } from '../../../utils/shareUtils';
import { VideoCard } from '../RecommendTab';

/**
 * 추천 영상 > 재생목록 탭: 우주하마 유튜브 채널의 공개 재생목록
 * - 목록: 몰아보기와 같은 보라색 카드
 * - 펼치면: 유튜브 앱의 재생목록 화면처럼 (흐린 배경 위 큰 썸네일·제목·게시자·모두 재생 + 아래 영상 목록)
 *   영상 목록은 '목록'(줄 누르면 영상, 오른쪽 생방송·쇼츠 버튼) / '카드'(사이트 안에서 미리보기) 중 선택
 * - 서버는 유튜브를 처음 한 번만 부르고 저장해 둔 것을 돌려줌. 브라우저에도 하루 보관
 */

import { usePlaylists, type Playlist } from '../../../hooks/usePlaylists';
import { buildGameCatalog, inferPlaylistGame } from '../../../utils/playlistGames';
import { usePrefs } from '../../../utils/userPrefs';
import { getVideo } from '../../../utils/videoRegistry';
import { shortEditMap } from '../../../utils/shortEdits';
export type { Playlist, PlaylistItem } from '../../../hooks/usePlaylists';
const CARDS_PER_PAGE = 9;
// iOS 처럼 살짝 감기며 멈추는 스프링
const IOS_SPRING = { type: 'spring' as const, stiffness: 340, damping: 32, mass: 1 };

/** 유튜브 영상 ID → 그 영상이 등록된 방송 기록 (생방송·쇼츠 버튼, 카드 미리보기용) */
/** 재생목록 영상의 쇼츠: 그 방송 쇼츠 중 이 편집본과 짝인 것(+짝을 모르는 것)만 */
function pairedShorts(hit: { log: any; edit: any } | undefined): any[] {
  const list = Array.isArray(hit?.log?.shorts) ? hit!.log.shorts : [];
  if (!hit?.edit?.url) return list;
  const pair = shortEditMap(hit.log);
  return list.filter((x: any) => { const e = pair.get(extractYoutubeId((typeof x === 'string' ? x : x?.url) || '') || ''); return !e || e === hit.edit.url; });
}

export function useLogIndex(logs: any) {
  // 편집본 + 생방(다시보기)도: 내 재생목록에는 생방이 담길 수도 있음
  return useMemo(() => {
    const map = new Map<string, { log: any; edit: any }>();
    const list = Array.isArray(logs) ? logs : Object.values(logs || {});
    list.forEach((log: any) => {
      (Array.isArray(log?.edited) ? log.edited : []).forEach((edit: any) => {
        const id = extractYoutubeId(edit?.url || '');
        if (id && !map.has(id)) map.set(id, { log, edit });
      });
      (Array.isArray(log?.vods) ? log.vods : []).forEach((v: any) => {
        const id = extractYoutubeId(typeof v === 'string' ? v : v?.url || '');
        if (id && !map.has(id)) map.set(id, { log, edit: null });
      });
    });
    return map;
  }, [logs]);
}

function PlaylistCard({ playlist, onOpen, onExpand, shareText }: { playlist: Playlist; onOpen: () => void; onExpand?: (el: Element | null) => void; shareText: () => string }) {
  const count = playlist.items.length;
  return (
    <div data-ai-card={playlist.id} className={CARD}>
      <button type="button" onClick={(e) => (onExpand ? onExpand((e.currentTarget as HTMLElement).closest('[data-ai-card]')) : onOpen())} className={cn('group/thumb cursor-pointer', CARD_THUMB)} title="재생목록 열기">
        <img src={playlist.thumbnail} alt="" loading="lazy" className={CARD_THUMB_IMG} />
        <span className={cn(CARD_THUMB_TAG, 'bg-purple-900/90 text-purple-100 border border-purple-400/50')}>
          <ListVideo className="w-3.5 h-3.5 text-purple-300" />
          재생목록 ({count}개 영상)
        </span>
      </button>
      <div className={CARD_BODY}>
        <div className={CARD_HEAD}>
          <button type="button" onClick={(e) => (onExpand ? onExpand((e.currentTarget as HTMLElement).closest('[data-ai-card]')) : onOpen())} className={CARD_TITLE}>
            {playlist.title}
          </button>
          <ItemMenu id={playlist.id} kind="video" variant="list" title={`${playlist.title} 재생목록`} shareText={shareText} className={CARD_MENU} />
        </div>
        {playlist.description && <p className={cn(CARD_SUB, 'line-clamp-2')}>{playlist.description}</p>}
        <div className="mt-auto pt-3">
          <button
            type="button"
            onClick={(e) => (onExpand ? onExpand((e.currentTarget as HTMLElement).closest('[data-ai-card]')) : onOpen())}
            className={CARD_ACTION}
          >
            <span className="flex items-center gap-2">
              <ListVideo className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
              <span className="font-bold text-purple-900 dark:text-purple-200">{onExpand ? '자세히 보기' : '재생목록 영상 펼치기'}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-[length:calc(10px*var(--fs,1))] font-bold px-2 py-0.5 rounded-md bg-purple-200/90 dark:bg-purple-900/90 text-purple-800 dark:text-purple-200">{count}개 영상</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** 유튜브 앱의 재생목록 화면 (저장·공유 버튼 제외) */
function PlaylistDetail({ playlist, channelTitle, channelThumbnail, matchedIds, logIndex, logs, onClose, onNavigateToCalendar, listOnly = false, onPick }: {
  listOnly?: boolean;
  /** 펼친 카드 안: 썸네일을 누르면 위 카드가 그 영상의 통합 카드로 (몰아보기와 같음) */
  onPick?: (videoId: string, title: string, sub?: string) => void;
  playlist: Playlist;
  channelTitle: string;
  channelThumbnail: string;
  matchedIds: Set<string> | null;
  logIndex: Map<string, { log: any; edit: any }>;
  logs: any;
  onClose: () => void;
  onNavigateToCalendar?: (date: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [savedStyle, setViewStyle] = useViewStyle('playlist');
  // 펼친 카드 안: 몰아보기 안과 같은 통합 영상 카드 (재생·생방송·쇼츠가 한 카드에)
  const viewStyle = listOnly ? 'card' : savedStyle;
  const basePerPage = usePrefs().collectionPageSize; // 설정에서 조절
  const ITEMS_PER_PAGE = viewStyle === 'list' ? basePerPage * 2 : basePerPage; // 목록 보기는 카드의 2배
  const total = playlist.items.length;
  // 게임 기록이 없는 영상은 재생목록 이름의 게임을 기본으로 표시
  const playlistGame = useMemo(() => inferPlaylistGame(playlist.title, buildGameCatalog(logs)), [playlist.title, logs]);
  const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
  const pageItems = playlist.items.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  return (
    <CollectionPanel
      ariaLabel={`${playlist.title} 재생목록`}
      thumbnail={playlist.thumbnail}
      title={playlist.title}
      channelTitle={channelTitle}
      channelThumbnail={channelThumbnail}
      metaLine={`재생목록 · 동영상 ${total}개`}
      description={playlist.description}
      embedSrc={`https://www.youtube.com/embed/videoseries?list=${playlist.id}&autoplay=1&rel=0`}
      playLabel="모두 재생"
      onClose={onClose}
      countLabel={`${total}개 영상`}
      viewStyle={viewStyle}
      onViewStyleChange={setViewStyle}
      listOnly={listOnly}
      fixedList={listOnly}
    >
          {viewStyle === 'list' ? (
            <div className="flex flex-col gap-1.5">
              {pageItems.map((it, i) => {
                const hit = logIndex.get(it.videoId);
                const canon = getVideo(it.videoId);
                const comp = Boolean(canon?.isCompilation);
                const multi = comp || (canon?.allBroadcastDates?.length || 0) > 1;
                return (
                  <VideoListRow
                    key={`${it.videoId}-${i}`}
                    dense
                    index={(page - 1) * ITEMS_PER_PAGE + i + 1}
                    videoId={it.videoId}
                    title={it.title}
                    href={`https://www.youtube.com/watch?v=${it.videoId}&list=${playlist.id}`}
                    // 몰아보기·여러 생방송이면 한 방송의 생방송·쇼츠를 붙이지 않고 '몰아보기'로 (카드를 열면 방송마다 한 카드)
                    isCompilation={comp}
                    liveUrl={multi ? undefined : hit?.log?.vods?.find((v: any) => v?.url)?.url}
                    shorts={multi ? [] : pairedShorts(hit)}
                    badge={comp ? `몰아보기 · ${canon.games?.length || canon.allBroadcastDates?.length || 0}개 게임` : multi ? `${canon.allBroadcastDates.length}개 생방` : !hit && playlistGame ? playlistGame.name : undefined}
                    highlighted={matchedIds?.has(it.videoId)}
                    shareText={() => formatRecommendShareText({ id: it.videoId, videoTitle: it.title, videoUrl: `https://www.youtube.com/watch?v=${it.videoId}`, parentLog: hit?.log, allBroadcastDates: hit?.log?.date ? [hit.log.date] : [] }, logs)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 px-1.5">
              {pageItems.map((it, i) => {
                const hit = logIndex.get(it.videoId);
                const canon = getVideo(it.videoId);
                const multi = Boolean(canon?.isCompilation) || (canon?.allBroadcastDates?.length || 0) > 1;
                return (
                  <VideoCard
                    key={`${it.videoId}-${i}`}
                    video={multi ? canon : {
                      id: it.videoId,
                      videoTitle: it.title,
                      videoUrl: `https://www.youtube.com/watch?v=${it.videoId}`,
                      category: hit?.edit?.category || '',
                      parentLog: hit?.log,
                      allBroadcastDates: hit?.log?.date ? [hit.log.date] : [],
                      games: Array.isArray(hit?.edit?.games) && hit.edit.games.length
                        ? hit.edit.games
                        : (hit?.log?.games?.length || hit?.log?.game) ? [] : (playlistGame ? [playlistGame] : []),
                    }}
                    allLogs={logs}
                    onPick={onPick}
                    linkedShorts={!multi && pairedShorts(hit).length ? pairedShorts(hit).map((x: any) => (typeof x === 'string' ? { url: x } : { url: x?.url, title: x?.title })).filter((x: any) => x.url) : undefined}
                    onNavigateToCalendar={onNavigateToCalendar}
                  />
                );
              })}
            </div>
          )}

          <Pagination currentPage={page} totalPages={totalPages} onChange={setPage} className="flex justify-center items-center gap-1 sm:gap-2 mt-5" />
          {/* 아래쪽 접기 (몰아보기 펼치기와 같은 모양) */}
          {!listOnly && <div className="mt-4 -mx-1.5 sm:-mx-3 -mb-3 px-4 sm:px-6 py-3.5 bg-zinc-50/50 dark:bg-black border-t border-zinc-200/60 dark:border-zinc-800 flex justify-center">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white shadow-2xs active:scale-95 font-hanna font-pro"
            >
              <X className="w-4 h-4" />
              <span>재생목록 접기</span>
            </button>
          </div>}
    </CollectionPanel>
  );
}

/** 검색 탭 홈의 '재생목록 >' 칸: 큰 썸네일 + 제목 (유튜브 채널 홈처럼), 앞의 3개만 */
export function HomePlaylists({ logs, onOpen, onMore, onNavigateToCalendar }: { logs?: any; onOpen: (id: string) => void; onMore: () => void; onNavigateToCalendar?: (date: string) => void }) {
  const { data } = usePlaylists();
  const logIndex = useLogIndex(logs);
  const labCard = usePrefs().labAiCard;
  const list = (data?.playlists || []).filter((p) => p.items.length > 0).slice(0, 3);
  if (!list.length) return null;
  const open = (p: Playlist, el: Element | null) => {
    if (!labCard) return onOpen(p.id);
    openAiCard(p.id, p.title, el, `재생목록 · 동영상 ${p.items.length}개`, {
      noSummary: true, thumb: p.thumbnail,
      embed: `https://www.youtube.com/embed/videoseries?list=${p.id}&autoplay=1&rel=0`,
      extra: (close, pick) => (
        <PlaylistDetail playlist={p} channelTitle={data?.channelTitle || '우주하마'} channelThumbnail={data?.channelThumbnail || ''} matchedIds={null} logIndex={logIndex} logs={logs} listOnly onPick={pick}
          onClose={close} onNavigateToCalendar={(d) => { close(); onNavigateToCalendar?.(d); }} />
      ),
    });
  };
  return (
    <section>
      <button type="button" onClick={onMore} className="px-1 mb-2.5 inline-flex items-center gap-1 text-[length:calc(17px*var(--fs,1))] font-black text-zinc-900 dark:text-white cursor-pointer active:opacity-60">
        재생목록<ChevronRight className="w-5 h-5 text-zinc-400" />
      </button>
      <div className="space-y-5">
        {list.map((p) => (
          <div key={p.id} data-ai-card={p.id}>
            <button type="button" onClick={(e) => open(p, (e.currentTarget as HTMLElement).closest('[data-ai-card]'))} className="block w-full text-left cursor-pointer active:opacity-80">
              <span className="relative block w-full aspect-video rounded-2xl overflow-hidden bg-zinc-200 dark:bg-zinc-800">
                <img src={p.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" />
                <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/70 text-white text-[length:calc(11.5px*var(--fs,1))] font-bold"><ListVideo className="w-3.5 h-3.5" />동영상 {p.items.length}개</span>
              </span>
              <span className="block mt-2 px-1 text-[length:calc(14.5px*var(--fs,1))] font-bold text-zinc-900 dark:text-white line-clamp-2 break-keep">{p.title}</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function PlaylistsFeed({ searchTerm, logs, onNavigateToCalendar, initialOpenId, onOpened }: { searchTerm: string; logs: any; onNavigateToCalendar?: (date: string) => void; initialOpenId?: string | null; onOpened?: () => void }) {
  const { data, loading, error } = usePlaylists();
  const logIndex = useLogIndex(logs);
  const [openId, setOpenId] = useState<string | null>(initialOpenId || null);
  useEffect(() => { if (initialOpenId) { setOpenId(initialOpenId); onOpened?.(); } }, [initialOpenId]); // eslint-disable-line react-hooks/exhaustive-deps
  const labCard = usePrefs().labAiCard;
  const [page, setPage] = useState(1);
  const playlists = data?.playlists || [];

  const results = useMemo(() => {
    const term = searchTerm.trim();
    return playlists
      .map((p) => {
        if (!term) return { p, matched: null as Set<string> | null };
        const matched = new Set(p.items.filter((it) => fuzzyKoreanMatch(term, it.title)).map((it) => it.videoId));
        const titleHit = fuzzyKoreanMatch(term, p.title) || fuzzyKoreanMatch(term, p.description);
        return titleHit || matched.size > 0 ? { p, matched } : null;
      })
      .filter(Boolean) as { p: Playlist; matched: Set<string> | null }[];
  }, [playlists, searchTerm]);

  useEffect(() => { setPage(1); }, [searchTerm]);

  if (loading && playlists.length === 0) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 py-2" role="status" aria-label="재생목록을 불러오는 중">
        {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
      </div>
    );
  }
  if (results.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[24px]">
        {playlists.length === 0 ? (error ? '재생목록을 가져오지 못했어요. 잠시 후 다시 열어 주세요.' : '공개된 재생목록이 없어요.') : '검색어와 맞는 재생목록이 없어요.'}
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(results.length / CARDS_PER_PAGE));
  const pageResults = results.slice((page - 1) * CARDS_PER_PAGE, page * CARDS_PER_PAGE);

  return (
    <div>
      <p className="px-1 mb-3 text-xs text-zinc-500 dark:text-zinc-400 font-medium">
        총 <strong className="text-purple-600 dark:text-purple-400 font-bold">{results.length}</strong>개 재생목록
      </p>
      {/* 몰아보기처럼 누른 카드 자리에서 그대로 펼쳐짐 (닫기 전까지 원래 카드는 숨김, 자동 스크롤 없음) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {pageResults.map(({ p, matched }) => {
          const isOpen = openId === p.id;
          return (
            <div
              key={p.id}
              className={cn(isOpen && 'col-span-full')}
            >
              <AnimatePresence mode="wait" initial={false}>
                {isOpen ? (
                  <motion.div
                    key="detail"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={IOS_SPRING}
                  >
                    <PlaylistDetail
                      playlist={p}
                      channelTitle={data?.channelTitle || '우주하마'}
                      channelThumbnail={data?.channelThumbnail || ''}
                      matchedIds={matched}
                      logIndex={logIndex}
                      logs={logs}
                      onClose={() => setOpenId(null)}
                      onNavigateToCalendar={onNavigateToCalendar}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="card"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={IOS_SPRING}
                  >
                    <PlaylistCard playlist={p} onOpen={() => setOpenId(p.id)}
                      onExpand={labCard ? (el) => openAiCard(p.id, p.title, el, `재생목록 · 동영상 ${p.items.length}개`, {
                        noSummary: true,
                        thumb: p.thumbnail,
                        embed: `https://www.youtube.com/embed/videoseries?list=${p.id}&autoplay=1&rel=0`,
                        extra: (close, pick) => (
                          <PlaylistDetail playlist={p} channelTitle={data?.channelTitle || '우주하마'} channelThumbnail={data?.channelThumbnail || ''} matchedIds={matched} logIndex={logIndex} logs={logs} listOnly onPick={pick}
                            onClose={close} onNavigateToCalendar={(d) => { close(); onNavigateToCalendar?.(d); }} />
                        ),
                      }) : undefined}
                      shareText={() => formatPlaylistShareText(p, (id) => logIndex.get(id)?.log, logs)} />
                    {matched && matched.size > 0 && (
                      <p className="mt-1.5 px-2 text-xs text-purple-600 dark:text-purple-400 font-semibold">검색어와 맞는 영상 {matched.size}개</p>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
      <Pagination currentPage={page} totalPages={totalPages} onChange={(n) => { setOpenId(null); setPage(n); }} />
    </div>
  );
}
