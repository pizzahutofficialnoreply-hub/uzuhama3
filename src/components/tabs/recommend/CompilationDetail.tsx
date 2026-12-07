import React, { useMemo, useState } from 'react';
import { embedSrc } from '../../../utils/watchHistory';
import { extractYoutubeId } from '../../../utils/urlUtils';
import { CollectionPanel } from '../../common/CollectionPanel';
import { VideoListRow } from '../../common/VideoListRow';
import { Pagination } from '../../common/Pagination';
import { useViewStyle } from '../../../hooks/useViewStyle';
import { getBroadcastDates } from '../BroadcastDetailModal';
import { VideoCard } from '../RecommendTab';
import { usePrefs } from '../../../utils/userPrefs';
import { X } from 'lucide-react';
import { pickEdit, fixGameName, gameDatesOf } from '../../../utils/compilationPick';

/**
 * 몰아보기(또는 여러 생방송이 연결된 영상)를 펼친 화면 — 재생목록 펼치기와 같은 모양
 * 위/왼쪽: 흐린 배경 + 큰 썸네일 + 제목 + '재생' (몰아보기 영상 자체를 그 자리에서 재생)
 * 아래/오른쪽: 연결된 생방송 목록 (목록: 줄 누르면 그날 영상, 오른쪽 생방송·쇼츠 버튼 / 카드: 사이트 안 미리보기)
 */

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const dayLabel = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  if (!y || !m || !dd) return d;
  return `${m}월 ${dd}일 (${DAYS[new Date(y, m - 1, dd).getDay()]})`;
};

export function CompilationDetail({ video, allLogs, onClose, onNavigateToCalendar, listOnly = false, onPick }: {
  /** 펼친 카드 안: 고르면 그 카드가 이 영상의 통합 카드로 */
  onPick?: (videoId: string, title: string, sub?: string) => void;
  video: any;
  allLogs: any;
  onClose: () => void;
  onNavigateToCalendar?: (date: string) => void;
  /** 위쪽 큰 영상 부분 없이 목록만 */
  listOnly?: boolean;
}) {
  const [savedStyle, setViewStyle] = useViewStyle('compilation');
  // 펼친 카드 안(웃참 제외 몰아보기): 밖(검색 탭)과 같은 영상 카드 — 편집본·생방송·쇼츠가 한 카드에
  // 썸네일을 누르면 위 카드가 그 영상의 통합 카드(영상·쇼츠·게임·AI 요약)로
  const viewStyle = listOnly ? 'list' : savedStyle;
  const [page, setPage] = useState(1);
  // 설정에서 조절, 목록 보기는 한 줄이 작아서 카드의 2배
  const basePerPage = usePrefs().collectionPageSize;
  const PER_PAGE = viewStyle === 'list' ? basePerPage * 2 : basePerPage;
  const logsList = useMemo(() => (allLogs ? (Array.isArray(allLogs) ? allLogs : Object.values(allLogs)) : []), [allLogs]);
  // 순서: 몰아보기에 등록한 생방송 순서(= 영상 속 순서) 그대로. 없으면 예전 방식
  const dates = useMemo(() => {
    const reg: string[] = Array.isArray(video?.allBroadcastDates) ? video.allBroadcastDates.filter(Boolean) : [];
    const base = getBroadcastDates(video, logsList);
    // 몰아보기·웃참 등 여러 방송에 걸친 영상 모두 등록한 순서(카페 가져오기·관리자에서 정한 순서) 그대로 — 날짜순으로 다시 정렬하지 않음
    return reg.length > 1 ? [...new Set([...reg, ...base.filter((d) => !reg.includes(d))])] : base;
  }, [video, logsList]);
  const isCompilation = !!(video?.isCompilation || video?.compilationId);
  const ytId = extractYoutubeId(video?.videoUrl || '') || video?.id;
  const gameCount = isCompilation && Array.isArray(video?.games) && video.games.length > 0 ? video.games.length : dates.length;

  const rows = useMemo(() => {
    const nameOf = (g: any) => fixGameName(typeof g === 'string' ? g : g?.name);
    // 1) 방송마다 기록·그날 몰아보기에 들어간 게임
    const base = dates.map((date) => {
      // 같은 날 기록이 여러 개(하루 두 번 방송 등)면 하나로 합침 → 생방송·편집본·쇼츠가 한 카드에 (따로 나뉘지 않게)
      const same: any[] = logsList.filter((l: any) => l?.date === date);
      const log: any = same.length > 1
        ? { ...same[0], edited: same.flatMap((l) => l.edited || []), vods: same.flatMap((l) => l.vods || []), shorts: same.flatMap((l) => l.shorts || []), games: same.flatMap((l) => l.games || []) }
        : same[0] || (video?.parentLog?.date === date ? video.parentLog : null);
      const link = isCompilation ? (Array.isArray(log?.edited) ? log.edited : []).find((e: any) => (video?.compilationId && e?.compilationId === video.compilationId) || (e?.isCompilation && e?.url === video?.videoUrl)) : null;
      const logGames: string[] = Array.isArray(log?.games) && log.games.length ? log.games.map(nameOf).filter(Boolean) : log?.game ? [log.game] : [];
      const games: string[] = isCompilation
        ? (Array.isArray(link?.games) && link.games.length ? link.games.map(nameOf).filter(Boolean)
          : Array.isArray(video?.games) ? video.games.filter((g: any) => (g?.date ? g.date === date : logGames.includes(nameOf(g)))).map(nameOf).filter(Boolean) : [])
        : logGames;
      return { date, log, games };
    });
    const gd = gameDatesOf(base);
    // 2) 그날 편집 영상 중 몰아보기 게임에 맞는 것 (첫 번째가 아니라 점수로: 웃음참기·같은 날 다른 게임 영상 제외)
    const ytOf = (u: string) => extractYoutubeId(u) || u;
    const built = base.map(({ date, log, games }) => {
      const seen = new Set<string>();
      const edits = (Array.isArray(log?.edited) ? log.edited : []).filter((e: any) => {
        if (!e?.url || e.isCompilation || e.compilationId || e.url === video?.videoUrl || String(e.title || '').includes('몰아보기')) return false;
        const k = ytOf(e.url); if (seen.has(k)) return false; seen.add(k); return true;
      });
      const primary: any = isCompilation ? pickEdit(edits, games, log?.games || [], gd, date) : edits[0];
      const liveUrl = (Array.isArray(log?.vods) ? log.vods : []).map((v: any) => (typeof v === 'string' ? v : v?.url)).find(Boolean) || log?.vodUrl || '';
      return {
        date,
        dates: [date],
        videoId: primary ? extractYoutubeId(primary.url) || '' : '',
        href: primary?.url || liveUrl || undefined,
        title: primary?.title || (games.length ? `${games.join(', ')} 방송` : `${date} 생방송`),
        games,
        liveUrl,
        log,
        shorts: (Array.isArray(log?.shorts) ? log.shorts : []).map((x: any) => (typeof x === 'string' ? { url: x } : x)).filter((x: any) => x?.url),
      };
    });
    // 3) 한 편집 영상이 여러 방송에 걸쳐 있으면(이틀에 나눠 한 게임) 카드 하나로 합침 → 같은 영상이 두 번 나오지 않게
    const out: typeof built = [];
    const at = new Map<string, number>();
    built.forEach((r) => {
      const i = r.videoId ? at.get(r.videoId) : undefined;
      if (i === undefined) { if (r.videoId) at.set(r.videoId, out.length); out.push(r); return; }
      const m = out[i];
      m.dates.push(r.date);
      r.games.forEach((g) => { if (!m.games.includes(g)) m.games.push(g); });
      r.shorts.forEach((x: any) => { if (!m.shorts.some((y: any) => y.url === x.url)) m.shorts.push(x); });
      m.log = { ...m.log, vods: [...(m.log?.vods || []), ...(r.log?.vods || [])], shorts: [...(m.log?.shorts || []), ...(r.log?.shorts || [])] };
    });
    // 같은 영상(또는 같은 날짜 기록)이 두 번 나오지 않게 + 카드 자기 자신은 목록에서 뺌
    const seenK = new Set<string>();
    return out.filter((r) => { const k = r.videoId || r.liveUrl || r.date; if (seenK.has(k) || (onPick && r.videoId && r.videoId === ytId)) return false; seenK.add(k); return true; });
  }, [dates, logsList, video, isCompilation, onPick, ytId]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const pageRows = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  return (
    <CollectionPanel
      ariaLabel={`${video?.videoTitle || '몰아보기'} 연동 생방송`}
      thumbnail={ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : ''}
      title={video?.videoTitle || '몰아보기'}
      metaLine={isCompilation ? `몰아보기 · 게임 ${gameCount}개 · 생방송 ${dates.length}개` : `영상 연동 · 생방송 ${dates.length}개`}
      embedSrc={embedSrc(ytId)}
      playLabel="재생"
      showPublisher={false}
      listOnly={listOnly}
      fixedList={listOnly}
      onClose={onClose}
      countLabel={`${dates.length}개 생방송`}
      viewStyle={viewStyle}
      onViewStyleChange={setViewStyle}
    >
      {viewStyle === 'list' ? (
        <div className="flex flex-col gap-1.5">
          {pageRows.map((r, i) => (
            <VideoListRow
              key={r.date}
              dense
              actions={!onPick}
              onPick={onPick}
              videoId={r.videoId || (onPick ? extractYoutubeId(r.liveUrl || '') || undefined : undefined)}
              placeholder={r.date.replace(/-/g, '.')}
              title={r.title}
              href={r.href}
              // 카드 안에서는 밖의 영상 목록과 똑같이 (제목 · 업로드일) — 게임 이름 등 덧붙임 없음
              badge={onPick ? undefined : `${dayLabel(r.date)} 방송${r.games.length ? ` · ${isCompilation ? r.games[0] : `${r.games.slice(0, 3).join(', ')}${r.games.length > 3 ? ` 외 ${r.games.length - 3}개` : ''}`}` : ''}`}
              liveUrl={r.liveUrl || undefined}
              shorts={r.shorts}
            />
          ))}
        </div>
      ) : (
        // 카드 보기: 밖(홈·동영상)과 같은 영상 카드 (재생 시간·업로드일·생방일·게임 표시가 같음)
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 px-1.5">
            {pageRows.map((r) => {
              const vid = r.videoId || extractYoutubeId(r.liveUrl || '') || '';
              return (
                <VideoCard
                  key={r.date}
                  video={{
                    id: vid,
                    videoTitle: r.title,
                    videoUrl: r.href || (vid ? `https://www.youtube.com/watch?v=${vid}` : ''),
                    isLive: !r.videoId && Boolean(r.liveUrl),
                    category: '',
                    parentLog: r.log,
                    allBroadcastDates: r.dates,
                    games: (r.log?.games || []).filter((g: any) => g?.name),
                  }}
                  onPick={onPick}
                  linkedShorts={r.shorts.length ? r.shorts.map((x: any) => ({ url: x.url, title: x.title })) : undefined}
                  allLogs={allLogs}
                  onNavigateToCalendar={onNavigateToCalendar}
                />
              );
            })}
          </div>
          <Pagination currentPage={page} totalPages={totalPages} onChange={setPage} className="flex justify-center items-center gap-1 sm:gap-2 mt-5" />
        </>
      )}
      {viewStyle === 'list' && (
        <Pagination currentPage={page} totalPages={totalPages} onChange={setPage} className="flex justify-center items-center gap-1 sm:gap-2 mt-5" />
      )}
      {/* 목록 보기에서도 카드 보기와 같은 아래쪽 접기 (쇼츠 뷰어 안에서는 판 자체를 닫으므로 생략) */}
      {viewStyle === 'list' && !listOnly && (
          <div className="mt-4 -mx-1.5 sm:-mx-3 -mb-3 px-4 sm:px-6 py-3.5 bg-zinc-50/50 dark:bg-black border-t border-zinc-200/60 dark:border-zinc-800 flex justify-center">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white shadow-2xs active:scale-95 font-hanna font-pro"
            >
              <X className="w-4 h-4" />
              <span>연동 생방 목록 접기</span>
            </button>
          </div>
      )}
    </CollectionPanel>
  );
}
