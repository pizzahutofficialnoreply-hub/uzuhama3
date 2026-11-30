/**
 * 빌드할 때 한 번: 영상 공유 링크용 작은 쪽을 영상마다 만듦 → dist/v/<영상ID>/index.html · 쇼츠는 dist/s/<ID>/index.html
 *  카톡·디스코드 등이 읽는 제목·썸네일 카드(og 태그)를 넣고, 사람이 열면 사이트의 그 영상으로 바로 이동
 *  - 예전엔 Vercel 서버가 만들어서 공유 링크에 Vercel 주소가 보였음 (운영자 전용 주소) → 이제 공개 주소(web.app) 그대로
 *  - 빌드 뒤 새로 올라온 영상은 쪽이 없어서 사이트가 /v/<ID> 를 읽고 그 영상을 엶 (카드는 사이트 기본 카드)
 *  - 정보는 빌드 때 만든 방송 기록 묶음(snapshot_logs.json) · 채널 영상 목록(channel_uploads.json)에서 → DB 읽기 없음
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const beta = process.env.SITE_CHANNEL === 'beta' || (process.env.VERCEL === '1' && process.env.SITE_CHANNEL !== 'main');
const SITE = beta ? 'https://uzuhama-beta.web.app' : 'https://uzuhama.web.app';
const NAME = beta ? '우주하마 방송 예측 (Beta)' : '우주하마 방송 예측';
const read = (p) => { for (const f of [`dist/data/${p}`, `public/data/${p}`]) if (existsSync(f)) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { /* */ } } return null; };
const snap = read('snapshot_logs.json');
const ups = read('channel_uploads.json');
if (!snap && !ups) { console.log('[share-pages] 기록 묶음 없음 → 건너뜀'); process.exit(0); }

const ID = /(?:youtu\.be\/|[?&]v=|\/live\/|\/shorts\/|\/embed\/)([\w-]{11})/;
const vids = new Map(); // id → { title, short, date }
const put = (url, title, short, date) => {
  const m = String(url || '').match(ID); if (!m) return;
  const p = vids.get(m[1]) || {};
  vids.set(m[1], { title: p.title || String(title || '').trim(), short: p.short || short || /\/shorts\//.test(url), date: p.date || date || '' });
};
for (const v of ups?.videos || []) if (v?.videoId) { const p = vids.get(v.videoId) || {}; vids.set(v.videoId, { ...p, title: v.title || p.title || '', date: p.date || '' }); }
for (const mo of snap?.months || []) for (const l of Object.values(mo?.items || {})) {
  if (!l || typeof l !== 'object') continue;
  for (const x of l.vods || []) put(x?.url, x?.title || (l.date ? `${l.date} 생방송 다시보기` : ''), false, l.date);
  for (const x of l.edited || []) put(x?.url, x?.title, false, l.date);
  for (const x of l.shorts || []) put(x?.url, x?.title, true, l.date);
}
for (const c of snap?.comps || []) put(c?.comp?.videoUrl || c?.comp?.url, c?.comp?.title, false, '');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let n = 0;
for (const [id, v] of vids) {
  const kind = v.short ? 's' : 'v';
  const title = v.title || '우주하마 영상';
  const target = `/?v=${id}${v.short ? '&kind=short' : ''}`;
  const desc = `${NAME}에서 방송 날짜·게임·생방송 다시보기와 함께 보기`;
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(NAME)}</title>
<meta name="robots" content="noindex">
<meta property="og:type" content="video.other"><meta property="og:site_name" content="${esc(NAME)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="https://i.ytimg.com/vi/${id}/hqdefault.jpg"><meta property="og:image:width" content="480"><meta property="og:image:height" content="360">
<meta property="og:url" content="${SITE}/${kind}/${id}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:image" content="https://i.ytimg.com/vi/${id}/hqdefault.jpg">
<link rel="canonical" href="${SITE}/${kind}/${id}">
<meta http-equiv="refresh" content="0;url=${target}">
<script>location.replace(${JSON.stringify(target)})</script>
</head><body><a href="${target}">${esc(title)} 보러 가기</a></body></html>`;
  for (const k of v.short ? ['s', 'v'] : ['v']) { mkdirSync(`dist/${k}/${id}`, { recursive: true }); writeFileSync(`dist/${k}/${id}/index.html`, html); }
  n++;
}
console.log(`[share-pages] 영상 공유 쪽 ${n}개 (${SITE})`);
