import { setCorsHeaders } from '../_cors.js';
import { sendPush, loadSubscriptions } from '../_push.js';
import {
  computeBroadcastProbability,
  formatClockMinute,
  kstParts,
  DAY_BOUNDARY_MIN,
} from '../../src/utils/probability.js';

/**
 * 자동 알림 점검 엔드포인트 (GET/POST /api/notifications/tick)
 *
 * Cloudflare 워커가 1분마다 부름. 전체 작업은 5분마다, 나머지 분은 치지직 상태만 가볍게 확인 (방송 켜짐·꺼짐 순간엔 바로 전체 작업).
 * - 비밀값 없이 호출해도 안전하도록: 50초 이내 재호출은 무시하고, 같은 이벤트는 한 번만 발송(중복 방지 기록)
 * - 방송 시작: 치지직 상태가 OPEN 이고 이번 방송(openDate)에 대해 아직 안 보냈으면 notifyLive 구독자에게 발송
 * - 유력 시간: 메인 카드와 같은 확률 엔진으로 오늘 유력 시간을 계산, 구독자별 사전 알림(leadTime) 시점에 발송
 * - 방송 종료: 방송 기록 자동 생성 (관리자 기록이 이미 있으면 건너뜀)
 */

const CHANNEL_ID = 'c6e1c8cf1b128bd321cc2684c92b5a00';
const CHZZK_URL = `https://api.chzzk.naver.com/service/v2/channels/${CHANNEL_ID}/live-detail`;
const MIN_INTERVAL_MS = 50_000;
const LIVE_NOTIFY_MAX_AGE_MIN = 40; // 방송 시작 후 이 시간이 지나 처음 감지하면 시작 알림은 생략
const PEAK_MIN_DAY_PROB = 25; // 오늘 방송 확률이 이보다 낮으면(휴방 등) 유력 시간 알림 생략
const PEAK_WINDOW_MIN = 15; // 호출 간격이 들쭉날쭉해도 놓치지 않도록 사전 알림 시점부터 15분 안에 한 번 발송

const kstDateTimeToMs = (s: string) => Date.parse(`${s.replace(' ', 'T')}+09:00`);
const YT_CHANNEL_ID = process.env.YOUTUBE_CHANNEL_ID || 'UC2NFRq9s2neD_Ml0tPhNC2Q';

/**
 * 방송이 켜질 때 유튜브 동시 송출 주소
 *  1) 채널 업로드 목록 최근 5개 + 영상 정보 (할당량 2) 에서 지금 '생방송 중'인 것
 *  2) 못 찾으면 가끔만 검색 (할당량 100)
 */
async function findYoutubeLiveUrl(useSearch: boolean): Promise<string> {
  const key = process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY;
  if (!key) return '';
  const k = encodeURIComponent(key);
  try {
    const uploads = 'UU' + YT_CHANNEL_ID.slice(2);
    const pl = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=5&playlistId=${uploads}&key=${k}`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
    const ids = (pl?.items || []).map((i: any) => i?.contentDetails?.videoId).filter(Boolean);
    if (ids.length) {
      const vs = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.join(',')}&key=${k}`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
      const live = (vs?.items || []).find((v: any) => v?.snippet?.liveBroadcastContent === 'live');
      if (live?.id) return `https://www.youtube.com/watch?v=${live.id}`;
    }
  } catch { /* 아래 검색으로 */ }
  if (!useSearch) return '';
  try {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=id&channelId=${YT_CHANNEL_ID}&eventType=live&type=video&key=${k}`, { signal: AbortSignal.timeout(6000) });
    const id = (await r.json().catch(() => null))?.items?.[0]?.id?.videoId;
    return id ? `https://www.youtube.com/watch?v=${id}` : '';
  } catch { return ''; }
}

/**
 * 유튜브 채널 RSS (무료 · 할당량 0 · DB 읽기 0: 이전 목록은 매번 읽는 알림 상태 문서에 같이 둠)
 *  새로 올라온 영상(예약 라이브 포함)은 yt_seen/<영상ID> 에 기록, 목록에서 갑자기 사라진 영상(예약 취소·삭제·비공개)은 removedAt 표시
 *  바뀐 게 없으면 아무것도 안 씀
 */
async function watchYoutubeRss(db: any, prevList: any[] | null, now: Date) {
  const xml = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${YT_CHANNEL_ID}`, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.text() : ''));
  const cur = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const e = m[1];
    const pick = (re: RegExp) => (e.match(re)?.[1] || '').trim();
    return { id: pick(/<yt:videoId>([^<]+)<\/yt:videoId>/), t: pick(/<title>([^<]*)<\/title>/).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, 120), p: pick(/<published>([^<]+)<\/published>/) };
  }).filter((x) => /^[\w-]{11}$/.test(x.id));
  if (!cur.length) return { list: null, added: 0, removed: 0 };
  const same = Array.isArray(prevList) && prevList.length === cur.length && prevList.every((x: any, i: number) => x?.id === cur[i].id);
  if (same) return { list: null, added: 0, removed: 0 };
  if (!Array.isArray(prevList) || !prevList.length) return { list: cur, added: 0, removed: 0 }; // 처음: 기준만 저장
  const prevIds = new Set(prevList.map((x: any) => x?.id));
  const curIds = new Set(cur.map((x) => x.id));
  const added = cur.filter((x) => !prevIds.has(x.id));
  // 사라진 것: 새 영상에 밀려 나간 게 아니라 (지금 목록의 가장 옛 영상보다 새것인데) 빠진 것
  const oldest = cur.reduce((m, x) => (x.p && x.p < m ? x.p : m), cur[0].p || '');
  const removed = prevList.filter((x: any) => x?.id && !curIds.has(x.id) && (!x.p || !oldest || x.p >= oldest));
  const at = now.toISOString();
  let info: Record<string, any> = {};
  const key = process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY;
  if (added.length && key) {
    // 새 영상이 생길 때만 1번 (할당량 1): 예약 라이브인지, 예정 시각
    const j = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,liveStreamingDetails&id=${added.map((x) => x.id).join(',')}&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
    for (const v of j?.items || []) info[v.id] = { live: v?.snippet?.liveBroadcastContent || 'none', scheduledStart: v?.liveStreamingDetails?.scheduledStartTime || '', actualStart: v?.liveStreamingDetails?.actualStartTime || '' };
  }
  const batch = db.batch();
  for (const x of added) batch.set(db.collection('yt_seen').doc(x.id), { id: x.id, title: x.t, publishedAt: x.p, firstSeenAt: at, url: `https://www.youtube.com/watch?v=${x.id}`, ...(info[x.id] || {}) }, { merge: true });
  for (const x of removed) batch.set(db.collection('yt_seen').doc(x.id), { id: x.id, title: x.t || '', publishedAt: x.p || '', removedAt: at, url: `https://www.youtube.com/watch?v=${x.id}` }, { merge: true });
  if (added.length || removed.length) await batch.commit();
  return { list: cur, added: added.length, removed: removed.length };
}

/** 치지직 카테고리 중 게임이 아닌 것 (종합 등) → 게임으로 안 씀 */
const realCategory = (c: any) => { const v = String(c || '').trim(); return /^(talk|종합|etc|none|null|undefined)?$/i.test(v) ? '' : v; };

/**
 * 방송 중: 오늘 방송 기록을 '방송 중' 으로 미리 만들어 둠 → 기록 탭·라이브 목록에 바로 보이고 유튜브 생방 주소도 저장
 * (끝나면 createAutoLog 가 같은 기록에 끝난 시각·길이를 채움 · 관리자가 이미 같은 시각 기록을 만들었으면 건드리지 않음)
 */
async function upsertLiveLog(db: any, live: any) {
  const open = String(live.openDate || '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(open)) return 'openDate 없음';
  const date = open.slice(0, 10), time = open.slice(11, 16);
  const id = `auto_${open.replace(/\D/g, '').slice(0, 12)}`;
  const monthRef = db.collection('logs_by_month').doc(date.slice(0, 7));
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return db.runTransaction(async (tx: any) => {
    const items = ((await tx.get(monthRef)).data()?.items || {}) as Record<string, any>;
    const cur = items[id];
    if (!cur) {
      const dup = Object.values(items).find((l: any) => l?.id !== id && l?.date === date && l?.time && Math.abs(toMin(l.time) - toMin(time)) <= 90);
      if (dup) return `관리자 기록 있음 (${(dup as any).id})`;
    } else if (!cur.liveNow) return '이미 끝난 기록';
    const cat = realCategory(live.liveCategoryValue);
    const url = String(live.youtubeLiveUrl || '');
    const log = cur
      ? { ...cur, liveTitle: live.liveTitle || cur.liveTitle || '', ...(url && !(cur.vods || []).length ? { vods: [{ title: live.liveTitle || '생방송', url }] } : {}) }
      : {
        id, date, time, endTime: '', durationHours: 0, liveNow: true,
        game: cat, games: cat ? [{ name: cat, link: '' }] : [], category: '',
        vods: url ? [{ title: live.liveTitle || '생방송', url }] : [], edited: [], shorts: [],
        liveTitle: live.liveTitle || '', autoCreated: true, createdAt: new Date().toISOString(),
      };
    if (cur && JSON.stringify(cur) === JSON.stringify(log)) return '그대로';
    tx.set(monthRef, { month: date.slice(0, 7), updatedAt: new Date().toISOString(), items: { [id]: log } }, { merge: true });
    tx.set(db.collection('logs').doc(id), log);
    return cur ? '갱신' : '만듦';
  });
}

/**
 * 방송이 끝나면 방송 기록을 자동으로 만듦 (예전 Cloudflare 'chzzk-checker' 가 하던 일을 서버로 옮김)
 * - 관리자가 같은 날 비슷한 시각(±90분)으로 이미 기록했으면 만들지 않음
 * - 같은 방송은 한 번만 (ID 를 방송 시작 시각으로 고정)
 * - 관리자 > 시스템 > 자동 시스템에서 끌 수 있음 (system.autoLogEnabled === false)
 */
async function createAutoLog(db: any, prev: any, endMs: number) {
  const open = String(prev.openDate || '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(open)) return { ok: false, reason: 'openDate 없음' };
  const startMs = kstDateTimeToMs(open);
  const hours = Math.round(((endMs - startMs) / 3600000) * 100) / 100;
  if (!(hours > 0.15) || hours > 24) return { ok: false, reason: `방송 길이 이상 (${hours}시간)` };
  const date = open.slice(0, 10);
  const time = open.slice(11, 16);
  const end = new Date(endMs + 9 * 3600000);
  const endTime = `${String(end.getUTCHours()).padStart(2, '0')}:${String(end.getUTCMinutes()).padStart(2, '0')}`;
  const id = `auto_${open.replace(/\D/g, '').slice(0, 12)}`;
  const category = realCategory(prev.liveCategoryValue);
  const log = {
    id, date, time, endTime, durationHours: hours,
    game: category, games: category ? [{ name: category, link: '' }] : [],
    category: '', vods: prev.youtubeLiveUrl ? [{ title: prev.liveTitle || '생방송 다시보기', url: prev.youtubeLiveUrl }] : [],
    edited: [], shorts: [],
    liveTitle: prev.liveTitle || '', autoCreated: true, createdAt: new Date().toISOString(),
  };
  const monthRef = db.collection('logs_by_month').doc(date.slice(0, 7));
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const made = await db.runTransaction(async (tx: any) => {
    const items = ((await tx.get(monthRef)).data()?.items || {}) as Record<string, any>;
    const cur = items[id];
    if (cur && cur.liveNow) {
      // 방송 중에 만들어 둔 기록 → 끝난 시각·길이만 채움 (관리자가 고친 게임·영상은 그대로)
      const { liveNow, ...rest } = cur; void liveNow;
      const done = { ...rest, endTime, durationHours: hours, ...(!(cur.vods || []).length && log.vods.length ? { vods: log.vods } : {}), ...(!(cur.games || []).length && log.games.length ? { game: log.game, games: log.games } : {}) };
      tx.set(monthRef, { month: date.slice(0, 7), updatedAt: new Date().toISOString(), items: { [id]: done } }, { merge: true });
      tx.set(db.collection('logs').doc(id), done);
      return 'created';
    }
    if (cur) return 'exists';
    const dup = Object.values(items).find((l: any) => l?.date === date && l?.time && Math.abs(toMin(l.time) - toMin(time)) <= 90);
    if (dup) return `admin:${(dup as any).id}`;
    tx.set(monthRef, { month: date.slice(0, 7), updatedAt: new Date().toISOString(), items: { [id]: log } }, { merge: true });
    tx.set(db.collection('logs').doc(id), log);
    return 'created';
  });
  return made === 'created' ? { ok: true, id, date, time, endTime, hours, game: category } : { ok: false, reason: made === 'exists' ? '이미 만듦' : `관리자 기록 있음 (${made.slice(6)})` };
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // ── 가벼운 확인 (Vercel 무료 CPU 한 달 4시간 → 11/23 초과로 정지됐었음) ──
  // 워커가 1분마다 부르지만, 전체 작업(DB 읽기·쓰기, 알림 확인, 영상 동기화)은 5분에 한 번만.
  // 그 사이 1분들은 치지직 상태만 보고, 방송이 막 켜지거나 꺼졌을 때(3분 안)만 바로 전체 작업 → 시작 알림·기록 생성은 늦지 않음
  // DB·모듈은 불러오지도 않아서 이 경우 CPU 를 거의 안 씀
  const src0 = String(req.query?.src || '');
  let prefetched: { r: Response; json: any } | null = null;
  if (src0 !== 'admin' && new Date().getUTCMinutes() % 5 !== 0) {
    try {
      const r = await fetch(CHZZK_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; uzuhama-notifier/1.0)' }, signal: AbortSignal.timeout(5000) });
      const json = await r.json().catch(() => null);
      const c = json?.content;
      const fresh = (s: any) => { const t = s ? kstDateTimeToMs(String(s)) : NaN; return Number.isFinite(t) && Date.now() - t < 3 * 60000 && Date.now() - t > -120000; };
      const changed = (c?.status === 'OPEN' && fresh(c?.openDate)) || (c?.status === 'CLOSE' && fresh(c?.closeDate));
      if (!changed) { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json({ skipped: 'light', live: c?.status || 'UNKNOWN' }); }
      prefetched = { r, json };
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ skipped: 'light', live: 'UNKNOWN' });
    }
  }

  try {
    const { db, messaging, hasAdminCredentials } = await import('../_firebase.js');
    if (!hasAdminCredentials) {
      return res.status(500).json({ error: 'FIREBASE_SERVICE_ACCOUNT 환경 변수가 설정되지 않았습니다.' });
    }

    const now = new Date();
    const stateRef = db.collection('notification_state').doc('main');

    // AI 영상 분석은 클라우드플레어 워커가 2분마다 따로 부름 (예전엔 여기서도 1분마다 불러서 같은 일을 두 번 시작하며 DB 를 읽었음)

    // ── 0. 호출 간격 제한 (트랜잭션으로 동시 호출도 한 번만 통과) ──
    let stateSeen: any = null;
    const proceed = await db.runTransaction(async (tx: any) => {
      const snap = await tx.get(stateRef);
      stateSeen = snap.data() || {};
      const last = snap.exists ? Number(snap.data()?.lastRunAt || 0) : 0;
      if (now.getTime() - last < MIN_INTERVAL_MS) return false;
      tx.set(stateRef, { lastRunAt: now.getTime() }, { merge: true });
      return true;
    });
    if (!proceed) return res.status(200).json({ skipped: 'throttled' });

    const state = stateSeen || (await stateRef.get()).data() || {}; // 위 잠금에서 읽은 걸 그대로 (읽기 1번 줄임)
    const result: Record<string, any> = { at: now.toISOString() };

    // ── 1. 방송 상태 확인 ──
    let liveStatus: 'OPEN' | 'CLOSE' | 'UNKNOWN' = 'UNKNOWN';
    let content: any = null;
    try {
      const r = prefetched?.r || await fetch(CHZZK_URL, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; uzuhama-notifier/1.0)' },
        signal: AbortSignal.timeout(5000),
      });
      const json = prefetched ? prefetched.json : await r.json().catch(() => null);
      content = json?.content;
      liveStatus = content?.status === 'OPEN' ? 'OPEN' : content?.status === 'CLOSE' ? 'CLOSE' : 'UNKNOWN';
      // 방송이 꺼져 있으면 정상 응답(code 200)이면서 상태값이 비어 오는 경우가 있음 → 꺼짐으로 처리
      if (liveStatus === 'UNKNOWN' && r.ok && Number(json?.code) === 200 && !content?.status) liveStatus = 'CLOSE';
      if (liveStatus === 'UNKNOWN') result.chzzkError = `HTTP ${r.status} code=${json?.code ?? '-'} ${String(json?.message ?? '').slice(0, 80)}`;
    } catch (e: any) {
      result.chzzkError = e?.message || String(e);
    }

    // 치지직 응답을 못 받으면 외부 기록기가 갱신하는 live_status 문서로 판단 (최근 15분 내 갱신된 경우만)
    let fromDoc = false;
    if (liveStatus === 'UNKNOWN') {
      const doc = (await db.collection('live_status').doc(CHANNEL_ID).get()).data() || {};
      const updated = Date.parse(doc.updatedAt?.toDate ? doc.updatedAt.toDate().toISOString() : doc.updatedAt || '');
      if (Number.isFinite(updated) && now.getTime() - updated < 15 * 60000) {
        liveStatus = doc.status === 'OPEN' || doc.isLive === true ? 'OPEN' : 'CLOSE';
        content = { status: liveStatus, liveTitle: doc.liveTitle, liveCategoryValue: doc.liveCategoryValue, openDate: doc.openDate };
        fromDoc = true;
      }
    }
    result.live = liveStatus + (fromDoc ? ' (live_status)' : '');

    // 앱 화면의 실시간 카드가 쓰는 live_status 도 함께 최신화 (변경이 있을 때만)
    if (liveStatus !== 'UNKNOWN' && !fromDoc) {
      const liveRef = db.collection('live_status').doc(CHANNEL_ID);
      const prev = (await liveRef.get()).data() || {};
      const next = liveStatus === 'OPEN'
        ? { status: 'OPEN', isLive: true, liveTitle: content?.liveTitle || '', liveCategoryValue: content?.liveCategoryValue || '', openDate: content?.openDate || '' }
        : { status: 'CLOSE', isLive: false, liveTitle: '', liveCategoryValue: '', openDate: '' };
      const extra: Record<string, any> = {};
      // 방송 시작: 유튜브 동시 송출 주소를 찾아 둠 (끝날 때 기록에 '생방송' 링크로 넣음)
      //  (유튜브 송출이 치지직보다 늦게 시작할 수 있어, 못 찾았으면 방송 중 매번 다시 확인 · 검색(100)은 1·4·8번째에만)
      const newBroadcast = prev.status !== 'OPEN' || prev.openDate !== next.openDate;
      if (next.status === 'OPEN' && (newBroadcast || !prev.youtubeLiveUrl) && (newBroadcast || (prev.ytTries || 0) < 24)) {
        const tries = newBroadcast ? 1 : (prev.ytTries || 0) + 1;
        const url = await findYoutubeLiveUrl([1, 4, 8].includes(tries));
        extra.ytTries = tries;
        if (url || newBroadcast) extra.youtubeLiveUrl = url;
      }
      // 방송 중: 기록 탭·라이브 목록에 '방송 중' 기록 (자동 기록이 켜져 있을 때)
      if (next.status === 'OPEN' && next.openDate && (newBroadcast || extra.youtubeLiveUrl || prev.liveTitle !== next.liveTitle)) {
        let enabled = true;
        try { enabled = (await db.collection('config').doc('system').get()).data()?.autoLogEnabled !== false; } catch { /* 기본 켜짐 */ }
        if (enabled) result.liveLog = await upsertLiveLog(db, { ...prev, ...next, ...extra }).catch((e: any) => String(e?.message || e));
      }
      // 방송 끝: 방송 기록 자동 생성
      if (next.status === 'CLOSE' && prev.status === 'OPEN' && prev.openDate) {
        let enabled = true;
        try { enabled = (await db.collection('config').doc('system').get()).data()?.autoLogEnabled !== false; } catch { /* 기본 켜짐 */ }
        const closeMs = content?.closeDate ? kstDateTimeToMs(String(content.closeDate)) : NaN;
        const endMs = Number.isFinite(closeMs) && closeMs > kstDateTimeToMs(prev.openDate) ? closeMs : now.getTime();
        const r = enabled ? await createAutoLog(db, prev, endMs).catch((e: any) => ({ ok: false, reason: String(e?.message || e) })) : { ok: false, reason: '꺼져 있음' };
        result.autoLog = r;
        await stateRef.set({ lastAutoLog: { ...r, at: now.toISOString(), openDate: prev.openDate } }, { merge: true });
        extra.youtubeLiveUrl = '';
        extra.ytTries = 0;
      }
      if (prev.status !== next.status || prev.openDate !== next.openDate || prev.liveTitle !== next.liveTitle || Object.keys(extra).length) {
        await liveRef.set({ ...next, ...extra, updatedAt: now.toISOString() }, { merge: true });
        result.liveStatusUpdated = true;
      }
    }

    // ── 2. 방송 시작 알림 ──
    if (liveStatus === 'OPEN' && content?.openDate && state.lastLiveOpenDate !== content.openDate) {
      const ageMin = (now.getTime() - kstDateTimeToMs(content.openDate)) / 60000;
      await stateRef.set({ lastLiveOpenDate: content.openDate }, { merge: true });
      if (ageMin <= LIVE_NOTIFY_MAX_AGE_MIN) {
        // 게임·장르를 골라 둔 사람은 그 게임·장르 방송일 때만
        // 게임·카테고리별 알림은 없앰 (생방 제목이 늘 같고 카테고리도 정확하지 않아 걸러 낼 수 없음) → 켠 사람 모두에게
        const subs = (await loadSubscriptions(db)).filter((s) => s.notifyLive);
        const category = content?.liveCategoryValue ? ` · ${content.liveCategoryValue}` : '';
        result.liveNotification = await sendPush(db, messaging, subs, {
          title: '우주하마 방송 시작!',
          body: `${content?.liveTitle || '지금 생방송이 시작됐어요'}${category}`,
          url: '/',
          tag: `live-${content.openDate}`,
        });
      } else {
        result.liveNotification = 'skipped (detected too late)';
      }
    }

    // ── 3. 오늘 유력 시간 사전 알림 ──
    // 사전 알림 확인은 5분에 한 번만 (알림 창이 15분이라 충분, 매번 13개월치 기록을 읽지 않도록)
    const probDue = now.getTime() - Number(state.lastProbAt || 0) >= 5 * 60000;
    if (liveStatus !== 'OPEN' && !probDue) result.prob = 'skipped (5분 간격)';
    if (liveStatus !== 'OPEN' && probDue) {
      await stateRef.set({ lastProbAt: now.getTime() }, { merge: true });
      const { minute: clockMinute, dateStr } = kstParts(now);
      const bToday = clockMinute < DAY_BOUNDARY_MIN
        ? new Date(Date.parse(`${dateStr}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
        : dateStr;

      // 확률 엔진에 필요한 최근 약 13개월치 (문서 10여 개) — 1시간에 한 번만 새로 계산하고 그 사이엔 저장해 둔 값
      let prob: any;
      const pc = state.probCache;
      // 방송이 없는 동안 확률은 천천히 바뀌어 1시간마다 다시 계산 (매번 달 문서 10여 개를 읽음)
      if (pc && pc.date === bToday && now.getTime() - Number(pc.at || 0) < 60 * 60000) {
        prob = { dayProb: pc.dayProb, finalProb: pc.finalProb, time: { peakMinute: pc.peak, peakIsToday: pc.peakIsToday }, pattern: { state: pc.state } };
      } else {
        const startMonth = new Date(now.getTime() - 400 * 86400000).toISOString().slice(0, 7);
        const { FieldPath } = await import('firebase-admin/firestore');
        const monthSnaps = await db.collection('logs_by_month').where(FieldPath.documentId(), '>=', startMonth).get();
        const logs: any[] = [];
        monthSnaps.forEach((d: any) => {
          const items = d.data()?.items;
          if (items && typeof items === 'object') Object.values(items).forEach((l: any) => l?.date && logs.push(l));
        });
        const system = (await db.collection('config').doc('system').get()).data() || {};
        prob = computeBroadcastProbability(logs, now, { system: system as any });
        await stateRef.set({ probCache: { at: now.getTime(), date: bToday, dayProb: prob.dayProb, finalProb: prob.finalProb, peak: prob.time.peakMinute ?? null, peakIsToday: Boolean(prob.time.peakIsToday), state: prob.pattern.state } }, { merge: true });
      }
      result.prob = { day: prob.dayProb, final: prob.finalProb, peak: prob.time.peakMinute, state: prob.pattern.state, cached: Boolean(pc && prob.dayProb === pc.dayProb && pc.at !== now.getTime()) };

      const peak = prob.time.peakMinute;
      if (
        peak !== null &&
        prob.time.peakIsToday &&
        prob.pattern.state === 'normal' &&
        prob.dayProb >= PEAK_MIN_DAY_PROB
      ) {
        const toB = (m: number) => (m - DAY_BOUNDARY_MIN + 1440) % 1440;
        const minutesUntil = toB(peak) - toB(clockMinute);
        const sentLeads: number[] = state.peakSentDate === bToday && Array.isArray(state.peakSentLeads) ? state.peakSentLeads : [];
        // 구독자 목록은 알림 보낼 수 있는 시간대(유력 시간 3시간 전 ~ 그 시각)에만 읽음
        const subs = minutesUntil >= 0 && minutesUntil <= 180 ? (await loadSubscriptions(db)).filter((s) => s.notifyPeakProb) : [];
        const groups = new Map<number, typeof subs>();
        subs.forEach((s) => {
          const lead = s.leadTimeMinutes;
          const due = minutesUntil <= lead && minutesUntil > lead - PEAK_WINDOW_MIN && minutesUntil >= 0;
          if (due && !sentLeads.includes(lead)) {
            if (!groups.has(lead)) groups.set(lead, []);
            groups.get(lead)!.push(s);
          }
        });
        if (groups.size > 0) {
          const timeText = formatClockMinute(peak);
          const sent: Record<string, any> = {};
          for (const [lead, group] of groups) {
            sent[lead] = await sendPush(db, messaging, group, {
              title: '우주하마 방송 예측',
              body: minutesUntil > 0
                ? `오늘 방송 유력 시간(${timeText})까지 약 ${minutesUntil}분 남았어요. 오늘 방송 확률 ${prob.dayProb.toFixed(0)}%`
                : `지금이 오늘 방송 유력 시간(${timeText})이에요. 오늘 방송 확률 ${prob.dayProb.toFixed(0)}%`,
              url: '/',
              tag: `prob-notif-${bToday}`,
            });
          }
          await stateRef.set({ peakSentDate: bToday, peakSentLeads: [...sentLeads, ...groups.keys()] }, { merge: true });
          result.peakNotification = sent;
        }
      }
    }

    // ── 유튜브 RSS: 2분마다 (예약 라이브가 잠깐 올라왔다 내려가도 기록 · 바뀐 게 없으면 DB 안 씀)
    let rssList: any[] | null = null;
    if (now.getUTCMinutes() % 2 === 0) {
      try {
        const r = await watchYoutubeRss(db, state.ytRss || null, now);
        rssList = r.list;
        if (r.added || r.removed) result.ytRss = { added: r.added, removed: r.removed };
      } catch (e: any) { result.ytRssError = String(e?.message || e).slice(0, 120); }
    }

    // 관리자 '자동 시스템' 화면에서 볼 수 있게 마지막 결과를 짧게 남김 (호출한 곳: ?src=github|worker|app|admin)
    const src = String(req.query?.src || 'unknown').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'unknown';
    await stateRef.set({
      ...(rssList ? { ytRss: rssList } : {}),
      lastResult: JSON.parse(JSON.stringify({ at: result.at, live: result.live, prob: result.prob ?? null, chzzkError: result.chzzkError ?? null, src, ...(result.liveNotification ? { livePush: result.liveNotification } : {}), ...(result.peakNotification ? { peakPush: result.peakNotification } : {}), ...(result.ytSync ? { ytSync: result.ytSync } : {}) })),
      lastBySource: { [src]: now.getTime() }, // merge 라서 다른 출처 기록은 유지
    }, { merge: true }).catch(() => {});

    // ── 새 제보(의견·신고·재답변)가 들어오면 관리자 기기에 푸시: 5분마다 새 글이 있는지만 봄 (없으면 읽기 1번)
    try {
      if (now.getTime() - Number(state.lastFbCheck || 0) >= 270000) {
        const since = Number(state.lastFbAt || 0) || now.getTime();
        const snap0 = await db.collection('feedbacks').where('createdAt', '>', new Date(since)).where('createdAt', '<=', new Date(now.getTime())).orderBy('createdAt', 'asc').limit(20).get();
        // 앱이 스스로 남기는 오류 기록(client_error 등)은 알리지 않음 — 사람이 보낸 제보만
        const human = snap0.docs.filter((d: any) => !/^client|error/i.test(String(d.data()?.type || '')));
        const snap = { docs: human, size: human.length, empty: human.length === 0 };
        // 미래 시각으로 위조된 글이 있어도 기준점이 끝없이 밀리지 않게 지금까지만 인정
        const newest = snap0.docs.reduce((m: number, d: any) => Math.max(m, Math.min(now.getTime(), d.data()?.createdAt?.toMillis?.() || 0)), since);
        await stateRef.set({ lastFbCheck: now.getTime(), lastFbAt: newest }, { merge: true }).catch(() => {});
        if (!snap.empty) {
          const subs = (await loadSubscriptions(db)).filter((s) => s.notifyReports);
          if (subs.length) {
            const first: any = snap.docs[0].data();
            const label = first.type === 'search_report' ? '신고' : first.type === 'feedback_reply' ? '재답변' : first.type === 'bug' ? '버그' : first.type === 'suggestion' ? '제안' : '제보';
            result.feedbackPush = await sendPush(db, messaging, subs, {
              title: snap.size > 1 ? `새 제보가 ${snap.size}건 들어왔어요` : `새 ${label}가 들어왔어요`,
              body: String(first.title || first.content || '').replace(/^\[검색 신고\]\s*/, '').slice(0, 100),
              url: '/',
            });
          }
        }
      }
    } catch (e: any) { result.feedbackPushError = String(e?.message || e).slice(0, 120); }

    // ── 새 영상 찾기 → 방송 기록에 자동 연결 + 새 영상 알림 (새 영상이 없으면 DB 읽기 1번, 나머지는 유튜브 할당량만)
    //    롱폼이 보통 올라오는 오전·오후 11:30~11:40(한국)에는 5분마다, 그 밖에는 30분마다 (쇼츠는 아무 때나 올라와서)
    {
      const k = new Date(now.getTime() + 9 * 3600000);
      const hh = k.getUTCHours(), mm = k.getUTCMinutes();
      const upload = (hh === 11 || hh === 23) && mm >= 30 && mm <= 40;
      if (upload || mm % 30 === 5) { // 평소엔 30분마다 (CPU 절약)
        try { const { ytSync } = await import('../_ytSync.js'); const y: any = await ytSync(db, { window: upload }); if (y?.linked?.length) result.ytSync = { linked: y.linked.length }; } catch (e: any) { result.ytSyncError = String(e?.message || e).slice(0, 120); }
      }
    }

    // ── 하루 한 번: 검색 조정 (신고·만족도 반영, 오전 5시 이후) ──
    // 이미 한 날이면 따로 DB 를 안 읽음 (알림 상태 문서에 그날 했는지 같이 적어 둠 · 예전엔 1분마다 확인 문서 1개를 읽었음)
    const kday = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
    if (new Date(now.getTime() + 9 * 3600000).getUTCHours() >= 5 && state.searchTuneDay !== kday) {
      try {
        const { tuneSearch } = await import('../_searchTune.js');
        const t = await tuneSearch(db);
        await stateRef.set({ searchTuneDay: kday }, { merge: true }).catch(() => {});
        if (!(t as any).skipped) result.searchTune = t;
      } catch (e: any) {
        result.searchTuneError = String(e?.message || e).slice(0, 200);
      }
      // 사라진(삭제·비공개) 영상 찾기는 매일 하지 않음 (기록 전체를 읽어서 DB 사용이 큼) → 관리자 화면에서 눌렀을 때만
    }

    if (now.getUTCMinutes() < 2) { // 1시간에 한 번만 (서버를 한 번 더 부르는 거라 CPU 절약)
      const host = `https://${req.headers['x-forwarded-host'] || req.headers.host || 'uzuhama.vercel.app'}`;
      await fetch(`${host}/api/patch-notes?announce=1`, { signal: AbortSignal.timeout(8000) }).catch(() => {});
    }

    return res.status(200).json(result);
  } catch (error: any) {
    console.error('[notifications/tick] failed:', error);
    return res.status(500).json({ error: error?.message || String(error) });
  }
}
