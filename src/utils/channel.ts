import { withPreface } from '../content/siteNotices';
/**
 * 베타 / 메인 나누기
 *  - 베타: uzuhama.vercel.app(·미리보기 주소) · uzuhama-beta.web.app / 메인: 그 밖 (uzuhama.web.app · 로컬 테스트)
 *  - 주소 뒤 ?channel=beta / ?channel=main 으로 미리 볼 수 있음
 *  - 패치노트 채널: channel 이 적혀 있으면 그대로 · 없으면 자동 패치(+빌드 번호)는 베타만, 관리자가 낸 버전(1.3.0)은 둘 다
 *    → 베타에서 1.3.0+01, +02 … 쌓이다가 관리자가 1.4.0 을 내면 베타·메인 모두 1.4.0 → 베타는 다시 1.4.0+01 …
 *    → 메인만의 급한 수정은 관리자가 '메인만'으로 (예: 1.4.1)
 */
export type Channel = 'beta' | 'main' | 'both';
export const isBetaSite = (): boolean => {
  if (typeof location === 'undefined') return false;
  try {
    const q = new URLSearchParams(location.search).get('channel');
    if (q === 'main' || q === 'beta') sessionStorage.setItem('uzuhama_channel', q);
    const f = q || sessionStorage.getItem('uzuhama_channel');
    if (f === 'main') return false; if (f === 'beta') return true;
  } catch { /* */ }
  const h = location.hostname;
  return h.endsWith('.vercel.app') || h.startsWith('uzuhama-beta') ;
};
export function noteChannel(n: any): Channel {
  const c = String(n?.channel || '');
  if (c === 'beta' || c === 'main' || c === 'both') return c;
  if (n?.auto || /^auto-/.test(String(n?.id || '')) || /\+\d+$/.test(String(n?.version || ''))) return 'beta';
  return 'both';
}
/** 이 사이트(베타·메인)에 보일 글인가 */
export const onThisSite = (n: any) => { const c = noteChannel(n); return c === 'both' || (c === 'beta') === isBetaSite(); };
/** 1.3.0+1 → 1.3.0+01 (빌드 번호는 두 자리) */
export const padBuild = (v: string) => String(v || '').replace(/\+(\d)$/, '+0$1');

/** 베타 사이트에만: 공지 맨 앞에 '베타 프로그램 시작' 안내 (관리자가 따로 안 써도 자동) */
export const BETA_NOTICE = {
  id: 'beta-program-start',
  title: '베타 프로그램을 시작했어요',
  prefix: '[베타]',
  content: '우주하마 방송 예측 **베타**에 오신 걸 환영해요!\n\n- 새 기능을 정식 버전(uzuhama.web.app)보다 먼저 써 볼 수 있어요.\n- 아직 다듬는 중이라 화면이 멈추거나 숫자가 잠깐 틀릴 수 있고, 기능이 예고 없이 바뀔 수 있어요.\n- 설정·재생목록·시청 기록은 정식 버전과 따로 저장돼요. 알림을 켜면 정식 버전 알림과 따로 와요.\n- 이상한 점은 위쪽 **의견 보내기** 버튼으로 알려 주세요. 바뀐 점은 패치노트에서 볼 수 있어요.',
  type: 'small' as const,
  date: '2026-11-29',
  active: true,
  pinned: true,
  dismissMode: 'permanent' as const,
  links: [{ title: '베타 패치노트 보기', url: '/patch' }],
};
/**
 * 업데이트 안내: 관리자가 낸 버전 패치노트(1.3.1 처럼 +가 없는 것)는, 이 기기가 그 버전을 처음 본 때부터 1일 동안 공지로 보여 줌
 * (기기마다 따로 · 패치노트 목록은 앱 버전 계산이 저장해 두는 캐시를 읽음 · X로 닫으면 그 기기에선 끝)
 */
const UPDATE_DAYS = 1;
function updateNotice(): any | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const notes = JSON.parse(localStorage.getItem('uzuhama_patch_notes_v3') || '[]');
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const cmp = (x: string, y: string) => x.localeCompare(y, undefined, { numeric: true });
    const n = (Array.isArray(notes) ? notes : [])
      .filter((x: any) => x && x.category !== 'dev' && /^\d+(\.\d+)+$/.test(String(x.version || '')) && x.version !== '0.0.0' && onThisSite(x) && (!x.date || x.date <= today))
      .sort((a: any, b: any) => cmp(String(b.version), String(a.version)))[0];
    if (!n) return null;
    const key = `uzuhama_update_seen_${n.version}`;
    let first = Number(localStorage.getItem(key) || 0);
    if (!first) { first = Date.now(); localStorage.setItem(key, String(first)); }
    if (Date.now() - first > UPDATE_DAYS * 86400000) return null;
    const pts = (Array.isArray(n.highlights) ? n.highlights : []).slice(0, 5).map((h: string) => `- ${h}`).join('\n');
    return {
      id: `auto-patch-${n.version}`, title: `v${n.version} 업데이트`, prefix: '[업데이트]', type: 'small', date: n.date || today, active: true, dismissMode: 'permanent',
      content: `새 버전이 나왔어요.${pts ? `\n\n${pts}` : ''}`,
      links: [{ title: '패치노트 보기', url: `/patch-v${n.version}` }],
    };
  } catch { return null; }
}
/** 정식 사이트에서 서버가 만든 업데이트 공지(auto-patch-1.3.1)는 '+' 없는 버전만, 이 기기가 처음 본 때부터 1일 동안 (베타와 같은 내용) */
export function mainUpdateNoticeVisible(id: string): boolean {
  const m = /^auto-patch-(\d+(?:\.\d+)+)$/.exec(String(id || ''));
  if (!m || typeof localStorage === 'undefined') return false;
  try {
    const key = `uzuhama_update_seen_${m[1]}`;
    let first = Number(localStorage.getItem(key) || 0);
    if (!first) { first = Date.now(); localStorage.setItem(key, String(first)); }
    return Date.now() - first <= UPDATE_DAYS * 86400000;
  } catch { return false; }
}
export function withBetaNotice<T extends { id?: string }>(list: T[] | undefined, system?: any): T[] {
  let l = (list || []).map((n: any) => withPreface(n, system)) as T[];
  const up = updateNotice();
  if (up && !l.some((n) => n?.id === up.id)) l = [up as unknown as T, ...l];
  if (!isBetaSite() || l.some((n) => n?.id === BETA_NOTICE.id)) return l;
  return [BETA_NOTICE as unknown as T, ...l];
}

/** 공개 주소 (Vercel 주소는 운영자 전용이라 밖으로 내보내지 않음) */
export const publicOrigin = () => (isBetaSite() ? 'https://uzuhama-beta.web.app' : 'https://uzuhama.web.app');
/** 영상 공유 링크: 빌드 때 만든 영상별 미리보기 쪽(/v/영상ID · 제목·썸네일 카드) → 열면 그 영상 */
export const shareLink = (kind: 'short' | 'video' | string, id: string) =>
  `${publicOrigin()}/${kind === 'short' ? 's' : 'v'}/${id}`;
