import { formatShortsShareText } from '../../utils/shareUtils';
import { findVideo } from './VideoCardInfo';
import { appLogs } from './AiCardExpand';
import { shortEditMap } from '../../utils/shortEdits';

/**
 * 쇼츠 공유 글: 방송 기록에서 이 쇼츠가 들어 있는 날을 찾아
 * • 방송일 / • 영상(편집본) / • 게임 / • 생방 / • 쇼츠 를 모두 채움
 */
export function shortsShareText(id: string, title: string, o: { liveUrl?: string; editUrl?: string; logs?: Record<string, any> } = {}) {
  const logs = o.logs || appLogs;
  const log: any = findVideo(id, logs)?.log;
  // 편집본: 이 쇼츠와 짝인 것 (같은 방송에 편집본이 여럿이면 제목·게임으로 고름)
  const pairUrl = o.editUrl || (log ? shortEditMap(log).get(id) : undefined);
  const edit = (log?.edited || []).find((e: any) => e?.url && e.url === pairUrl) as any;
  const live = (log?.vods || [])[0] as any;
  return formatShortsShareText({
    title,
    url: `https://youtu.be/${id}`,
    date: log?.date,
    liveUrl: o.liveUrl || (typeof live === 'string' ? live : live?.url),
    editUrl: pairUrl,
    relatedTitle: edit?.title,
  }, logs);
}
