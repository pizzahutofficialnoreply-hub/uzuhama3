// 빌드 뒤: /admin 전용 시작 쪽 (dist/admin/index.html)
//  - 앱을 '설치/홈 화면에 추가'할 때 읽는 첫 HTML 에 관리자용 manifest·이름이 이미 들어 있게 → 메인 앱과 따로 설치되는 관리자 단독 앱
//  - 자바스크립트가 나중에 바꾸는 방식은 아이폰에서 설치 때 반영이 안 될 수 있어서
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

if (!existsSync('dist/index.html')) { console.log('[admin-head] dist/index.html 없음 → 건너뜀'); process.exit(0); }
let html = readFileSync('dist/index.html', 'utf8');
const sub = (re, to) => { html = html.replace(re, to); };
sub(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="/manifest-admin.json" />');
sub(/(<meta name="apple-mobile-web-app-title" content=")[^"]*/, '$1우주하마 관리자');
sub(/<title>[^<]*<\/title>/, '<title>우주하마 관리자</title>');
sub(/(<link rel="canonical" href=")[^"]*/, '$1https://uzuhama.web.app/admin/');
sub(/(<meta name="robots" content=")[^"]*/, '$1noindex, nofollow');
mkdirSync('dist/admin', { recursive: true });
writeFileSync('dist/admin/index.html', html);
console.log('[admin-head] dist/admin/index.html 만듦');
