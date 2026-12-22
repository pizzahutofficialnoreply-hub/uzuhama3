/**
 * 베타 사이트로 배포할 때만: dist/index.html 의 공유 미리보기·앱 이름·아이콘을 베타용으로
 *  (카톡 등 링크 미리보기는 자바스크립트를 안 돌려서, 페이지 안 스크립트로 바꾸는 것만으로는 안 됨)
 *  - Vercel(uzuhama.vercel.app) 빌드: 늘 베타 · Firebase: 워크플로가 SITE_CHANNEL=beta 로 부름
 *  - 메인(uzuhama.web.app)·로컬 빌드는 아무것도 안 함
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const beta = process.env.SITE_CHANNEL === 'beta' || (process.env.VERCEL === '1' && process.env.SITE_CHANNEL !== 'main');
if (!beta) { console.log('[beta-head] 메인 빌드 → 그대로'); process.exit(0); }
const FILE = 'dist/index.html';
if (!existsSync(FILE)) { console.log('[beta-head] dist/index.html 없음 → 건너뜀'); process.exit(0); }
const site = (process.env.BETA_URL || (process.env.VERCEL === '1' ? 'https://uzuhama.vercel.app' : 'https://uzuhama-beta.web.app')).replace(/\/$/, '');
let h = readFileSync(FILE, 'utf8');
const NAME = '우주하마 방송 예측 (Beta)';
const DESC = '베타 · 새 기능을 먼저 써 보는 곳 · 오늘 방송 켜질 확률 · 방송 기록 · 영상 찾기';
const meta = (attr, key, val) => { const re = new RegExp(`(<meta ${attr}="${key.replace(/[:]/g, '\\:')}" content=")[^"]*(")`); if (re.test(h)) h = h.replace(re, `$1${val}$2`); else h = h.replace('</head>', `    <meta ${attr}="${key}" content="${val}" />\n  </head>`); };
h = h.replace(/<title>[^<]*<\/title>/, `<title>${NAME}</title>`);
meta('property', 'og:title', NAME);
meta('property', 'og:site_name', NAME);
meta('property', 'og:description', DESC);
meta('property', 'og:url', `${site}/`);
meta('property', 'og:image', `${site}/og-beta.png`);
meta('property', 'og:image:alt', `${NAME} - 베타 미리보기`);
meta('name', 'twitter:image', `${site}/og-beta.png`);
meta('name', 'twitter:title', NAME);
meta('name', 'apple-mobile-web-app-title', '우주하마 (Beta)');
meta('name', 'robots', 'noindex, nofollow');
h = h.replace(/(<link rel="manifest" href=")[^"]*(")/, '$1/manifest-beta.json$2');
h = h.replace(/(<link rel="apple-touch-icon" href=")[^"]*(")/, '$1/apple-touch-icon-beta.png?v=1$2');
h = h.replace(/(<link rel="icon" type="image\/png" href=")[^"]*(")/, '$1/favicon-beta.png?v=1$2');
writeFileSync(FILE, h);
console.log(`[beta-head] 베타용으로 바꿈 (${site})`);
