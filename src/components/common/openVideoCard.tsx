import { openAiCard, appLogs, type CardOpts } from './AiCardExpand';
import { getVideo } from '../../utils/videoRegistry';
import { CompilationDetail } from './LazyCompilationDetail';

const ytId = (u: string) => (String(u || '').match(/(?:youtu\.be\/|v=|\/live\/|\/embed\/|\/shorts\/)([\w-]{11})/) || [])[1] || '';

/**
 * 영상 id 만 알 때 검색 탭과 똑같이 펼치기 (시청 기록 등)
 *  - 몰아보기·여러 생방송이 연결된 영상: 아래에 들어 있는 방송 목록까지 (검색 탭 몰아보기와 같음)
 *  - 그 밖: 보통 카드 펼치기
 */
export function openVideoCard(id: string, title: string, el: Element | null, sub?: string, opts: CardOpts = {}) {
  // 검색 탭이 이미 합쳐 둔 정보(몰아보기 = 모든 방송·게임)가 있으면 그걸 그대로 → 검색 탭 카드와 똑같이
  const canon = getVideo(id);
  if (canon && (canon.isCompilation || (canon.allBroadcastDates?.length || 0) > 1)) {
    const dates: string[] = [...new Set<string>((canon.allBroadcastDates || []).filter(Boolean))];
    const isComp = Boolean(canon.isCompilation);
    openAiCard(id, canon.videoTitle || title, el, isComp ? `몰아보기 · ${canon.games?.length || dates.length}개 게임` : `영상 연동 · 생방송 ${dates.length}개`, {
      ...opts, compilation: isComp,
      extra: (close, pick) => <CompilationDetail video={canon} allLogs={appLogs} onClose={close} listOnly onPick={pick} />,
    });
    return;
  }
  const logs: any[] = Object.values(appLogs || {});
  let log: any = null; let it: any = null;
  // 같은 영상이 여러 기록에 들어 있으면(몰아보기) 정보가 가장 많은 것 (게임·생방송 목록이 온전한 것)
  const size = (x: any) => (x?.games?.length || 0) + (x?.allBroadcastDates?.length || 0);
  for (const l of logs) {
    const e = (l?.edited || []).find((x: any) => ytId(x?.url) === id);
    if (e && (!it || size(e) > size(it))) { log = l; it = e; }
  }
  const dates: string[] = it ? [...new Set<string>((Array.isArray(it.allBroadcastDates) && it.allBroadcastDates.length ? it.allBroadcastDates : [log?.date]).filter(Boolean))] : [];
  const isComp = Boolean(it?.isCompilation || it?.compilationId);
  if (it && (isComp || dates.length > 1)) {
    // 몰아보기: 들어 있는 모든 방송의 게임을 합침 (검색 탭과 같게 · 한 기록의 게임만 보면 '1개 게임'으로 나왔음)
    const games: any[] = []; const seenG = new Set<string>();
    const addG = (g: any) => { const name = String(typeof g === 'string' ? g : g?.name || '').trim(); if (!name || seenG.has(name.toLowerCase())) return; seenG.add(name.toLowerCase()); games.push(typeof g === 'string' ? { name } : g); };
    (it.games || []).forEach(addG);
    if (isComp) for (const l of logs) for (const e of (l?.edited || [])) {
      if (e && (ytId(e.url) === id || (it.compilationId && e.compilationId === it.compilationId))) {
        (e.games || []).forEach(addG);
        if (l?.date && !dates.includes(l.date)) dates.push(l.date);
      }
    }
    const video = { id, videoUrl: it.url, videoTitle: it.title || title, isCompilation: isComp, compilationId: it.compilationId, games, allBroadcastDates: dates, parentLog: log };
    openAiCard(id, it.title || title, el, isComp ? `몰아보기 · ${video.games.length || dates.length}개 게임` : `영상 연동 · 생방송 ${dates.length}개`, {
      ...opts, compilation: isComp,
      extra: (close, pick) => <CompilationDetail video={video} allLogs={appLogs} onClose={close} listOnly onPick={pick} />,
    });
    return;
  }
  openAiCard(id, title, el, sub, opts);
}
