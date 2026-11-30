// 배포 직전: 지금 올라가 있는 버전의 코드 파일(/assets/*)을 새 dist 에 같이 넣어 둠.
// 옛 화면을 열어 둔 사람이 새 배포 뒤에도 옛 코드 조각을 받을 수 있어 멈추지 않음.
// 사용: SITE_URL=https://uzuhama.web.app node scripts/keep-prev-assets.mjs
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = (process.env.SITE_URL || '').replace(/\/$/, '');
if (!base) { console.log('[keep-prev] SITE_URL 없음 → 건너뜀'); process.exit(0); }
const out = join('dist', 'assets');
mkdirSync(out, { recursive: true });
const RE = /assets\/([\w.-]+\.(?:js|css))/g;
const seen = new Set(); const queue = [];
const add = (text) => { for (const m of text.matchAll(RE)) if (!seen.has(m[1])) { seen.add(m[1]); queue.push(m[1]); } };
let kept = 0;
try {
  const r = await fetch(base + '/?keep=' + Date.now(), { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error('HTML ' + r.status);
  add(await r.text());
  while (queue.length) {
    const name = queue.shift();
    const dest = join(out, name);
    const res = await fetch(base + '/assets/' + name);
    const type = res.headers.get('content-type') || '';
    if (!res.ok || type.includes('text/html')) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (name.endsWith('.js')) add(buf.toString('utf8'));
    if (!existsSync(dest)) { writeFileSync(dest, buf); kept++; }
  }
  console.log(`[keep-prev] 이전 버전 코드 ${kept}개 같이 배포 (확인 ${seen.size}개)`);
} catch (e) {
  console.log('[keep-prev] 건너뜀:', e.message);
}
