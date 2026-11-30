// 빌드 뒤: 자바스크립트를 안 돌리는 검사기(구글 앱 심사·검색)도 읽을 수 있게
//  - dist/index.html: 첫 화면 뒤에 사이트 이름·소개·개인정보처리방침·이용약관 링크 (앱이 뜨면 사라짐)
//  - dist/privacy/index.html · dist/terms/index.html: 방침 본문을 미리 넣은 쪽 (앱이 뜨면 평소 화면으로)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';

const html = readFileSync('dist/index.html', 'utf8');
let saved = {};
try { if (existsSync('.legal.json')) saved = JSON.parse(readFileSync('.legal.json', 'utf8')); } catch {}
const src = readFileSync('src/content/legal.ts', 'utf8');
const pick = (name) => { const m = src.match(new RegExp('export const ' + name + ' = `([\\s\\S]*?)`;')); return m ? m[1] : ''; };
const docs = {
  privacy: { title: '개인정보처리방침', md: (saved.privacy || pick('DEFAULT_PRIVACY')) + '\n\n' + pick('GOOGLE_DATA_EN').replace(/\\`/g, '`') },
  terms: { title: '이용약관', md: saved.terms || pick('DEFAULT_TERMS') },
};
const ROOT_RE = /<div id="root">([\s\S]*?<\/div><\/div>)<\/div>/;
if (!ROOT_RE.test(html)) { console.log('[static-legal] #root 를 못 찾음 → 건너뜀'); process.exit(0); }
const CSS = 'max-width:760px;margin:0 auto;padding:24px 18px 60px;font:15px/1.7 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif';
const nav = '<nav><a href="/">우주하마 방송 예측 홈</a> · <a href="/privacy">개인정보처리방침</a> · <a href="/terms">이용약관</a></nav>';
const home = `<main class="static-info" style="${CSS}"><h1>우주하마 방송 예측</h1><p>스트리머 우주하마의 오늘 방송 켜질 확률 예측, 2016년부터의 방송 기록, 영상·쇼츠 찾기, AI 영상 요약을 보는 비공식 팬 사이트입니다. 마음에 드는 영상은 이 기기의 재생목록이나, 원하면 구글 로그인 후 내 YouTube 재생목록에 저장할 수 있습니다.</p><p>구글 로그인은 이용자가 원할 때 고른 영상을 이용자 본인의 YouTube 재생목록에 저장하는 데만 쓰며, 접근 권한은 브라우저 메모리에만 잠시 두고 서버에 저장하지 않습니다. 이 사이트가 Google API에서 받은 정보를 사용하고 전송하는 것은 제한적 사용 요건을 포함한 <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API 서비스 사용자 데이터 정책</a>을 준수합니다.</p><p lang="en">A free fan website for the streamer 우주하마: live-stream chance, stream records and video search. Google sign-in is used only to save a video the user picks to the user's own YouTube playlist. uzuhama.web.app's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. This app does not generate or edit images of people and never uses Google APIs to create or distribute non-consensual intimate imagery (NCII).</p><p>우주하마 본인, 치지직(CHZZK), YouTube·Google과 제휴하지 않은 비영리 팬 프로젝트이며, 영상 정보는 YouTube API 서비스를 통해 표시합니다.</p>${nav}</main>`;
writeFileSync('dist/index.html', html.replace(ROOT_RE, (all, inner) => `<div id="root">${inner}${home}</div>`));
let n = 0;
for (const [key, d] of Object.entries(docs)) {
  if (!d.md) continue;
  const body = micromark(d.md, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
  const page = html
    .replace(ROOT_RE, (all, inner) => `<div id="root">${inner}<main class="static-info" style="${CSS}">${nav}${body}</main></div>`)
    .replace(/<title>[^<]*<\/title>/, `<title>${d.title} - 우주하마 방송 예측</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*/, `$1https://uzuhama.web.app/${key}`);
  mkdirSync(`dist/${key}`, { recursive: true });
  writeFileSync(`dist/${key}/index.html`, page);
  n++;
}
console.log(`[static-legal] 홈 소개 + 정적 쪽 ${n}개`);
