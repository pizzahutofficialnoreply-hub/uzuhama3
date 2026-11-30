import { liveDoc } from '../utils/liveDoc';
import { fixGameName } from '../utils/compilationPick';
import { noteDbError, noteDbOk } from '../utils/dbHealth';
import { undoToast } from '../utils/ui';
import { noteReads } from '../utils/readStats';
import { setHeldVideos } from '../utils/held';
import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc,
  deleteDoc,
  deleteField,
  query, 
  orderBy,
  where,
  documentId,
  writeBatch,
  onSnapshot
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { overlayMonthDocs } from '../utils/archiveOverlay';
import { kvGet, kvSet } from '../utils/kv';
import { BroadcastLog, DailyStat, TimeStat, DurationStat, MonthlyStat, AppData, PatternGuide, SystemConfig, GameItem, LinkItem } from '../types';
import { dailyStats as defaultDaily, timeStats as defaultTime, durationStats as defaultDuration, monthlyStats as defaultMonthly, patternGuides as defaultGuides } from '../data';
import { markChanged, changesSeen, setChangesSeen, readChangesSince } from '../utils/changeLog';

// 되돌리기 실행 중에는 또 '되돌리기' 알림을 띄우지 않음
let undoing = false;
async function runUndo(fn: () => Promise<unknown>) { undoing = true; try { await fn(); } finally { undoing = false; } }

// Vercel 서버 API를 통한 관리자 Firestore 데이터 편집 (보안 및 무결성 강화)
async function executeAdminMutation(action: string, payload: any): Promise<boolean> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return false;

    const isVercel = typeof window !== 'undefined' && (
      window.location.hostname.endsWith('vercel.app') ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.port === '3000'
    );
    const mutateUrl = isVercel ? '/api/admin/mutate' : 'https://uzuhama.vercel.app/api/admin/mutate';

    const res = await fetch(mutateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ action, ...payload })
    });

    if (res.ok) {
      return true;
    }
    const errJson = await res.json().catch(() => ({}));
    console.warn('[Admin Mutate Warning]', errJson);
    // 서버가 거절한 경우(인증·검사 실패 등)는 조용히 넘어가지 않고 이유를 알림
    // (예전에는 기기에서 직접 쓰기로 넘어갔다가 권한이 없어 저장이 안 된 채 끝났음)
    if (res.status !== 404 && res.status !== 405) {
      throw Object.assign(new Error(String(errJson?.error || errJson?.message || `서버 오류 ${res.status}`)), { server: true });
    }
    return false;
  } catch (e: any) {
    if (e?.server) throw e;
    console.debug('[Admin Mutate Network Error, falling back]:', e);
    return false;
  }
}

// Firestore does not allow `undefined` field values. This recursively purges undefined values
// while preserving Firestore special FieldValues (such as deleteField()).
export const cleanFirestoreData = (data: any): any => {
  if (data === undefined) return undefined;
  if (data === null) return null;
  // If it's a Firestore FieldValue (like deleteField(), serverTimestamp()), preserve it
  if (
    typeof data === 'object' &&
    data !== null &&
    ((data as any)._methodName || (data.constructor && data.constructor.name !== 'Object' && data.constructor.name !== 'Array'))
  ) {
    return data;
  }
  if (Array.isArray(data)) {
    return data
      .map(item => cleanFirestoreData(item))
      .filter(item => item !== undefined);
  }
  if (typeof data === 'object' && data !== null) {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        const cleanedVal = cleanFirestoreData(value);
        if (cleanedVal !== undefined) {
          cleaned[key] = cleanedVal;
        }
      }
    }
    return cleaned;
  }
  return data;
};

// 과거 아카이브(/data/historical_logs.json 또는 /archive-logs.json) 캐싱 및 로드 함수
let historicalCache: Record<string, BroadcastLog> | null = null;
async function loadHistoricalLogs(): Promise<Record<string, BroadcastLog>> {
  if (historicalCache) return historicalCache;
  try {
    let res = await fetch('/data/historical_logs.json');
    if (!res.ok) {
      res = await fetch('/archive-logs.json');
    }
    if (!res.ok) return {};
    const data = await res.json();
    const map: Record<string, BroadcastLog> = {};
    const processLog = (log: any, idKey?: string) => {
      if (!log || typeof log !== 'object') return;
      const id = log.id || idKey;
      if (!id) return;
      if (Array.isArray(log.games)) {
        log.games = log.games.map((g: any) => ({
          name: typeof g === 'string' ? g : (g.name || g.game || ''),
          link: typeof g === 'string' ? '' : (g.link || g.url || g.gameUrl || g.steamUrl || log.gameLink || log.gameUrl || ''),
          category: typeof g === 'string' ? '' : (g.category || log.category || '')
        }));
      }
      map[id] = log as BroadcastLog;
    };

    if (Array.isArray(data)) {
      data.forEach(log => processLog(log));
    } else if (data && typeof data === 'object') {
      Object.entries(data).forEach(([key, val]) => {
        processLog(val, key);
      });
    }
    historicalCache = map;
    return map;
  } catch (err) { noteDbError(err);
    console.warn('과거 데이터(/data/historical_logs.json) 로드 실패:', err);
    return {};
  }
}



// ─────────────────────────────────────────────────────────────
// 아카이브(JSON) 덮어쓰기 규칙
//  - 관리자가 JSON 기록을 수정하면 Firestore logs_by_month 에 "바뀐 필드만" 저장 (_patch: true)
//  - 사이트는 JSON 을 원본으로 불러온 뒤 수정분을 덮어씀
//  - 예전 버전이 저장한 전체 사본(_patch 없음)은 추가된 영상·몰아보기·쇼츠·게임 링크만 합치고
//    옛 형식 카테고리 등은 무시 (JSON 이 더 정확함)
// ─────────────────────────────────────────────────────────────
const PATCH_META_KEYS = new Set(['id', 'date', '_patch', '_updatedAt']);

const sameJson = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const normalizeGameLinks = (log: any) =>
  Array.isArray(log?.games)
    ? log.games.map((g: any) => ({ ...g, link: g?.link || g?.url || g?.gameUrl || g?.steamUrl || log.gameLink || '' }))
    : log?.games;



/**
 * 관리자 일괄 수정 전에: 서버에서 그 달 문서를 지금 바로 다시 읽어 최신 기록을 만듦
 * (화면에 들고 있던 기록이 오래됐으면 — 다른 기기·창에서 고친 것, 오래 열어 둔 화면 — 그걸로 덮어써서
 *  몰아보기·여러 날 생방 연결·쇼츠가 사라지는 일이 있어서. 달마다 읽기 1번)
 */
export async function loadFreshLogs(months: string[], ids: string[] = [], onProgress?: (done: number, total: number) => void): Promise<Record<string, BroadcastLog>> {
  const historical = await loadHistoricalLogs();
  if (!Object.keys(historical).length) throw new Error('과거 기록(JSON)을 못 불러왔어요');
  // 날짜를 옮긴 아카이브 기록은 원래 날짜의 달 문서에 저장돼 있어서 그 달도 읽음
  const idSet = new Set(ids);
  const ms = [...new Set([...months, ...ids.map((id) => String((historical as any)[id]?.date || '').slice(0, 7))].filter((m) => /^\d{4}-\d\d$/.test(m)))];
  const docs: any[] = [];
  // 10개씩 동시에 (휴대폰에서 백 개 넘게 차례로 읽으면 오래 걸려 멈춘 것처럼 보임)
  for (let i = 0; i < ms.length; i += 10) {
    const snaps = await Promise.all(ms.slice(i, i + 10).map((m) => getDoc(doc(db, 'logs_by_month', m))));
    snaps.forEach((snap) => { if (snap.exists()) docs.push(snap.data()); });
    onProgress?.(Math.min(i + 10, ms.length), ms.length);
  }
  noteReads('logs_by_month(관리자 새로 읽기)', Math.max(1, ms.length));
  const merged = overlayMonthDocs(historical, docs) as Record<string, BroadcastLog>;
  const out: Record<string, BroadcastLog> = {};
  Object.entries(merged).forEach(([id, l]) => { if (idSet.has(id) || (l?.date && ms.includes(String(l.date).slice(0, 7)))) out[id] = JSON.parse(JSON.stringify(l)); });
  return out;
}

/** 관리자가 아카이브 기록을 저장할 때 JSON 원본과 다른 필드만 추린 수정분 생성 (원본이 없으면 null) */
export async function buildArchivePatch(log: BroadcastLog): Promise<any | null> {
  const historical = await loadHistoricalLogs();
  const base = historical[log.id] || Object.values(historical).find((l) => l.date === log.date);
  if (!base) return null;
  const patch: any = { id: base.id, date: base.date, _patch: true, _updatedAt: new Date().toISOString() };
  if (log.date && log.date !== base.date) patch._date = log.date;
  const keys = new Set([...Object.keys(base), ...Object.keys(log)]);
  keys.forEach((k) => {
    if (PATCH_META_KEYS.has(k)) return;
    const next = (log as any)[k];
    const prev = (base as any)[k];
    if (sameJson(next, prev)) return;
    patch[k] = next === undefined ? null : next;
  });
  return patch;
}

const CONFIG_CACHE_KEY = 'uzuhama_config_cache_v1';

export function useFirebaseData() {
  const [data, setData] = useState<AppData | null>(null);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  // 서버에서 막 받은 설정인지 (기기에 저장해 둔 옛 설정으로 화면을 먼저 띄웠다가 점검 화면이 뒤늦게 덮이는 걸 막으려고)
  const [systemFresh, setSystemFresh] = useState(false);
  // 서버에서 실제로 받았는지 (시간이 지나 기다림만 끝난 것과 구분)
  const [systemLive, setSystemLive] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSystemFresh(true), 1500); return () => window.clearTimeout(t); }, []);
  // 실시간 설정이 6초 안에 안 오면 서버에 DB 상태를 한 번 물어봄 → 하루 한도가 다 찼으면 자동 점검 화면
  //  (브라우저 SDK 는 한도 초과를 오류로 안 알려 주고 조용히 다시 시도만 함)
  const liveRef = useRef(false);
  useEffect(() => { liveRef.current = systemLive; }, [systemLive]);
  useEffect(() => {
    const ping = () => {
      if (liveRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      const base = typeof window !== 'undefined' && /vercel\.app$/.test(window.location.hostname) ? '' : 'https://uzuhama.vercel.app';
      fetch(`${base}/api/health?dbping=1`).then((r) => r.json()).then((j) => { if (j?.down && !liveRef.current) noteDbError({ code: 'resource-exhausted' }, true); }).catch(() => {});
    };
    const t = window.setTimeout(ping, 6000);
    return () => window.clearTimeout(t);
  }, []);
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(15);
  const [loadingStatusText, setLoadingStatusText] = useState('불러오는 중');
  const [isFirstRun, setIsFirstRun] = useState(false);
  
  const isFirstLiveCheckRef = useRef(true);
  const prevStatusRef = useRef<string | null>(null);

  const updateCache = (newLogs: Record<string, BroadcastLog>) => {
    localStorage.setItem('uzuhama_logs_cache_v4', JSON.stringify(newLogs));
    localStorage.setItem('uzuhama_logs_time_v2', Date.now().toString());
  };

  const lastFetchTimeRef = useRef<number>(0);
  const MONTH_DOCS_KEY = 'logs_by_month_v1';
  // 전체 다시 받기는 하루에 한 번 (그 사이엔 바뀐 달만)
  const FULL_RESYNC_MS = 24 * 3600 * 1000; // 서버 묶음으로 받아서 DB 읽기는 거의 없음
  const COMPILATIONS_CACHE_KEY = 'uzuhama_fs_compilations_v1';

  // 핵심 일지 데이터 호출 함수: 과거 아카이브(JSON) + Firestore 최신 데이터(logs, logs_by_month, compilations) 통합 병합
  const fetchLatestLogs = useCallback(async (force: boolean = false) => {
    const now = Date.now();
    // 강제 새로고침이 아니고, 최근 45초 이내에 이미 최신 데이터를 불러왔다면 중복 요청 방지
    if (!force && lastFetchTimeRef.current > 0 && now - lastFetchTimeRef.current < 45000) {
      return;
    }

    try {
      // 1. 과거 아카이브 JSON 로드 (2016~2025)
      const historicalLogs = await loadHistoricalLogs();
      const logsMap: Record<string, BroadcastLog> = { ...historicalLogs };

      // 2. Firestore logs_by_month → JSON 위에 덮어쓰기
      //    읽기 절약: 월별 문서 사본을 기기(IndexedDB)에 두고, 그 뒤에 바뀐 문서(updatedAt 이 더 나중)만 읽음
      //    → 바뀐 게 없으면 읽기 1회. 사본이 없거나 하루가 지나면 전체를 한 번 읽음 (지워진 문서 정리)
      let cachedMerged: Record<string, BroadcastLog> | null = null;
      try { cachedMerged = JSON.parse(localStorage.getItem('uzuhama_logs_cache_v4') || 'null'); } catch {}
      let overlayFailed = false;
      let snapComps: { docId: string; comp: any }[] | null = null;
      let doFull = false;
      let monthChanged = false;
      // 과거 아카이브를 못 불러왔으면(네트워크 등) 덮어쓰지 않고 저장해 둔 결과를 씀
      const histOk = Object.keys(historicalLogs).length > 0;
      try {
        const saved = (await kvGet<{ docs: Record<string, any>; syncAt: string; fullAt: number }>(MONTH_DOCS_KEY)) || null;
        doFull = !saved || !saved.docs || now - (saved.fullAt || 0) > FULL_RESYNC_MS;
        let docs: Record<string, any> = doFull ? {} : { ...saved!.docs };
        let syncAt = doFull ? '' : saved!.syncAt || '';
        // 전체 받기: 먼저 서버 묶음(CDN, DB 읽기 0)으로 → 그 뒤 바뀐 달만 DB 에서 (보통 0~1개)
        let snapOk = false;
        if (doFull || !syncAt) {
          try {
            const base = typeof window !== 'undefined' && /vercel\.app$/.test(window.location.hostname) ? '' : 'https://uzuhama.vercel.app';
            // 먼저 빌드 때 만든 정적 파일(DB 읽기 0) → 없으면 서버 묶음
            // 지금 사이트에 같이 배포된 파일부터 (web.app 등에서도 Vercel 을 안 거치게)
            const okJson = (x: any) => x?.ok && /json/.test(x.headers.get('content-type') || '');
            let r = await fetch('/data/snapshot_logs.json').catch(() => null as any);
            if (!okJson(r) && base) r = await fetch(`${base}/data/snapshot_logs.json`).catch(() => null as any);
            if (!r?.ok || !/json/.test(r.headers.get('content-type') || '')) r = await fetch(`${base}/api/health?snapshot=logs`);
            if (r.ok) {
              const snap = await r.json();
              if (Array.isArray(snap?.months) && snap.months.length) {
                docs = {};
                syncAt = '';
                for (const { id, ...v } of snap.months) {
                  docs[id] = v;
                  if (typeof v?.updatedAt === 'string' && v.updatedAt > syncAt) syncAt = v.updatedAt;
                }
                if (Array.isArray(snap.comps)) snapComps = snap.comps;
                snapOk = true;
              }
            }
          } catch { /* 안 되면 예전처럼 DB 에서 */ }
        }
        const snaps = !snapOk && (doFull || !syncAt)
          ? await getDocs(collection(db, 'logs_by_month'))
          : await getDocs(query(collection(db, 'logs_by_month'), where('updatedAt', '>', syncAt)));
        noteReads(!snapOk && (doFull || !syncAt) ? 'logs_by_month(전체)' : 'logs_by_month(바뀐 달)', Math.max(1, snaps.size));
        monthChanged = snaps.size > 0 || snapOk;
        snaps.forEach((d) => {
          const v: any = d.data();
          docs[d.id] = v;
          if (typeof v?.updatedAt === 'string' && v.updatedAt > syncAt) syncAt = v.updatedAt;
        });
        if (!histOk) throw new Error('과거 아카이브를 못 불러옴');
        Object.assign(logsMap, overlayMonthDocs(historicalLogs, Object.values(docs)));
        kvSet(MONTH_DOCS_KEY, { docs, syncAt, fullAt: doFull ? now : saved!.fullAt });
      } catch (e: any) {
        console.warn('logs_by_month 조회 경고:', e?.message);
        overlayFailed = true;
        if (cachedMerged && Object.keys(cachedMerged).length) Object.assign(logsMap, cachedMerged);
      }

      // 3-1. 수정 기록: 마지막으로 본 뒤 관리자가 바꾼 문서 경로만 읽고, 그 문서만 다시 받음
      //      (몰아보기·설정을 주기적으로 통째로 다시 읽지 않음. 기록이 너무 많으면 몰아보기만 한 번 전체로)
      const changedComps: { id: string; op: 'set' | 'delete' }[] = [];
      let compsFull = false;
      try {
        const seen = changesSeen();
        if (!seen) setChangesSeen(new Date().toISOString());
        else {
          const r = await readChangesSince(seen);
          noteReads('changes(수정 기록)', Math.max(1, r.count));
          compsFull = r.full;
          for (const c of r.changes) {
            const [col, id] = c.path.split('/');
            if (col === 'compilations' && id) changedComps.push({ id, op: c.op });
            else if (col === 'config' && id && id !== 'system') {
              const field = ({ dailyStats: 'stats', timeStats: 'time', patternGuides: 'guides', videoStats: 'video' } as Record<string, string>)[id];
              if (!field) continue;
              const snap = await getDoc(doc(db, 'config', id));
              noteReads(`config/${id}(바뀜)`, 1);
              const v = snap.data();
              try { const k = 'uzuhama_cfg_docs_v1'; const cfg = JSON.parse(localStorage.getItem(k) || 'null'); if (cfg) { cfg[field] = v; localStorage.setItem(k, JSON.stringify(cfg)); } } catch { /* */ }
              const appKey = ({ stats: 'dailyStats', time: 'timeStats', guides: 'patternGuides', video: 'videoStats' } as Record<string, string>)[field];
              if (v) setData((prev) => (prev ? { ...prev, [appKey]: v } : prev));
            }
          }
          if (r.latest > seen) setChangesSeen(r.latest);
        }
      } catch (e) { noteDbError(e); compsFull = false; }

      // 4. Firestore compilations (몰아보기) 컬렉션 조회:
      // 과거 기록 JSON이 수정되거나 교체되더라도 등록된 몰아보기와 선택된 게임 목록이 사라지지 않고 100% 영구 보존되도록 병합
      try {
        // 몰아보기 원본은 compilations 컬렉션 (서버 규칙이 공개 읽기를 막고 있으면 건너뜀:
        // 아카이브 날짜의 몰아보기는 위 logs_by_month 덮어쓰기로 이미 반영됨)
        const compSources: { docId: string; comp: any }[] = [];
        try {
          let cachedComps: { docId: string; comp: any }[] | null = null;
          // 몰아보기 원본: 기록이 바뀌어도 매번 다시 읽지 않고 하루에 한 번 (몰아보기 날짜는 위 월 문서에도 반영됨)
          if (!doFull) {
            try {
              const c = JSON.parse(localStorage.getItem(COMPILATIONS_CACHE_KEY) || 'null');
              const at = Number(localStorage.getItem(COMPILATIONS_CACHE_KEY + '_at') || 0);
              // 저장해 둔 몰아보기를 계속 씀 (바뀐 건 아래 수정 기록으로 그 문서만 고침) · 일주일에 한 번만 전체 확인
              if (Array.isArray(c) && at && !compsFull && Date.now() - at < 7 * 86400000) cachedComps = c;
            } catch {}
          }
          if (Array.isArray(snapComps)) {
            // 서버 묶음에 같이 온 몰아보기 (DB 읽기 0)
            compSources.push(...snapComps);
            try { localStorage.setItem(COMPILATIONS_CACHE_KEY, JSON.stringify(snapComps)); localStorage.setItem(COMPILATIONS_CACHE_KEY + '_at', String(Date.now())); } catch {}
          } else if (Array.isArray(cachedComps)) {
            // 수정 기록에 적힌 몰아보기만 다시 읽어 바꿔 끼움
            if (changedComps.length) {
              const byId = new Map(cachedComps.map((x) => [x.docId, x] as const));
              for (const ch of changedComps) {
                if (ch.op === 'delete') { byId.delete(ch.id); continue; }
                try {
                  const sn = await getDoc(doc(db, 'compilations', ch.id));
                  noteReads('compilations(바뀐 것)', 1);
                  if (sn.exists()) byId.set(ch.id, { docId: ch.id, comp: sn.data() }); else byId.delete(ch.id);
                } catch (e) { noteDbError(e); }
              }
              cachedComps = [...byId.values()];
              try { localStorage.setItem(COMPILATIONS_CACHE_KEY, JSON.stringify(cachedComps)); } catch {}
            }
            compSources.push(...cachedComps);
          } else {
            // 서버 묶음(CDN)에서 먼저 (DB 읽기 0) → 안 되면 DB
            try {
              const base = typeof window !== 'undefined' && /vercel\.app$/.test(window.location.hostname) ? '' : 'https://uzuhama.vercel.app';
              const okJson = (x: any) => x?.ok && /json/.test(x.headers.get('content-type') || '');
              let r = await fetch('/data/snapshot_logs.json').catch(() => null as any);
              if (!okJson(r) && base) r = await fetch(`${base}/data/snapshot_logs.json`).catch(() => null as any);
              if (!okJson(r)) r = await fetch(`${base}/api/health?snapshot=logs`);
              const j = r.ok ? await r.json() : null;
              if (Array.isArray(j?.comps) && j.comps.length) cachedComps = j.comps;
            } catch { /* */ }
          }
          if (compSources.length) { /* 위에서 넣음 */ } else if (Array.isArray(cachedComps) && !Array.isArray(snapComps)) {
            compSources.push(...cachedComps);
            try { localStorage.setItem(COMPILATIONS_CACHE_KEY, JSON.stringify(cachedComps)); localStorage.setItem(COMPILATIONS_CACHE_KEY + '_at', String(Date.now())); } catch {}
          } else if (!compSources.length) {
            const compSnaps = await getDocs(collection(db, 'compilations'));
            noteReads('compilations', Math.max(1, compSnaps.size));
            compSnaps.forEach((d) => compSources.push({ docId: d.id, comp: d.data() }));
            try { localStorage.setItem(COMPILATIONS_CACHE_KEY, JSON.stringify(compSources)); localStorage.setItem(COMPILATIONS_CACHE_KEY + '_at', String(Date.now())); } catch {}
          }
        } catch (permErr: any) {
          console.debug('compilations 직접 조회 불가:', permErr?.message);
        }
        if (compSources.length > 0) {
          compSources.forEach(({ docId, comp }) => {
            if (!comp || !comp.url) return;
            const compId = comp.id || docId;
            // 엑셀에서 '10:59' 같은 게임 이름이 0.4576… 으로 바뀌어 저장된 것 바로잡기 (원본 데이터는 그대로)
            if (Array.isArray(comp.broadcasts)) comp.broadcasts.forEach((b: any) => {
              if (Array.isArray(b?.games)) b.games = b.games.map((g: any) => (typeof g === 'string' ? fixGameName(g) : g && typeof g === 'object' ? { ...g, name: fixGameName(g.name) } : g));
            });
            
            // 연동된 날짜 및 logId 목록 취합
            const allBroadcastDates: string[] = [];
            const linkedLogIds: string[] = [];

            if (Array.isArray(comp.broadcasts)) {
              comp.broadcasts.forEach((b: any) => {
                // 기록 id 가 있으면 그 기록의 실제 날짜 (자정 넘긴 방송이 다음 날로 적힌 경우 등 → 생방송을 못 찾던 것)
                const real = b.logId && logsMap[b.logId]?.date;
                if (real && real !== b.date) b = { ...b, date: real };
                if (b.date && !allBroadcastDates.includes(b.date)) allBroadcastDates.push(b.date);
                if (b.logId && !linkedLogIds.includes(b.logId)) linkedLogIds.push(b.logId);
              });
            }
            if (Array.isArray(comp.allBroadcastDates)) {
              comp.allBroadcastDates.forEach((d: string) => {
                if (d && !allBroadcastDates.includes(d)) allBroadcastDates.push(d);
              });
            }

            // 연동 대상 로그 검색
            const targetLogs: BroadcastLog[] = [];
            linkedLogIds.forEach(id => {
              if (logsMap[id]) targetLogs.push(logsMap[id]);
            });
            allBroadcastDates.forEach(d => {
              const found = Object.values(logsMap).find(l => l.date === d);
              if (found && !targetLogs.some(t => t.id === found.id)) {
                targetLogs.push(found);
              }
            });

            // 각 연동 로그에 몰아보기 링크 및 선택된 게임 정보 보존/주입
            targetLogs.forEach(targetLog => {
              const editedList = Array.isArray(targetLog.edited) ? [...targetLog.edited] : [];
              const existingCompIndex = editedList.findIndex(
                e => e.compilationId === compId || e.url === comp.url
              );

              // 해당 방송에서 선택되었던 게임 목록 추출 (b.games)
              const bInfo = Array.isArray(comp.broadcasts)
                ? comp.broadcasts.find((b: any) => b.logId === targetLog.id || b.date === targetLog.date)
                : null;
              
              let selectedGames: GameItem[] = [];
              if (bInfo && Array.isArray(bInfo.games)) {
                selectedGames = bInfo.games.map((gName: string) => {
                  const matched = (targetLog.games || []).find(g => g.name === gName);
                  return matched || { name: gName, link: '' };
                });
              } else if (Array.isArray(comp.games)) {
                selectedGames = comp.games;
              }

              // 생방 여러 개에 걸친 영상(카페에서 가져온 multi)은 몰아보기가 아님: 보통 영상 + 생방송 고르기
              // (관리자가 몰아보기로 등록한 것과 웃음참기 시리즈만 몰아보기)
              const realComp = comp.kind !== 'multi' || /웃음\s*참기/.test(String(comp.title || ''));
              const compLink: LinkItem = {
                title: comp.title || '몰아보기',
                url: comp.url,
                isCompilation: realComp,
                compilationId: realComp ? compId : undefined,
                ...(realComp ? {} : { multiId: compId }),
                allBroadcastDates: allBroadcastDates.length > 0 ? allBroadcastDates : [targetLog.date],
                games: selectedGames.length > 0 ? selectedGames : (targetLog.games || []),
                gameSortOrder: comp.gameSortOrder || 'latest',
                gameGroups: comp.gameGroups,
                createdAt: comp.createdAt || new Date().toISOString()
              };

              if (existingCompIndex >= 0) {
                // 기존 등록된 몰아보기 항목이 있으면 선택된 게임과 설정 최신 상태로 갱신 유지
                editedList[existingCompIndex] = {
                  ...editedList[existingCompIndex],
                  ...compLink,
                  games: selectedGames.length > 0 ? selectedGames : editedList[existingCompIndex].games
                };
              } else {
                editedList.unshift(compLink);
              }

              logsMap[targetLog.id] = {
                ...targetLog,
                edited: editedList
              };
            });
          });
        }
      } catch (e: any) {
        console.warn('compilations 컬렉션 조회 경고:', e?.message);
      }

      // 5. 로컬 캐시 갱신 및 화면 반영
      if (Object.keys(logsMap).length > 0 && !overlayFailed) {
        updateCache(logsMap);
      }
      lastFetchTimeRef.current = Date.now();
      setData(prev => {
        if (!prev) return prev;
        return { ...prev, logs: logsMap };
      });

      return logsMap;
    } catch (err) { noteDbError(err);
      console.error('fetchLatestLogs 에러:', err);
    }
  }, []);

  // 1. 시스템 설정 실시간 리스너 (점검 모드 등)
  useEffect(() => {
    let unsubscribeSystem: () => void;
    const sysRef = doc(db, 'config', 'system');
    unsubscribeSystem = liveDoc(
      sysRef, 
      (snap) => {
        if (!snap.metadata.fromCache) noteReads('config/system(실시간)', 1);
        if (!snap.metadata.fromCache) { setSystemFresh(true); setSystemLive(true); noteDbOk(); }
        if (snap.exists()) {
          setSystemConfig(snap.data() as SystemConfig);
          setHeldVideos((snap.data() as any)?.heldVideos);
          setData(prev => prev ? { ...prev, system: snap.data() as SystemConfig } : null);
        }
      },
      (error) => {
        noteDbError(error);
        if (error.code === 'unavailable' || error.message?.includes('offline')) {
          console.warn('Firestore is currently offline or unavailable for system config, using local cache.');
        } else {
          console.warn('System config snapshot warning:', error);
        }
      }
    );

    return () => {
      if (unsubscribeSystem) unsubscribeSystem();
    };
  }, []);

  // 2. 방송 시작(OPEN) 및 방송 종료(CLOSE) 감지 기반 데이터 호출
  useEffect(() => {
    const unsubscribeLive = liveDoc(
      doc(db, 'live_status', 'c6e1c8cf1b128bd321cc2684c92b5a00'),
      async (snap) => {
        if (!snap.metadata.fromCache) noteReads('live_status(실시간)', 1);
        if (!snap.exists()) return;
        const statusData = snap.data();
        const currentStatus = statusData?.status; // e.g. "OPEN" or "CLOSE"

        if (isFirstLiveCheckRef.current) {
          isFirstLiveCheckRef.current = false;
          prevStatusRef.current = currentStatus;
          return;
        }

        const prev = prevStatusRef.current;
        prevStatusRef.current = currentStatus;

        // [트리거 1] 방송 시작 시 (CLOSE -> OPEN) 데이터 호출
        if (prev === 'CLOSE' && currentStatus === 'OPEN') {
          console.log('[Live] 방송 시작(OPEN) 감지: 최신 데이터 호출');
          await fetchLatestLogs();
        }

        // [트리거 2] 방송 종료 시 (OPEN -> CLOSE) 데이터 호출
        if (prev === 'OPEN' && currentStatus === 'CLOSE') {
          console.log('[Live] 방송 종료(CLOSE) 감지: 최신 데이터 호출');
          await fetchLatestLogs();
          // 트래커 봇이 Firestore에 신규 일지를 저장하는 시간차(1~3초)를 고려한 추가 갱신
          setTimeout(() => {
            fetchLatestLogs();
          }, 2500);
        }
      },
      (err) => {
        noteDbError(err);
        console.warn('live_status 리스너 경고:', err);
      }
    );

    return () => unsubscribeLive();
  }, [fetchLatestLogs]);

  // 사이트 설정·통계를 기기에 저장해 두고 다음 방문 때 바로 표시 (Firestore 읽기 횟수는 그대로)
  useEffect(() => {
    if (!data?.system || Object.keys(data.system).length <= 3) return;
    try {
      localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify({
        system: data.system, dailyStats: data.dailyStats, timeStats: data.timeStats,
        patternGuides: data.patternGuides, videoStats: data.videoStats, savedAt: Date.now(),
      }));
    } catch { /* 저장 공간 부족 등은 무시 */ }
  }, [data?.system, data?.dailyStats, data?.timeStats, data?.patternGuides, data?.videoStats]);

  // 3. [트리거 3] 첫 실행 시 데이터 호출 및 초기화 (SWR 캐싱 적용)
  useEffect(() => {
    const initializeData = async () => {
      try {
        const cachedLogsStr = localStorage.getItem('uzuhama_logs_cache_v4');
        const hasExistingCache = Boolean(cachedLogsStr);

        // 이미 로컬 캐시가 있으면 즉시 화면을 띄워 대기 시간 0초 (stale-while-revalidate)
        if (hasExistingCache) {
          try {
            const cachedLogs = JSON.parse(cachedLogsStr!);
            // 지난번에 받아 둔 사이트 설정(휴방 사유·공지 등)·통계를 바로 써서, 새로 받기 전에도 화면이 완성된 상태로 뜸
            let cfg: any = null;
            try { cfg = JSON.parse(localStorage.getItem(CONFIG_CACHE_KEY) || 'null'); } catch {}
            const fastInitialData: AppData = {
              logs: cachedLogs,
              dailyStats: cfg?.dailyStats || defaultDaily.reduce((acc, stat) => ({ ...acc, [stat.day]: stat }), {} as any),
              timeStats: cfg?.timeStats || defaultTime.reduce((acc, stat) => ({ ...acc, [stat.time]: stat }), {} as any),
              durationStats: defaultDuration.reduce((acc, stat) => ({ ...acc, [stat.label]: stat }), {} as any),
              monthlyStats: defaultMonthly.reduce((acc, stat) => ({ ...acc, [stat.month]: stat }), {} as any),
              patternGuides: cfg?.patternGuides || defaultGuides.reduce((acc, guide) => ({ ...acc, [guide.id]: guide }), {} as any),
              videoStats: cfg?.videoStats || {},
              system: cfg?.system || { maintenance: false, noticeType: 'none', noticeContent: '' }
            };
            setData(fastInitialData);
            setLoading(false);
          } catch {}
        } else {
          setIsFirstRun(true);
          setLoading(true);
        }

        setLoadingProgress(20);
        setLoadingStatusText('설정 불러오는 중');

        const sysRef = doc(db, 'config', 'system');
        const videoStatsRef = doc(db, 'config', 'videoStats');
        const statsRef = doc(db, 'config', 'dailyStats');
        const timeRef = doc(db, 'config', 'timeStats');
        const guidesRef = doc(db, 'config', 'patternGuides');
        
        let valSys = undefined;
        let valStats = undefined;
        let valTime = undefined;
        let valGuides = undefined;
        let valVideoStats = undefined;
        // 설정 문서 다섯 개: 기기에 저장해 두고 바뀐 것만 새로 읽음 (system 은 실시간 구독으로 따로 최신화)
        const CFG_KEY = 'uzuhama_cfg_docs_v1';
        let cfgCache: any = null;
        try { cfgCache = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch {}
        try {
          // 바뀐 설정 문서는 수정 기록으로 그것만 다시 읽으니, 통째로 다시 읽는 건 일주일에 한 번
          if (cfgCache && Date.now() - Number(cfgCache.at || 0) < 7 * 86400000) {
            ({ sys: valSys, stats: valStats, time: valTime, guides: valGuides, video: valVideoStats } = cfgCache);
          } else {
            const [sysSnap, statsSnap, timeSnap, guidesSnap, videoStatsSnap] = await Promise.all([
              getDoc(sysRef), getDoc(statsRef), getDoc(timeRef), getDoc(guidesRef), getDoc(videoStatsRef)
            ]);
            noteReads('config(설정 5개)', 5);
            valSys = sysSnap.data();
            valStats = statsSnap.data();
            valTime = timeSnap.data();
            valGuides = guidesSnap.data();
            valVideoStats = videoStatsSnap.data();
            try { localStorage.setItem(CFG_KEY, JSON.stringify({ at: Date.now(), sys: valSys, stats: valStats, time: valTime, guides: valGuides, video: valVideoStats })); } catch {}
          }
        } catch (e: any) {
          console.warn('Failed to fetch config from Firebase, using defaults. Error:', e.message);
        }
        
        setLoadingProgress(55);
        setLoadingStatusText('방송 기록 불러오는 중');

        const initialData: AppData = {
          logs: {}, 
          dailyStats: valStats ? (valStats as Record<string, DailyStat>) : defaultDaily.reduce((acc, stat) => ({ ...acc, [stat.day]: stat }), {} as any),
          timeStats: valTime ? (valTime as Record<string, TimeStat>) : defaultTime.reduce((acc, stat) => ({ ...acc, [stat.time]: stat }), {} as any),
          durationStats: defaultDuration.reduce((acc, stat) => ({ ...acc, [stat.label]: stat }), {} as any),
          monthlyStats: defaultMonthly.reduce((acc, stat) => ({ ...acc, [stat.month]: stat }), {} as any),
          patternGuides: valGuides ? (valGuides as Record<string, PatternGuide>) : defaultGuides.reduce((acc, guide) => ({ ...acc, [guide.id]: guide }), {} as any),
          videoStats: valVideoStats || {},
          system: (valSys as SystemConfig) || { maintenance: false, noticeType: 'none', noticeContent: '' }
        };

        // 1. JSON 파일(/data/historical_logs.json)의 과거 아카이브 불러오기
        const historicalLogs = await loadHistoricalLogs();
        initialData.logs = { ...historicalLogs };

        // 2. 로컬 캐시 확인하여 화면에 반영
        if (cachedLogsStr) {
          try {
            const cachedLogs = JSON.parse(cachedLogsStr);
            initialData.logs = { ...initialData.logs, ...cachedLogs };
          } catch (e) { noteDbError(e);
            console.error('Cache parsing error', e);
          }
        }
        setData(initialData);

        setLoadingProgress(85);
        setLoadingStatusText('최신 기록 맞추는 중');

        // 3. 첫 실행 시 Firestore 최신 데이터 호출 및 병합
        await fetchLatestLogs(true);

        setLoadingProgress(100);
        setLoadingStatusText('준비됐어요');
      } catch (e) { noteDbError(e);
        console.error(e);
      } finally {
        setLoading(false);
      }
    };

    initializeData();
  }, [fetchLatestLogs]);

  // 수동 갱신 또는 날짜 필터링 대응
  const fetchLogsByDateRange = useCallback(async (startDate?: string, endDate?: string) => {
    await fetchLatestLogs(true);
  }, [fetchLatestLogs]);

  // 관리자 일지 등록
  const addLog = async (log: BroadcastLog) => {
    if (!data) return;
    try {
      const sanitizedLog = cleanFirestoreData(log);
      const serverHandled = await executeAdminMutation('addLog', { log: sanitizedLog });
      if (!serverHandled) {
        await setDoc(doc(db, 'logs', log.id), sanitizedLog);
        try {
          const monthKey = log.date.slice(0, 7);
          const docRef = doc(db, 'logs_by_month', monthKey);
          await setDoc(docRef, {
            month: monthKey,
            updatedAt: new Date().toISOString(),
            items: { [log.id]: sanitizedLog }
          }, { merge: true });
        } catch {}
      }

      setData(prev => {
        if (!prev) return prev;
        const newLogs = { ...prev.logs, [log.id]: log };
        updateCache(newLogs);
        return {
          ...prev,
          logs: newLogs
        };
      });
      const prevLog = data.logs[log.id];
      if (!undoing) undoToast(`${log.date} 기록을 ${prevLog ? '바꿨어요' : '추가했어요'}`, () => runUndo(() => (prevLog ? updateLog(prevLog) : deleteLog(log.id))));
    } catch (e) { noteDbError(e);
      console.error('addLog error:', e);
      throw e;
    }
  };
  
  // 관리자 일지 수정
  const updateLog = async (log: BroadcastLog) => {
    if (!data) return;
    try {
      // 아카이브(JSON) 기록이면 원본과 다른 필드만 저장, 아니면 기록 전체 저장
      const archivePatch = await buildArchivePatch(log);
      const sanitizedLog = cleanFirestoreData(archivePatch || log);
      const serverHandled = await executeAdminMutation('updateLog', { log: sanitizedLog });
      if (!serverHandled) {
        await setDoc(doc(db, 'logs', sanitizedLog.id), sanitizedLog);
        try {
          const monthKey = sanitizedLog.date.slice(0, 7);
          const docRef = doc(db, 'logs_by_month', monthKey);
          const snap = await getDoc(docRef);
          if (!snap.exists()) {
            await setDoc(docRef, { month: monthKey, updatedAt: new Date().toISOString(), items: { [sanitizedLog.id]: sanitizedLog } });
          } else {
            // 해당 항목은 통째로 교체하고, 같은 날짜의 옛 전체 사본(다른 id)은 정리
            const updates: Record<string, any> = { updatedAt: new Date().toISOString(), [`items.${sanitizedLog.id}`]: sanitizedLog };
            if (archivePatch) {
              Object.entries(snap.data()?.items || {}).forEach(([k, v]: [string, any]) => {
                if (k !== sanitizedLog.id && v?.date === sanitizedLog.date && !v?._patch) updates[`items.${k}`] = deleteField();
              });
            }
            await updateDoc(docRef, updates);
          }
        } catch {}
      }

      setData(prev => {
        if (!prev) return prev;
        const newLogs = { ...prev.logs, [log.id]: log };
        updateCache(newLogs);
        return {
          ...prev,
          logs: newLogs
        };
      });
      const prevLog = data.logs[log.id];
      if (!undoing && prevLog) undoToast(`${log.date} 기록을 고쳤어요`, () => runUndo(() => updateLog(prevLog)));
    } catch (e) { noteDbError(e);
      console.error('updateLog error:', e);
      throw e;
    }
  };
  
  // 관리자 일지 삭제
  const deleteLog = async (id: string) => {
    if (!data) return;
    const targetLog = data.logs[id];
    const monthKey = targetLog?.date ? targetLog.date.slice(0, 7) : null;
    try {
      const serverHandled = await executeAdminMutation('deleteLog', { id });
      if (!serverHandled) {
        await deleteDoc(doc(db, 'logs', id));
        if (monthKey) {
          try {
            const docRef = doc(db, 'logs_by_month', monthKey);
            await updateDoc(docRef, {
              [`items.${id}`]: deleteField(),
              updatedAt: new Date().toISOString()
            });
          } catch {}
        }
      }

      setData(prev => {
        if (!prev) return prev;
        const newLogs = { ...prev.logs };
        delete newLogs[id];
        updateCache(newLogs);
        return {
          ...prev,
          logs: newLogs
        };
      });
      if (!undoing && targetLog) undoToast(`${targetLog.date} 기록을 지웠어요`, () => runUndo(() => addLog(targetLog)));
    } catch (e) { noteDbError(e);
      console.error('deleteLog error:', e);
    }
  };

  const deleteAllLogs = async () => {
    try {
      // 1. logs 컬렉션 문서 삭제
      const logsRef = collection(db, 'logs');
      const snapshot = await getDocs(query(logsRef));
      
      let batch = writeBatch(db);
      let count = 0;
      
      snapshot.forEach((document) => {
        batch.delete(document.ref);
        count++;
        if (count % 400 === 0) {
          batch.commit();
          batch = writeBatch(db);
        }
      });

      // 2. logs_by_month 컬렉션 문서 삭제
      try {
        const monthSnaps = await getDocs(collection(db, 'logs_by_month'));
        monthSnaps.forEach((docSnap) => {
          batch.delete(docSnap.ref);
          count++;
          if (count % 400 === 0) {
            batch.commit();
            batch = writeBatch(db);
          }
        });
      } catch (e) { noteDbError(e);
        console.warn('logs_by_month 삭제 중 경고:', e);
      }
      
      if (count % 400 !== 0) {
        await batch.commit();
      }
      
      updateCache({});
      
      setData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          logs: {}
        };
      });
    } catch (e) { noteDbError(e);
      console.error('Error deleting all logs:', e);
    }
  };

  const updateGuide = async (guide: PatternGuide) => {
    if (!data) return;
    try {
      const serverHandled = await executeAdminMutation('updateGuide', { guide });
      if (!serverHandled) {
        await setDoc(doc(db, 'config', 'patternGuides'), {
          [guide.id]: guide
        }, { merge: true });
        void markChanged('config/patternGuides');
      }
    } catch (e) { noteDbError(e);
      console.error(e);
    }
  };

  const updateSystemConfig = async (sys: Partial<SystemConfig>) => {
    const beforeSys: Record<string, any> = {};
    try { for (const k of Object.keys(sys)) beforeSys[k] = (data?.system as any)?.[k] ?? null; } catch { /* */ }
    try {
      const sanitized = cleanFirestoreData(sys);
      const serverHandled = await executeAdminMutation('updateSystemConfig', { config: sanitized });
      if (!serverHandled) {
        await setDoc(doc(db, 'config', 'system'), sanitized, { merge: true });
      }
      setData(prev => {
        if (!prev) return prev;
        const newSystem = { ...prev.system };
        for (const [key, val] of Object.entries(sys)) {
          if (val === undefined || (val && typeof val === 'object' && ((val as any)._methodName === 'deleteField' || (val as any).constructor?.name === 'FieldValue'))) {
            delete (newSystem as any)[key];
          } else {
            (newSystem as any)[key] = val;
          }
        }
        return {
          ...prev,
          system: newSystem as SystemConfig
        };
      });
      if (!undoing) undoToast('설정을 바꿨어요', () => runUndo(() => updateSystemConfig(beforeSys as any)));
    } catch (e) { noteDbError(e);
      console.error('updateSystemConfig error:', e);
      throw e;
    }
  };

  const rateVideo = async (videoId: string, score: number) => {
    try {
      const docRef = doc(db, 'config', 'videoStats');
      const snap = await getDoc(docRef);
      let stats = snap.exists() ? snap.data() : {};
      
      const current = stats[videoId] || { score: 0, count: 0 };
      const newScore = score >= 4 ? 1 : -1; // thumbs up/down
      
      await setDoc(docRef, {
        [videoId]: {
          score: current.score + newScore,
          count: current.count + 1
        }
      }, { merge: true });
    } catch(e) {
      console.error(e);
    }
  };

  return { 
    data, 
    loading, 
    systemFresh,
    systemLive,
    loadingProgress,
    loadingStatusText,
    isFirstRun,
    addLog, 
    updateLog, 
    deleteLog, 
    deleteAllLogs, 
    updateGuide, 
    fetchLogsByDateRange, 
    fetchLatestLogs,
    rateVideo, 
    updateSystemConfig 
  };
}