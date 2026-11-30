import { onSnapshot, type DocumentReference, type DocumentSnapshot, type FirestoreError } from 'firebase/firestore';

/**
 * 문서 실시간 구독 — 다만 화면을 3분 넘게 안 보고 있으면(다른 탭·앱으로 감) 잠시 끊고, 돌아오면 다시 붙음
 *  열어만 두고 안 보는 기기에도 문서가 바뀔 때마다 읽기가 나가서, 보는 사람이 많아질수록 DB 사용량이 늘던 것
 *  (다시 붙을 때 바뀐 게 없으면 SDK 가 저장해 둔 것을 써서 읽기가 거의 안 나감)
 */
export function liveDoc(
  ref: DocumentReference,
  next: (snap: DocumentSnapshot) => void,
  error?: (e: FirestoreError) => void,
  idleMs = 3 * 60000,
): () => void {
  let unsub: null | (() => void) = null;
  let timer = 0;
  const on = () => { if (!unsub) unsub = onSnapshot(ref, next, (e) => error?.(e)); };
  const off = () => { if (unsub) { unsub(); unsub = null; } };
  const vis = () => {
    window.clearTimeout(timer);
    if (document.hidden) timer = window.setTimeout(off, idleMs);
    else on();
  };
  on();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', vis);
  return () => { window.clearTimeout(timer); off(); document.removeEventListener('visibilitychange', vis); };
}
