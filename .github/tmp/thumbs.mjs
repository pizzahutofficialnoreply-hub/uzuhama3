// 쇼츠 ↔ 같은 방송 편집본: 유튜브 자동 장면(hq1~3) 비교 (임시 · GitHub Actions 에서 한 번)
import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'fs';
const days = JSON.parse(readFileSync('.github/tmp/pairs_input.json', 'utf8'));
const get = async (u) => { try { const r = await fetch(u); if (!r.ok) return null; return Buffer.from(await r.arrayBuffer()); } catch { return null; } };
// hq 장면은 480x360 (4:3). 쇼츠는 세로 화면이 가운데(양옆 검정), 편집본은 가로 화면(위아래 검정)
async function feat(buf, kind) {
  try {
    const meta = await sharp(buf).metadata(); const W = meta.width, H = meta.height;
    let box;
    if (kind === 'short') { const w = Math.round(H * 9 / 16); box = { left: Math.round((W - w) / 2), top: 0, width: w, height: H }; }
    else { const h = Math.round(W * 9 / 16); const top = Math.round((H - h) / 2); const w = Math.round(h * 9 / 16); box = { left: Math.round((W - w) / 2), top, width: w, height: h }; }
    const { data } = await sharp(buf).extract(box).resize(18, 32, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const hist = new Float64Array(512); const gray = [];
    for (let i = 0; i < data.length; i += 3) { const r = data[i], g = data[i + 1], b = data[i + 2]; hist[(r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)]++; gray.push(0.3 * r + 0.59 * g + 0.11 * b); }
    const n = data.length / 3; for (let i = 0; i < 512; i++) hist[i] /= n;
    const mean = gray.reduce((a, x) => a + x, 0) / gray.length; const sd = Math.sqrt(gray.reduce((a, x) => a + (x - mean) ** 2, 0) / gray.length) || 1;
    return { hist, gray: gray.map((x) => (x - mean) / sd), dark: mean < 18 };
  } catch { return null; }
}
const sim = (a, b) => { let h = 0; for (let i = 0; i < 512; i++) h += Math.min(a.hist[i], b.hist[i]); let c = 0; for (let i = 0; i < a.gray.length; i++) c += a.gray[i] * b.gray[i]; c /= a.gray.length; return 0.65 * h + 0.35 * Math.max(0, c); };
const frames = async (id, kind) => (await Promise.all(['hq1', 'hq2', 'hq3'].map(async (f) => { const b = await get(`https://i.ytimg.com/vi/${id}/${f}.jpg`); return b ? feat(b, kind) : null; }))).filter((x) => x && !x.dark);
const out = {}; const report = [];
let agree = 0, compared = 0;
for (const d of days) {
  const ef = {}; for (const e of d.edits) ef[e] = await frames(e, 'edit');
  for (const s of d.shorts) {
    const sf = await frames(s.id, 'short');
    const scores = d.edits.map((e) => { let best = 0; for (const a of sf) for (const b of ef[e] || []) best = Math.max(best, sim(a, b)); return { e, best }; }).sort((x, y) => y.best - x.best);
    const [top, second] = scores;
    const margin = top ? top.best - (second?.best || 0) : 0;
    const pick = top && top.best >= 0.45 && margin >= 0.06 ? top.e : null;
    if (s.byTitle && pick) { compared++; if (s.byTitle === pick) agree++; }
    if (pick) out[s.id] = pick;
    report.push(`${d.date} ${s.id} 「${s.title}」 title=${s.byTitle || '-'} thumb=${pick || '-'} ${scores.map((x) => x.e + ':' + x.best.toFixed(2)).join(' ')}`);
  }
}
console.log(report.join('\n'));
console.log(`\nAGREE ${agree}/${compared}  PICKED ${Object.keys(out).length}`);
console.log('JSON_START' + JSON.stringify(out) + 'JSON_END');
