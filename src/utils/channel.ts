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
