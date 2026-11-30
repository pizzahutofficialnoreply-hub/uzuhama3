import { setCorsHeaders } from './_cors.js';

/**
 * 패치노트 목록 (GET /api/patch-notes)
 * - Firestore patch_notes (관리자 탭에서 작성) + Notion 데이터베이스(선택) 를 같은 양식으로 합쳐서 반환
 * - 서버(관리자 권한)에서 읽으므로 Firestore 규칙과 상관없이 모든 방문자에게 보임
 *
 * Notion 연동 (환경 변수 2개, 없으면 Notion 부분만 건너뜀)
 *   NOTION_TOKEN            Notion 내부 통합(Internal integration) 토큰
 *   NOTION_PATCH_NOTES_DB   데이터베이스 ID 또는 그 데이터베이스들이 들어 있는 상위 페이지 ID (쉼표로 여러 개 가능)
 *                           상위 페이지면 그 안의 '패치·업데이트·개발자' 이름이 들어간 데이터베이스를 모두 읽음
 *                           (페이지/데이터베이스를 통합에 "연결" 해야 읽힘)
 * 데이터베이스 속성 (이름은 아래 중 하나면 자동 인식)
 *   제목 속성(필수: 이름이 '버전'이고 v1.2.0 처럼 쓰면 버전으로 사용) / 버전·Ver. / 분류·종류 / 날짜·릴리즈 날짜 / 하이라이트 / 작성자 / 공개(체크박스, 끄면 숨김)
 *   종류: 버그 수정·보안·핫픽스 → 핫픽스, 마이너·소규모·일반 → 패치, 대규모·정식·베타 업데이트·런칭·이벤트 → 업데이트, '개발자 노트' 데이터베이스 → 개발자 노트
 *   본문: 페이지 내용 (제목·목록·인용·코드·구분선 등) → 마크다운으로 변환
 */

const NOTION_VERSION = '2025-09-03'; // 데이터 소스 API (한 데이터베이스에 여러 소스가 있어도 읽힘)
const MAX_BLOCK_FETCH_PER_REQUEST = 12;

type Note = {
  id: string;
  version: string;
  title: string;
  category: 'patch' | 'hotfix' | 'update' | 'dev';
  date: string;
  content: string;
  highlights: string[];
  author: string;
  /** 카드 이미지 (노션 페이지 표지 또는 파일 속성) */
  cover?: string;
  /** 노션 '종류' 원래 이름 (예: 대규모 업데이트) */
  kind?: string;
  notionId?: string;
  url?: string;
  source?: 'firestore' | 'notion';
  updatedAt?: string;
  /** 자동 패치(사이트 수정 모음)로 만든 글 */
  auto?: boolean;
  createdAt?: string;
  /** 보이는 곳: beta(베타 링크만) · main(메인만) · both — 없으면 자동 글은 beta, 나머지는 both */
  channel?: 'beta' | 'main' | 'both';
};

const toIso = (v: any) => (v?.toDate ? v.toDate().toISOString() : typeof v === 'string' ? v : undefined);

async function notionFetch(path: string, token: string, body?: any) {
  const r = await fetch(`https://api.notion.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const json: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.message || `Notion HTTP ${r.status}`);
  return json;
}

function richText(rt: any[] = []): string {
  return rt
    .map((t: any) => {
      let s = String(t?.plain_text ?? '');
      if (!s) return '';
      const a = t?.annotations || {};
      if (a.code) s = `\`${s}\``;
      if (a.bold) s = `**${s}**`;
      if (a.italic) s = `*${s}*`;
      if (a.strikethrough) s = `~~${s}~~`;
      const href = t?.href || t?.text?.link?.url;
      if (href) s = `[${s}](${href})`;
      return s;
    })
    .join('');
}

function blockToMarkdown(b: any, indent = ''): string {
  const t = b?.type;
  const v = b?.[t] || {};
  const text = richText(v.rich_text);
  switch (t) {
    case 'paragraph': return text ? `${indent}${text}` : '';
    case 'heading_1': return `## ${text}`;
    case 'heading_2': return `### ${text}`;
    case 'heading_3': return `#### ${text}`;
    case 'bulleted_list_item': return `${indent}- ${text}`;
    case 'numbered_list_item': return `${indent}1. ${text}`;
    case 'to_do': return `${indent}- ${v.checked ? '[x]' : '[ ]'} ${text}`;
    case 'quote': return `> ${text}`;
    case 'callout': return `> ${v.icon?.emoji ? v.icon.emoji + ' ' : ''}${text}`;
    case 'toggle': return `${indent}- ${text}`;
    case 'code': return '```' + (v.language || '') + '\n' + richText(v.rich_text) + '\n```';
    case 'divider': return '---';
    case 'image': {
      const url = v.type === 'external' ? v.external?.url : v.file?.url;
      return url ? `![${richText(v.caption) || '이미지'}](${url})` : '';
    }
    // 다른 노션 글로 가는 링크 (예: '이 포스트도 함께 살펴보세요') — 사이트가 제목을 붙이고, 누르면 사이트 안, 길게 누르면 노션으로
    case 'link_to_page': {
      const id = String(v.page_id || v.database_id || '').replace(/-/g, '');
      return id ? `${indent}- [노션 글](https://www.notion.so/${id})` : '';
    }
    case 'child_page': return b.id ? `${indent}- [${v.title || '노션 글'}](https://www.notion.so/${String(b.id).replace(/-/g, '')})` : '';
    case 'bookmark':
    case 'link_preview': return v.url ? `[${v.url}](${v.url})` : '';
    default: return text ? `${indent}${text}` : '';
  }
}

const CONTAINER_TYPES = ['bulleted_list_item', 'numbered_list_item', 'to_do', 'toggle', 'callout', 'quote', 'column_list', 'column', 'synced_block', 'paragraph'];
const LIST_LINE = /^\s*(-|\d+\.)\s/;

async function pageMarkdown(pageId: string, token: string): Promise<string> {
  let calls = 0;
  const walk = async (blockId: string, indent: string, depth: number): Promise<string[]> => {
    const lines: string[] = [];
    let cursor: string | undefined;
    let guard = 0;
    let num = 0;
    do {
      if (++calls > 40) break; // 너무 긴 페이지 보호
      const res = await notionFetch(`blocks/${blockId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`, token);
      for (const b of res.results || []) {
        num = b.type === 'numbered_list_item' ? num + 1 : 0;
        let line = blockToMarkdown(b, indent);
        if (b.type === 'numbered_list_item') line = line.replace(/^(\s*)1\./, `$1${num}.`);
        // 열(column)·동기화 블록은 자기 줄 없이 안쪽만
        if (!['column_list', 'column', 'synced_block'].includes(b.type)) lines.push(line);
        if (b.has_children && depth < 3 && CONTAINER_TYPES.includes(b.type)) {
          const isList = ['bulleted_list_item', 'numbered_list_item', 'to_do', 'toggle'].includes(b.type);
          try { lines.push(...(await walk(b.id, isList ? indent + '  ' : indent, depth + 1))); } catch {}
        }
      }
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor && ++guard < 5);
    return lines;
  };
  const lines = await walk(pageId, '', 0);
  // 목록끼리는 붙이고 나머지 블록 사이엔 빈 줄
  return lines
    .filter((l) => l !== '')
    .reduce((acc, line, i, arr) => {
      const isList = LIST_LINE.test(line);
      const prevList = i > 0 && LIST_LINE.test(arr[i - 1]);
      return acc + (i === 0 ? '' : isList && prevList ? '\n' : '\n\n') + line;
    }, '');
}

/** 노션 페이지 표지 → 없으면 파일 속성의 첫 이미지 */
function coverOf(page: any): string {
  const fileUrl = (f: any) => (f?.type === 'external' ? f.external?.url : f?.file?.url) || '';
  const c = fileUrl(page.cover);
  if (c) return c;
  for (const p of Object.values(page.properties || {}) as any[]) {
    if (p?.type === 'files' && p.files?.length) {
      const u = fileUrl(p.files[0]);
      if (u) return u;
    }
  }
  return '';
}

function findProp(props: Record<string, any>, types: string[], names: RegExp) {
  return Object.entries(props).find(([name, p]: [string, any]) => types.includes(p?.type) && names.test(name))?.[1];
}

function propText(p: any): string {
  if (!p) return '';
  switch (p.type) {
    case 'title': return richText(p.title).replace(/\*\*/g, '');
    case 'rich_text': return p.rich_text.map((t: any) => t.plain_text).join('');
    case 'select': return p.select?.name || '';
    case 'status': return p.status?.name || '';
    case 'multi_select': return (p.multi_select || []).map((x: any) => x.name).join(', ');
    case 'people': return (p.people || []).map((x: any) => x.name).filter(Boolean).join(', ');
    case 'number': return p.number != null ? String(p.number) : '';
    case 'date': return p.date?.start || '';
    default: return '';
  }
}

function mapCategory(raw: string, dbName = ''): Note['category'] {
  if (/개발자|dev\s*note/i.test(dbName)) return 'dev';
  const s = raw.toLowerCase();
  if (/핫픽스|hotfix|버그|bug|보안|security|긴급/.test(s)) return 'hotfix';
  if (/마이너|소규모|minor|일반|패치|patch/.test(s)) return 'patch';
  if (/업데이트|update|런칭|launch|이벤트|event/.test(s)) return 'update';
  if (/개발|dev/.test(s)) return 'dev';
  if (/업데이트|update/.test(dbName.toLowerCase())) return 'update';
  return 'patch';
}

const VERSION_RE = /^v?\s*(\d+(?:\.\d+){1,3})\b/i;
const cleanId = (x: string) => {
  const m = x.replace(/-/g, '').match(/[0-9a-f]{32}/i);
  return m ? m[0] : '';
};

/** 데이터베이스 ID → [{ 데이터 소스 ID, 이름 }] */
async function dataSourcesOf(dbId: string, token: string): Promise<{ id: string; name: string }[]> {
  const d = await notionFetch(`databases/${dbId}`, token);
  const dbTitle = richText(d.title).replace(/\*\*/g, '');
  return (d.data_sources || []).map((x: any) => ({ id: x.id, name: `${dbTitle} ${x.name || ''}`.trim() }));
}

/** 설정한 ID 들(데이터베이스 또는 상위 페이지) → 읽을 데이터 소스 목록 */
async function resolveSources(ids: string[], token: string) {
  const out: { id: string; name: string }[] = [];
  for (const id of ids) {
    try {
      out.push(...(await dataSourcesOf(id, token)));
      continue;
    } catch { /* 데이터베이스가 아니면 페이지로 보고 안의 데이터베이스를 찾음 */ }
    const kids = await notionFetch(`blocks/${id}/children?page_size=100`, token);
    for (const b of kids.results || []) {
      if (b.type !== 'child_database') continue;
      if (!/패치|업데이트|개발자|patch|update|release|릴리즈/i.test(b.child_database?.title || '')) continue;
      try { out.push(...(await dataSourcesOf(b.id, token))); } catch { /* 연결 안 된 데이터베이스는 건너뜀 */ }
    }
  }
  return out;
}

async function loadNotionNotes(db: any): Promise<{ notes: Note[]; error?: string; enabled: boolean }> {
  const token = process.env.NOTION_TOKEN;
  const ids = String(process.env.NOTION_PATCH_NOTES_DB || '').split(/[\s,]+/).map(cleanId).filter(Boolean);
  if (!token || !ids.length) return { notes: [], enabled: false };
  try {
    const sources = await resolveSources(ids, token);
    if (!sources.length) throw new Error('읽을 수 있는 데이터베이스가 없어요 (통합 연결을 확인하세요)');
    const pages: { page: any; src: string }[] = [];
    for (const src of sources) {
      let cursor: string | undefined;
      let guard = 0;
      do {
        const res = await notionFetch(`data_sources/${src.id}/query`, token, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
        (res.results || []).forEach((page: any) => pages.push({ page, src: src.name }));
        cursor = res.has_more ? res.next_cursor : undefined;
      } while (cursor && ++guard < 5);
    }

    const notes: Note[] = [];
    let fetched = 0;
    for (const { page, src } of pages) {
      if (page.object !== 'page' || page.archived || page.in_trash) continue;
      const props = page.properties || {};
      const publish = findProp(props, ['checkbox'], /공개|게시|publish|visible/i);
      if (publish && publish.checkbox === false) continue;
      const titleEntry = Object.entries(props).find(([, p]: [string, any]) => p?.type === 'title') as [string, any] | undefined;
      const titleText = propText(titleEntry?.[1]).trim();
      if (!titleText) continue;
      const kindRaw = propText(findProp(props, ['select', 'status', 'multi_select'], /분류|카테고리|category|type|유형|종류/i));
      const kinds = kindRaw.split(', ').filter(Boolean);
      const category = mapCategory(kinds[0] || '', src);
      // 버전: 버전 속성 → 제목이 'v1.2.0' 꼴이면 제목에서
      let version = propText(findProp(props, ['rich_text', 'number', 'select', 'multi_select'], /버전|version|^ver/i)).split(', ')[0].trim();
      const titleVer = titleText.match(VERSION_RE);
      if (!version && titleVer) version = titleVer[1];
      version = version.replace(/^v\s*/i, '');
      // 제목이 버전뿐이면 종류(예: 대규모 업데이트)를 제목으로
      const titleIsVersionOnly = !!titleVer && titleText.replace(VERSION_RE, '').trim().replace(/^[-–—:·|]\s*/, '') === '';
      const titleRest = titleVer ? titleText.replace(VERSION_RE, '').trim().replace(/^[-–—:·|]\s*/, '') : titleText;
      const title = titleIsVersionOnly
        ? (kinds[0] || (category === 'dev' ? '개발자 노트' : category === 'hotfix' ? '핫픽스' : category === 'update' ? '업데이트' : '패치노트'))
        : titleRest || titleText;
      const date = (propText(findProp(props, ['date'], /날짜|date|배포|게시일|릴리즈|release/i)) || page.created_time || '').slice(0, 10);
      const highlightsRaw = propText(findProp(props, ['rich_text', 'multi_select'], /하이라이트|요약|highlight|주요/i));
      const highlights = highlightsRaw.split(/\n|,|·/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
      const author = propText(findProp(props, ['rich_text', 'people', 'select'], /작성자|author|글쓴이/i)) || '운영진';

      // 본문은 마지막 수정 시각이 바뀐 페이지만 다시 읽음 (Firestore 캐시)
      const cacheRef = db.collection('notion_cache').doc(page.id);
      const cache = (await cacheRef.get()).data();
      // 노션에 올린 이미지 주소는 1시간 뒤 만료 → 이미지가 있는 본문은 50분마다 새로 읽음
      const hasNotionFiles = /amazonaws\.com|notion-static|prod-files/.test(cache?.markdown || '');
      const stale = hasNotionFiles && Date.now() - Date.parse(cache?.updatedAt || '0') > 50 * 60 * 1000;
      const CACHE_V = 2; // 2: 노션 글 링크(link_to_page) 포함
      let content = cache?.lastEdited === page.last_edited_time && !stale && cache?.v === CACHE_V ? cache?.markdown || '' : null;
      if (content === null) {
        if (fetched >= MAX_BLOCK_FETCH_PER_REQUEST) {
          content = cache?.markdown || '';
        } else {
          fetched++;
          content = await pageMarkdown(page.id, token);
          await cacheRef.set({ lastEdited: page.last_edited_time, markdown: content, updatedAt: new Date().toISOString(), v: CACHE_V });
        }
      }

      notes.push({
        id: `notion-${page.id.replace(/-/g, '')}`,
        version: version || '0.0.0',
        title,
        category,
        date,
        content: content || '',
        highlights,
        author,
        cover: coverOf(page) || undefined,
        kind: kinds[0] || undefined,
        notionId: page.id.replace(/-/g, ''),
        // 원문 보기: 웹에 공개된 주소가 있으면 그걸로
        url: page.public_url || page.url || undefined,
        source: 'notion',
        updatedAt: page.last_edited_time,
      });
    }
    return { notes, enabled: true };
  } catch (e: any) {
    return { notes: [], enabled: true, error: e?.message || String(e) };
  }
}


/* ── 사이트 수정 모음 → 자동 버전 + '패치 진행 사항 안내' 공지 ──
 * 패치노트를 따로 쓰지 않고 올린 수정(GitHub 커밋)이 의미 있는 것 10개 이상 쌓이면(또는 7일이 지나면), 마지막 수정 뒤 20분 동안 더 없을 때 한 번에:
 *  - 지난 자동 패치에서 추가했다가 이번에 없앤 기능은 그 버전 글에 취소선 + (v새버전에서 제거)
 *  - 버전: 관리자가 낸 버전(예: 1.2.0) 뒤에 '+빌드 번호'만 하나씩 올림 → 1.2.0+1, 1.2.0+2 … (새 버전을 내면 그 버전+0 부터 다시)
 *  - 패치노트 글(patch_notes, auto) + 띠 공지([안내] 11/20(금) 19:22 패치 진행 사항 안내)
 * 처음 켤 때는 지난 24시간 수정부터 */
const REPO = 'pizzahutofficialnoreply-hub/uzuhama3';
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const kstParts = (ms: number) => { const d = new Date(ms + 9 * 3600000); return { md: `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW[d.getUTCDay()]})`, hm: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`, day: d.toISOString().slice(0, 10) }; };
/** 자동 버전: 0.0.0+N 형식 — 앞(0.0.0)은 관리자가 낸 버전 그대로, 뒤 빌드 번호만 +1 */
export function bumpVersion(base: string, _kind?: 'feature' | 'fix'): string {
  const [core, build] = String(base || '1.0.0').split('+');
  const p = core.split('.').map((x) => Number(x) || 0).slice(0, 3);
  while (p.length < 3) p.push(0);
  return `${p.join('.')}+${(Number(build) || 0) + 1}`;
}
const VER_RE = /^\d+(\.\d+)+(\+\d+)?$/;

/**
 * 자동 공지·자동 패치가 쓰는 작업 기록(마지막 커밋, 만드는 중 표시 등)은 config/auto_state 에 따로
 *  config/system 은 열려 있는 모든 방문자 기기가 실시간으로 지켜봐서, 여기에 쓸 때마다 기기 수만큼 읽기가 나감
 *  → 방문자에게 보여 줄 것(공지 목록·앱 버전)만 config/system 에 쓰고, 작업 기록은 아무도 안 지켜보는 문서에
 */
type AutoCtx = { sys: any; st: any };
const stateRef = (db: any) => db.collection('config').doc('auto_state');
async function loadAutoCtx(db: any): Promise<AutoCtx> {
  const [a, b] = await db.getAll(db.collection('config').doc('system'), stateRef(db));
  return { sys: a.data() || {}, st: b.data() || {} };
}

/** 한 번만: 예전 방식(1.2.1, 1.2.0.1 …)으로 붙은 자동 버전을 0.0.0+N 으로 바꿈 (패치노트 글·띠 공지·사이트 버전) */
async function migrateAutoVersions(db: any, notes: Note[], ctx: AutoCtx) {
  if ((ctx.st.autoHotfix?.verScheme ?? ctx.sys.autoHotfix?.verScheme) === 2) return;
  const ref = db.collection('config').doc('system');
  const sys = ctx.sys;
  const snap = await db.collection('patch_notes').get();
  const all = snap.docs.map((d: any) => ({ id: d.id, ref: d.ref, ...d.data() }));
  const autos = all.filter((n: any) => n.auto).sort((a: any, b: any) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const manual = [...all, ...notes].filter((n: any) => !n.auto && !/^auto-/.test(String(n.id || '')) && n.category !== 'dev' && VER_RE.test(String(n.version || '')) && n.version !== '0.0.0')
    .map((n: any) => String(n.version).split('+')[0]).sort((a: string, b: string) => verCmp(b, a))[0] || '1.0.0';
  const map: Record<string, string> = {};
  let n = 0;
  for (const a of autos) {
    const nv = `${manual.split('.').slice(0, 3).join('.')}+${++n}`;
    map[a.version] = nv;
    const swap = (t: any) => typeof t === 'string' ? t.split(`v${a.version}`).join(`v${nv}`).split(`patch-v${a.version}`).join(`patch-v${nv}`) : t;
    const { id, ref: r, ...data } = a;
    await db.collection('patch_notes').doc(`auto-${nv}`).set({ ...data, version: nv, content: swap(data.content), title: swap(data.title), updatedAt: new Date().toISOString() });
    if (id !== `auto-${nv}`) await r.delete();
  }
  const fix = (t: any) => { let x = t; for (const [o, v] of Object.entries(map)) x = typeof x === 'string' ? x.split(`v${o}`).join(`v${v}`).split(`patch-v${o}`).join(`patch-v${v}`).split(`auto-hotfix-${o}`).join(`auto-hotfix-${v}`) : x; return x; };
  const noticeList = (Array.isArray(sys.noticeList) ? sys.noticeList : []).map((x: any) => (String(x?.id || '').startsWith('auto') ? JSON.parse(fix(JSON.stringify(x))) : x));
  const last = autos.length ? map[autos[autos.length - 1].version] : null;
  await ref.set({ noticeList, ...(last ? { appVersion: last } : {}) }, { merge: true });
  await stateRef(db).set({ autoHotfix: { ...(ctx.st.autoHotfix || sys.autoHotfix || {}), ...(last ? { version: last } : {}), verScheme: 2 } }, { merge: true });
}
export function hotfixNoticeBody(ver: string, at: number, points: string[]) {
  const { md, hm } = kstParts(at);
  return [
    `${md} 진행된 패치 관련 내용을 안내해 드려요.`,
    '',
    `**■ ${md} 패치 진행 사항 안내 (v${ver})**`,
    `◆ 패치 일시 : ${md} ${hm} 경`,
    '◆ 패치 내용',
    ...points.map((x) => `- ${x}`),
    '',
    '아울러 겪고 계신 오류가 있다면 번거로우시겠지만, 설정 → 의견 보내기로 겪으신 현상과 기기 정보를 자세히 남겨 주시면 조치에 큰 도움이 돼요.',
    '',
    '✓ [의견 보내기로 이동하기](app://의견)',
    `✓ [v${ver} 패치노트 보기](/patch-v${ver})`,
    '',
    '앞으로 더욱 안정적인 서비스를 위해 노력할게요.',
    '감사합니다.',
  ].join('\n');
}
type PrevAuto = { version: string; points: string[] };
async function hotfixPoints(subjects: string[], prev: PrevAuto[] = []): Promise<{ points: string[]; kind: 'feature' | 'fix'; ai: boolean; removed: { version: string; point: string }[] }> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (apiKey) {
    const prompt = `팬 사이트 "우주하마 방송 예측"에 올린 수정 기록(개발자 메모)이야. 방문자에게 보여 줄 '패치 내용' 목록으로 바꿔 줘.
규칙:
- 방문자가 느낄 수 있는 변화만, 2~8줄. 각 줄은 40자 안팎, "~ 개선", "~ 수정", "~ 추가"처럼 끝내기 (예: "쇼츠 공유 글에 방송일·게임 링크 추가", "검색 결과가 늦게 뜨는 현상 수정").
- 관리자 화면·서버·DB 사용량·내부 점검 같은 건 합쳐서 "서비스 안정성 개선" 한 줄로.
- 메모에 없는 내용은 지어내지 마. 이모지 없이.
- kind: 방문자가 쓸 새 기능이 생겼으면 "feature", 고치기·다듬기만이면 "fix".
- removed: 아래 '지난 패치 내용' 중 이번 수정 기록으로 없앤(되돌린·삭제한) 기능이 있으면 그 줄을 글자 그대로. 확실할 때만, 없으면 빈 목록.
JSON 으로만: {"kind":"feature|fix","points":["..."],"removed":[{"version":"1.2.0+3","point":"지난 줄 그대로"}]}

지난 패치 내용:
${prev.map((p) => p.points.map((x) => `- v${p.version}: ${x}`).join('\n')).join('\n').slice(0, 3000) || '(없음)'}

수정 기록:
${subjects.map((x) => `- ${x}`).join('\n').slice(0, 8000)}`;
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      for (const m of ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-latest']) {
        try {
          const r = await ai.models.generateContent({ model: m, contents: prompt, config: { responseMimeType: 'application/json', temperature: 0.2, httpOptions: { timeout: 20000 } } });
          const j = JSON.parse(r.text || '{}');
          const pts = (j.points || []).map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 8);
          const removed = (Array.isArray(j.removed) ? j.removed : []).map((x: any) => ({ version: String(x?.version || ''), point: String(x?.point || '').trim() }))
            .filter((x: any) => prev.some((p) => p.version === x.version && p.points.includes(x.point)));
          if (pts.length) return { points: pts, kind: j.kind === 'feature' ? 'feature' : 'fix', ai: true, removed };
        } catch { /* 다음 모델 */ }
      }
    } catch { /* */ }
  }
  // AI 가 안 되면 메모 첫 줄을 그대로 (쉼표·/ 로 나눈 것)
  const pts = [...new Set(subjects.flatMap((x) => x.split(/\s*[,/]\s+|:\s+/)).map((x) => x.trim()).filter((x) => x.length >= 4))].slice(0, 8);
  return { points: pts.length ? pts : ['서비스 안정성 개선'], kind: subjects.some((x) => /추가|새 |새로|만들/.test(x)) ? 'feature' : 'fix', ai: false, removed: [] };
}
async function maybeHotfix(db: any, notes: Note[], ctx: AutoCtx) {
  try { await migrateAutoVersions(db, notes, ctx); } catch (e) { console.warn('[patch-notes] version migrate failed:', e); }
  const ref = db.collection('config').doc('system');
  const sref = stateRef(db);
  const sys = ctx.sys;
  if (sys.autoHotfixEnabled === false) return;
  const st = { verScheme: 2, ...(ctx.st.autoHotfix || sys.autoHotfix || {}) };
  if (st.pending && Date.now() - Date.parse(st.at || '0') < 3 * 60000) return;
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'uzuhama-site' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}/commits?sha=main&per_page=100`, { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return;
  const list = ((await r.json()) || []) as any[];
  if (!list.length) return;
  const head = list[0].sha;
  // 처음 켤 때는 지난 24시간 수정부터
  const idx = st.lastSha ? list.findIndex((c) => c.sha === st.lastSha) : -1;
  const fresh = st.lastSha
    ? (idx >= 0 ? list.slice(0, idx) : list)
    : list.filter((c) => Date.now() - Date.parse(c.commit?.author?.date || '') < 24 * 3600000);
  const msgs = fresh
    .map((c) => ({ subject: String(c.commit?.message || '').split('\n')[0].trim(), at: Date.parse(c.commit?.author?.date || c.commit?.committer?.date || '') }))
    .filter((c) => c.subject && !/^(tmp|임시|wip|merge)\b|임시 확인|임시 점검|^Merge |\[노트 제외\]|그림판 스타일|화면 스타일 '그림판'/i.test(c.subject));
  // 관리자가 직접 낸 버전 글(1.3.0 등, 메인만 낸 급한 수정은 빼고)보다 앞선 수정은 그 글에 이미 들어 있음 → 자동 패치로 또 쓰지 않음
  const releasedAt = Math.max(0, ...notes.filter((n) => !n.auto && n.category !== 'dev' && n.channel !== 'main' && n.source === 'firestore' && n.createdAt).map((n) => Date.parse(n.createdAt!) || 0));
  if (releasedAt) for (let i = msgs.length - 1; i >= 0; i--) if ((msgs[i].at || 0) <= releasedAt) msgs.splice(i, 1);
  if (!msgs.length) { if (idx !== 0) await sref.set({ autoHotfix: { ...st, lastSha: head } }, { merge: true }); return; }
  const newest = Math.max(...msgs.map((m) => m.at || 0));
  if (Date.now() - newest < 20 * 60000) return; // 아직 수정 중일 수 있음
  // 조금씩 자주 말고 적당히 쌓였을 때 한 번에: 의미 있는 수정 10개 이상, 또는 가장 오래된 수정이 7일 넘게 기다렸을 때
  const oldest = Math.min(...msgs.map((m) => m.at || Date.now()));
  if (msgs.length < 10 && Date.now() - oldest < 7 * 864e5) return;
  await sref.set({ autoHotfix: { ...st, pending: true, at: new Date().toISOString() } }, { merge: true });
  try {
    // 지난 자동 패치 (최근 6개): 이번에 없앤 기능이 있으면 그 줄에 취소선
    // (복합 색인 없이: 자동 글만 받아 여기서 정렬)
    const prevSnap = await db.collection('patch_notes').where('auto', '==', true).get().catch(() => null);
    const prevDocs = (prevSnap?.docs || []).map((d: any) => ({ ref: d.ref, ...d.data() })).sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 6);
    const prev: PrevAuto[] = prevDocs.map((d: any) => ({ version: String(d.version), points: String(d.content || '').split('\n').filter((x: string) => /^- (?!~~)/.test(x)).map((x: string) => x.slice(2).trim()) }));
    const hp = await hotfixPoints(msgs.map((m) => m.subject).reverse(), prev);
    const { points, ai } = hp;
    const kind: 'feature' | 'fix' = hp.kind;
    // 기준: 가장 높은 버전 (관리자가 새 버전을 냈으면 그 버전+1, 아니면 지난 자동 버전의 빌드 번호 +1)
    // (메인만 낸 급한 수정 버전은 빼고: 베타는 베타 흐름대로 1.3.0+N …)
    const base = [st.version, ...notes.filter((n) => n.category !== 'dev' && n.channel !== 'main' && VER_RE.test(n.version) && n.version !== '0.0.0').map((n) => n.version)]
      .filter(Boolean).sort((a, b) => verCmp(String(b), String(a)))[0] || '1.0.0';
    const ver = bumpVersion(String(base), kind);
    const { md, hm, day } = kstParts(newest);
    const content = [`## ${md} 패치 (v${ver})`, '', `패치 일시: ${md} ${hm} 경`, '', ...points.map((x) => `- ${x}`), '', '겪고 계신 오류는 설정 → 의견 보내기로 알려 주세요.'].join('\n');
    await db.collection('patch_notes').doc(`auto-${ver}`).set({
      version: ver, title: `${md} 패치 진행 사항`, category: kind === 'feature' ? 'patch' : 'hotfix', date: day, content, highlights: points.slice(0, 3),
      author: '운영진', auto: true, channel: 'beta', commits: msgs.length, ai, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    const notice = {
      id: `auto-hotfix-${ver}`, title: `${md} ${hm} 패치 진행 사항 안내`, content: hotfixNoticeBody(ver, newest, points),
      type: 'small', prefix: '[안내]', date: day, active: true, dismissMode: 'permanent',
      links: [{ title: '의견 보내기', url: 'app://의견' }, { title: '패치노트 보기', url: `/patch-v${ver}` }],
    };
    // 없앤 기능: 그 버전 패치노트의 해당 줄을 ~~취소선~~ + (v새버전에서 제거)
    for (const rm of hp.removed || []) {
      const d = prevDocs.find((x: any) => String(x.version) === rm.version);
      if (!d) continue;
      const nc = String(d.content || '').split('\n').map((x: string) => (x === `- ${rm.point}` ? `- ~~${rm.point}~~ (v${ver}에서 제거)` : x)).join('\n');
      const hl = (Array.isArray(d.highlights) ? d.highlights : []).filter((x: string) => x !== rm.point); // 요약 줄(글자 그대로 보임)에서는 빼기만
      if (nc !== d.content) await d.ref.set({ content: nc, highlights: hl, updatedAt: new Date().toISOString() }, { merge: true });
    }
    const cur = (await ref.get()).data() || {};
    const others = (Array.isArray(cur.noticeList) ? cur.noticeList : []).filter((n: any) => !String(n?.id || '').startsWith('auto-hotfix'));
    await ref.set({ noticeList: [notice, ...others], appVersion: ver }, { merge: true });
    await sref.set({ autoHotfix: { verScheme: 2, lastSha: head, version: ver, at: new Date().toISOString(), pending: false, ai } }, { merge: true });
  } catch (e) {
    await sref.set({ autoHotfix: { ...st, pending: false, at: new Date().toISOString() } }, { merge: true });
    throw e;
  }
}

/* ── 새 패치노트가 나오면 자동 공지 (config/system.noticeList) ── */
const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const verCmp = (a: string, b: string) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });

async function aiSummary(note: Note): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return [];
  const prompt = `아래는 팬 사이트 "우주하마 방송 예측"의 v${note.version} 패치노트야. 방문자에게 띠 공지로 보여 줄 주요 변경점을 3~5개, 각 25자 안팎의 짧은 한국어 문장(해요체, 이모지 없이)으로 뽑아 줘. 본문에 없는 내용은 지어내지 마.
JSON 으로만: {"points":["..."]}

제목: ${note.title}
${note.highlights.length ? `하이라이트: ${note.highlights.join(' / ')}\n` : ''}본문:
${String(note.content || '').slice(0, 9000)}`;
  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey });
    for (const m of [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest'].filter(Boolean) as string[]) {
      try {
        const r = await ai.models.generateContent({ model: m, contents: prompt, config: { responseMimeType: 'application/json', temperature: 0.2, httpOptions: { timeout: 20000 } } });
        const pts = (JSON.parse(r.text || '{}').points || []).map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 5);
        if (pts.length) return pts;
      } catch { /* 다음 모델 */ }
    }
  } catch { /* AI 없이 */ }
  return [];
}

/** 본문에서 '하이라이트'·'주요' 아래 목록 (없으면 앞쪽 목록 5개) */
function bulletsOf(md: string): string[] {
  const lines = String(md || '').split('\n');
  const clean = (l: string) => l.replace(/^\s*[-*]\s+/, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
  const h = lines.findIndex((l) => /^#{1,4}\s.*(하이라이트|주요|요약|highlight)/i.test(l));
  const from = h >= 0 ? lines.slice(h + 1) : lines;
  const out: string[] = [];
  for (const l of from) {
    if (h >= 0 && /^#{1,4}\s/.test(l) && out.length) break;
    if (/^\s*[-*]\s+/.test(l)) out.push(clean(l));
    if (out.length >= 5) break;
  }
  return out.filter(Boolean);
}
const noticeBody = (version: string, points: string[], ai: boolean) => [
  `우주하마 방송 예측이 **v${version}**(으)로 업데이트됐어요.`,
  points.length ? `**주요 업데이트**\n\n${points.map((p) => `- ${p}`).join('\n')}` : '',
  '지금 바로 사용해 보세요!',
].filter(Boolean).join('\n\n');

async function maybeAnnounce(db: any, notes: Note[], ctx: AutoCtx) {
  const today = kstToday();
  const latest = notes
    .filter((n) => n.category !== 'dev' && !n.auto && /^\d+(\.\d+)+$/.test(n.version) && n.version !== '0.0.0' && (!n.date || n.date <= today))
    .sort((a, b) => verCmp(b.version, a.version))[0];
  if (!latest) return;
  const ref = db.collection('config').doc('system');
  const sref = stateRef(db);
  const sys = ctx.sys;
  const prev = ctx.st.autoPatchNotice || sys.autoPatchNotice || {};
  // 이미 띄운 자동 공지의 '(AI 요약)' 표시 빼기
  if ((sys.noticeList || []).some((n: any) => String(n?.id || '').startsWith('auto-patch') && String(n?.content || '').includes(' (AI 요약)'))) {
    await ref.set({ noticeList: sys.noticeList.map((n: any) => (String(n?.id || '').startsWith('auto-patch') ? { ...n, content: String(n.content || '').replace(' (AI 요약)', '') } : n)) }, { merge: true });
    sys.noticeList = sys.noticeList.map((n: any) => (String(n?.id || '').startsWith('auto-patch') ? { ...n, content: String(n.content || '').replace(' (AI 요약)', '') } : n));
  }
  // 같은 버전인데 AI 요약을 못 만들었으면 몇 번 더 시도 (그사이엔 본문의 하이라이트로)
  const hasNotice = (sys.noticeList || []).some((n: any) => n?.id === `auto-patch-${latest.version}`);
  const retry = hasNotice && prev.version === latest.version && prev.ai === false && Number(prev.retries || 0) < 6
    && Date.now() - Date.parse(prev.at || '0') > 20 * 60 * 1000;
  if (prev.version && verCmp(latest.version, prev.version) <= 0 && !retry) return;
  if (prev.pending && Date.now() - Date.parse(prev.at || '0') < 2 * 60 * 1000) return; // 다른 요청이 만드는 중
  // 처음 켤 때 오래된 패치노트는 공지하지 않음 (2주 이내만)
  if (!prev.version && latest.date && Date.now() - Date.parse(latest.date) > 14 * 86400000) {
    await sref.set({ autoPatchNotice: { version: latest.version, at: new Date().toISOString(), skipped: true } }, { merge: true });
    return;
  }
  await sref.set({ autoPatchNotice: { version: latest.version, at: new Date().toISOString(), pending: true } }, { merge: true });

  let points = await aiSummary(latest);
  const ai = points.length > 0;
  if (!points.length) points = latest.highlights.slice(0, 5);
  if (!points.length) points = bulletsOf(latest.content);
  if (retry) {
    // 이미 띄운 공지의 내용만 바꿈 (닫은 사람은 그대로 닫힌 채)
    const cur = (await ref.get()).data() || {};
    const list = (Array.isArray(cur.noticeList) ? cur.noticeList : []).map((n: any) => (n?.id === `auto-patch-${latest.version}`
      ? { ...n, content: noticeBody(latest.version, points, ai), links: [{ title: '패치노트 읽기', url: `/patch-v${latest.version}` }] }
      : n));
    await ref.set({ noticeList: list }, { merge: true });
    await sref.set({ autoPatchNotice: { version: latest.version, at: new Date().toISOString(), ai, retries: Number(prev.retries || 0) + 1, pending: false } }, { merge: true });
    return;
  }
  const titleHasVer = new RegExp(`v?\\s*${latest.version.replace(/\./g, '\\.')}`).test(latest.title);
  const title = titleHasVer ? latest.title : `v${latest.version} ${latest.title || '패치노트'}`;
  const content = noticeBody(latest.version, points, ai);
  const notice = {
    id: `auto-patch-${latest.version}`,
    title,
    content,
    type: 'small',
    prefix: '[업데이트]',
    date: today,
    active: true,
    links: [{ title: '패치노트 읽기', url: `/patch-v${latest.version}` }],
    dismissMode: 'permanent',
  };
  const fresh = (await ref.get()).data() || {};
  const list = (Array.isArray(fresh.noticeList) ? fresh.noticeList : []).filter((n: any) => !String(n?.id || '').startsWith('auto-patch'));
  await ref.set({ noticeList: [notice, ...list], appVersion: latest.version }, { merge: true });
  await sref.set({ autoPatchNotice: { version: latest.version, at: new Date().toISOString(), ai } }, { merge: true });
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { db } = await import('./_firebase.js');
    const snap = await db.collection('patch_notes').get();
    const fsNotes: Note[] = snap.docs.map((d: any) => {
      const x = d.data() || {};
      return {
        id: d.id,
        version: x.version || '0.0.0',
        title: x.title || '패치노트',
        category: x.category || 'patch',
        date: x.date || '',
        content: x.content || '',
        highlights: Array.isArray(x.highlights) ? x.highlights : [],
        author: x.author || '운영진',
        ...(x.kind ? { kind: x.kind } : {}),
        ...(x.auto ? { auto: true } : {}),
        ...(x.channel ? { channel: x.channel } : {}),
        source: 'firestore',
        updatedAt: toIso(x.updatedAt) || toIso(x.createdAt),
        ...(x.createdAt ? { createdAt: toIso(x.createdAt) } : {}),
      };
    });

    const notion = await loadNotionNotes(db);
    // 같은 글이 양쪽에 있으면:
    //  - 패치노트(개발일지 말고)는 같은 버전이면 Notion 쪽
    //  - 개발일지는 버전이 같아도 여러 개일 수 있음 → 같은 번호(#6 = #06)일 때만 겹침, 이때는 사이트에서 새로 쓴 쪽(Firestore)
    //    (예전엔 버전만 보고 겹친다고 봐서, Notion 에 1.0.0·1.1.0 이 있으면 그 버전 개발일지를 새로 올려도 안 보였음)
    const devNo = (n: Note) => { const m = String(n.title || '').match(/#\s*0*(\d+)/); return m ? Number(m[1]) : null; };
    const isDev = (n: Note) => n.category === 'dev';
    const notionVersions = new Set(notion.notes.filter((n) => !isDev(n)).map((n) => n.version).filter((v) => v && v !== '0.0.0'));
    const fsDevNos = new Set(fsNotes.filter(isDev).map(devNo).filter((x) => x != null));
    const merged = [
      ...fsNotes.filter((n) => isDev(n) || !notionVersions.has(n.version)),
      ...notion.notes.filter((n) => !(isDev(n) && devNo(n) != null && fsDevNos.has(devNo(n)))),
    ]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.version || '').localeCompare(a.version || '', undefined, { numeric: true }));

    // 새 패치노트 → 자동 공지 (실패해도 목록은 그대로)
    // (공지 확인은 정기 실행이 ?announce=1 로 부를 때만 — 방문자 요청마다 설정 문서를 읽지 않게)
    if (req.query?.announce) {
      // 설정·작업 기록은 한 번에 읽어 둘이 같이 씀 (읽기 2번)
      let ctx: AutoCtx | null = null;
      try { ctx = await loadAutoCtx(db); } catch (e) { console.warn('[patch-notes] state read failed:', e); }
      if (ctx) {
        try { await maybeAnnounce(db, merged, ctx); } catch (e) { console.warn('[patch-notes] announce failed:', e); }
        // (자동 패치는 공지 목록을 쓰기 직전에 다시 읽어서, 위 공지가 바꾼 목록을 덮어쓰지 않음)
        try { await maybeHotfix(db, merged, ctx); } catch (e) { console.warn('[patch-notes] hotfix failed:', e); }
      }
    }

    // 모든 패치노트 끝의 '프리뷰 웹사이트 (Developer Beta)' 줄은 빼고 보냄 (퍼블릭 베타 줄은 그대로)
    for (const n of merged as any[]) if (typeof n.content === 'string' && /Developer Beta/.test(n.content)) n.content = n.content.split('\n').filter((l: string) => !/Developer Beta/.test(l)).join('\n');
    // 방문자마다 패치노트 문서 전체를 읽지 않게 CDN 에 30분 보관
    // 방문자마다 패치노트 문서 전체를 읽지 않게 CDN 에 6시간 보관 (새 글은 관리자가 올리면 앱이 ?t= 로 새로 받음)
    res.setHeader('Cache-Control', req.query?.announce ? 'no-store' : req.query?.t ? 'public, s-maxage=60' : 'public, s-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).json({
      notes: merged,
      counts: { firestore: fsNotes.length, notion: notion.notes.length },
      notion: { enabled: notion.enabled, error: notion.error || null },
    });
  } catch (e: any) {
    console.error('[patch-notes] failed:', e);
    return res.status(500).json({ error: e?.message || String(e) });
  }
}
