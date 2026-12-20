/**
 * 생방송 다시보기 제목 통일
 *  - '우주하마 생방송!' 처럼 날짜·[다시보기]·우주하마·생방송 말고는 내용이 없는 제목 → 'YYYY.MM.DD 생방송'
 *  - 옛날 방송처럼 방제가 따로 있는 제목은 그대로 (게임 이름을 덧붙이지 않음)
 */
export function isGenericLiveTitle(t: string): boolean {
  const rest = String(t || '')
    .replace(/\[?\s*다시\s*보기\s*\]?/g, ' ')
    .replace(/\d{2,4}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*[.일]?/g, ' ')
    .replace(/\b\d{6,8}\b/g, ' ')
    .replace(/우주\s*하마|생방송|생방|라이브|live|풀영상|풀버전/gi, ' ')
    .replace(/[\s!?.,·~\-_()[\]{}|:'"]+/g, '');
  return rest.length === 0;
}
/** 방송 기록의 게임 이름들 → '게임A' · '게임A, 게임B' · '게임A 외 2개' */
export function gamesLabel(log: any): string {
  const names: string[] = (Array.isArray(log?.games) ? log.games : []).map((g: any) => String(g?.name || '').trim()).filter(Boolean);
  if (!names.length && log?.game) names.push(...String(log.game).split(/[,，]/).map((x) => x.trim()).filter(Boolean));
  const uniq = [...new Set(names)];
  if (!uniq.length) return '';
  return uniq.length <= 2 ? uniq.join(', ') : `${uniq[0]} 외 ${uniq.length - 1}개`;
}
/** games: 방제가 없는 생방송에 날짜 대신 쓸 게임 이름 (날짜는 카드 아래에 따로 나옴) */
export function liveTitle(title: string | undefined | null, date: string | undefined | null, games?: string): string {
  const t = String(title || '').trim();
  if (t && !isGenericLiveTitle(t)) return t;
  if (games) return `${games} 생방송`;
  return date ? `${String(date).slice(0, 10).replace(/-/g, '.')} 생방송` : '생방송';
}
