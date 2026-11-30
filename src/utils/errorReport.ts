import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { checkSubmit, noteSubmit, visitorId } from './submitGuard';

/**
 * 방문자 화면에서 난 오류를 조용히 기록 (관리자 > 시스템 > 자동화 '사이트 오류'에서 봄)
 * - 같은 오류는 기기마다 하루 한 번, 10분에 3번까지
 * - 브라우저 확장 프로그램·네트워크 끊김·광고 차단 등 사이트와 상관없는 건 버림
 * - 개인정보는 보내지 않음 (오류 문구, 화면 경로, 브라우저 종류만)
 */
const IGNORE = /ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|Non-Error promise rejection|Load failed|Failed to fetch|NetworkError|The operation was aborted|AbortError|cancelled|QuotaExceeded|play\(\) request was interrupted/i;
const VERSION_RE = /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module|Expected a JavaScript.*MIME type/i;
/** 새 버전 배포 직후: 옛 화면이 지워진 코드 파일을 찾다 실패하면 새로 고침 (30초에 한 번까지 · 예전엔 한 세션에 한 번뿐이라 두 번째 배포 땐 그대로 멈췄음) */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem('uzuhama_chunk_reload') || 0);
    if (Date.now() - last < 30000) return false;
    sessionStorage.setItem('uzuhama_chunk_reload', String(Date.now()));
  } catch { /* */ }
  window.location.reload();
  return true;
}

/** 진단 첨부용: 최근 오류 (기기 안에만, 보내지 않음) */
const recent: { at: string; msg: string; path: string }[] = [];
export const recentErrors = () => recent.slice();

function send(message: string, stack = '') {
  const msg = String(message || '').slice(0, 300);
  if (msg) { recent.unshift({ at: new Date().toISOString(), msg, path: window.location.pathname }); recent.length = Math.min(recent.length, 20); }
  if (!msg || IGNORE.test(msg) || IGNORE.test(stack)) return;
  // 새 버전 배포 직후 옛 화면에서 나는 오류는 새로 고치면 해결 → 한 번만 새로 고침
  if (VERSION_RE.test(msg)) {
    if (reloadForNewVersion()) return;
  }
  const key = msg.slice(0, 120);
  if (checkSubmit('error', key)) return;
  noteSubmit('error', key);
  addDoc(collection(db, 'feedbacks'), {
    type: 'client_error',
    vid: visitorId(),
    title: `[오류] ${msg.slice(0, 80)}`,
    content: msg,
    stack: String(stack || '').split('\n').slice(0, 6).join('\n').slice(0, 800),
    path: `${window.location.pathname}${window.location.hash || ''}`.slice(0, 100),
    ua: navigator.userAgent.slice(0, 200),
    standalone: window.matchMedia?.('(display-mode: standalone)').matches || false,
    build: (import.meta as any).env?.VITE_BUILD_ID || null,
    createdAt: serverTimestamp(),
  }).catch(() => { /* 기록 실패는 무시 */ });
}

export function installErrorReporting() {
  if (typeof window === 'undefined' || (window as any).__uzuhamaErr) return;
  (window as any).__uzuhamaErr = true;
  const local = /localhost|127\.0\.0\.1/.test(window.location.hostname);
  if (local) {
    window.addEventListener('error', (e) => { recent.unshift({ at: new Date().toISOString(), msg: String(e.message || ''), path: window.location.pathname }); recent.length = Math.min(recent.length, 20); });
    return;
  }
  window.addEventListener('error', (e) => send(e.message || String(e.error || ''), e.error?.stack || `${e.filename || ''}:${e.lineno || ''}`));
  window.addEventListener('unhandledrejection', (e) => { const r: any = e.reason; send(r?.message || String(r || ''), r?.stack || ''); });
}
/** 화면이 통째로 깨졌을 때(ErrorBoundary) */
export const reportError = (err: any) => send(err?.message || String(err || ''), err?.stack || '');
