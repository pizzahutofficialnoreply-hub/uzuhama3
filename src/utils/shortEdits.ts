/**
 * 쇼츠 ↔ 같은 생방송의 편집본 짝 맞추기 (AI 없이)
 *  - 편집본이 하나면 그 방송 쇼츠는 다 그 편집본
 *  - 여럿이면: 제목 글자 묶음(2글자씩)이 겹치는 정도 + 편집본 게임 이름이 쇼츠 제목에 있는지로 점수 → 높은 것끼리
 *  - 남은 쇼츠와 남은 편집본이 하나씩이면 그 둘을 짝 (예: '19금 게임 아닙니다' ↔ '이 게임은 절대 19금…' 이 짝이 되면
 *    '재활 치료' ↔ 남은 '항아리게임 뺨따구…')
 *  - 애매하면 짝을 안 지음 (틀린 연결보다 없는 게 나음)
 */
import { extractYoutubeId } from './urlUtils';
import { videoGames } from './videoGames';

const norm = (t: string) => String(t || '').replace(/#\S+/g, '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
const grams = (t: string) => { const s = norm(t); const g = new Set<string>(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
function sim(a: string, b: string): number {
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((x) => { if (B.has(x)) n++; });
  return n / Math.min(A.size, B.size);
}
const isEdit = (v: any) => v?.url && !v.isCompilation && !v.compilationId && !/웃음\s*참기|몰아\s*보기/.test(v?.title || '');

const cache = new WeakMap<object, Map<string, string>>();
/** 이 방송 기록 안에서 쇼츠 id → 편집본 주소 */
export function shortEditMap(log: any): Map<string, string> {
  if (!log || typeof log !== 'object') return new Map();
  const hit = cache.get(log); if (hit) return hit;
  const out = new Map<string, string>();
  const shorts = (Array.isArray(log.shorts) ? log.shorts : []).filter((s: any) => s?.url);
  // 쇼츠가 편집본 목록에도 잘못 들어간 경우가 있어서(같은 주소) 그건 편집본에서 뺌
  const shortIds = new Set(shorts.map((s: any) => extractYoutubeId(s.url) || ''));
  const edits = (Array.isArray(log.edited) ? log.edited : []).filter(isEdit).filter((e: any) => !shortIds.has(extractYoutubeId(e.url) || ''));
  const sid = (s: any) => extractYoutubeId(s.url) || '';
  // 관리자가 직접 이어 둔 짝 (쇼츠 항목의 editUrl) 이 먼저
  const eid = (u: string) => extractYoutubeId(u || '') || '';
  shorts.forEach((s: any) => { const e = s.editUrl && edits.find((x: any) => eid(x.url) === eid(s.editUrl)); if (e) out.set(sid(s), e.url); });
  if (edits.length === 1) shorts.forEach((s: any) => { if (!out.has(sid(s))) out.set(sid(s), edits[0].url); });
  else if (edits.length > 1 && shorts.length) {
    // 편집본에 나온 게임 (영상에 적힌 게임·카테고리·설명창 · 방송 게임 전부로 떨어진 경우는 점수에 안 씀)
    const gamesOf = (e: any) => { try { const r = videoGames(e, log); return r.by === 'all' ? [] : r.games.map((g) => g.name).filter((x) => norm(x).length >= 2); } catch { return []; } };
    const pairs: { s: any; e: any; sc: number }[] = [];
    shorts.forEach((s: any) => edits.forEach((e: any) => {
      let sc = sim(s.title, e.title);
      if (gamesOf(e).some((g) => norm(s.title).includes(norm(g)))) sc += 0.6;
      pairs.push({ s, e, sc });
    }));
    pairs.sort((a, b) => b.sc - a.sc);
    const usedE = new Set<any>();
    pairs.forEach(({ s, e, sc }) => {
      if (sc < 0.34 || out.has(sid(s))) return;
      // 이 쇼츠에 대해 두 번째로 높은 점수와 차이가 거의 없으면 애매 → 건너뜀
      const second = pairs.filter((p) => p.s === s && p.e !== e).reduce((m, p) => Math.max(m, p.sc), 0);
      if (sc - second < 0.12) return;
      out.set(sid(s), e.url); usedE.add(e);
    });
    // 직접 이어 둔 짝은 '하나 남은 것끼리' 추측에 안 씀 (원래 짝 없던 쇼츠가 엉뚱한 편집본에 붙지 않게)
    const explicit = new Set(shorts.filter((x: any) => x.editUrl).map(sid));
    const leftS = shorts.filter((s: any) => !out.has(sid(s)));
    const leftE = edits.filter((e: any) => !usedE.has(e));
    if (explicit.size) { cache.set(log, out); return out; }
    if (leftS.length === 1 && leftE.length === 1) out.set(sid(leftS[0]), leftE[0].url);
  }
  cache.set(log, out);
  return out;
}

/** 쇼츠 id 로: 그 쇼츠가 든 방송 기록의 생방송·짝 편집본 */
export function shortLinks(shortId: string, logs?: Record<string, any> | any[]): { liveUrl?: string; editUrl?: string } {
  if (!shortId || !logs) return {};
  for (const l of Array.isArray(logs) ? logs : Object.values(logs)) {
    if (!l || l.isAbsence || !Array.isArray(l.shorts)) continue;
    if (!l.shorts.some((s: any) => extractYoutubeId(s?.url || '') === shortId)) continue;
    const live = (Array.isArray(l.vods) ? l.vods : []).find((v: any) => v?.url)?.url;
    return { liveUrl: live, editUrl: shortEditMap(l).get(shortId) };
  }
  return {};
}
