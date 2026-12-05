/**
 * 방문자 수 세기: 이 기기에서 하루(한국 시간) 한 번만 서버에 '왔어요'를 보냄
 *  - 보내는 것: 처음 온 기기인지(1/0), 메인·베타, 홈 화면 앱인지 — 이름·기기 정보·주소는 안 보냄
 *  - DB 쓰기는 방문자 수만큼 (하루 수십 번)
 */
import { isBetaSite } from './channel';

const API_BASE = (import.meta.env.VITE_VERCEL_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname.endsWith('vercel.app') ? '' : 'https://uzuhama.vercel.app')
).replace(/\/+$/, '');
const DAY_KEY = 'uzuhama_visit_day_v1';
const SEEN_KEY = 'uzuhama_visit_seen_v1';

export function countVisit() {
  try {
    if (typeof window === 'undefined' || navigator.webdriver) return;
    if (/localhost|127\.0\.0\.1/.test(location.hostname)) return;
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    if (localStorage.getItem(DAY_KEY) === today) return;
    // 세기 시작 전부터 쓰던 기기(이 사이트가 남긴 다른 저장값이 있음)는 '다시 온 기기'
    const used = Object.keys(localStorage).some((k) => /^uzuhama/.test(k) && !k.startsWith('uzuhama_visit'));
    const isNew = !localStorage.getItem(SEEN_KEY) && !used;
    localStorage.setItem(DAY_KEY, today);
    if (isNew) localStorage.setItem(SEEN_KEY, today);
    const pwa = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    const body = JSON.stringify({ n: isNew ? 1 : 0, ch: isBetaSite() ? 'beta' : 'main', pwa: pwa ? 1 : 0 });
    const url = `${API_BASE}/api/health?visit=1`;
    // 첫 화면을 그린 뒤에 (화면 뜨는 걸 늦추지 않게)
    window.setTimeout(() => {
      try { if (!navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))) void fetch(url, { method: 'POST', body, keepalive: true }).catch(() => {}); } catch { /* */ }
    }, 4000);
  } catch { /* 저장소를 못 쓰는 환경이면 안 셈 */ }
}
