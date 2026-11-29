/**
 * 검색 탭이 만든 영상 정보(몰아보기면 모든 방송·게임을 합친 것)를 다른 곳에서 같이 쓰기
 *  - 재생목록 안 카드가 같은 영상을 '그 방송 하나'로 잘못 보여 주지 않게
 */
let byId = new Map<string, any>();
export function setVideos(list: any[], idOf: (v: any) => string) {
  const m = new Map<string, any>();
  for (const v of list || []) { const id = idOf(v); if (id && !m.has(id)) m.set(id, v); }
  byId = m;
}
export const getVideo = (id: string) => byId.get(id) || null;
