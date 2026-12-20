export const DEFAULT_PREFACE_TEMPLATE = `### 📖 서비스 이용 일러두기

본 사이트는 스트리머 **우주하마**의 생방송 데이터를 통계적으로 분석하여 방송 유력 시간대 및 패턴을 제공하는 비공식 팬 통계 팬사이트예요.

- **데이터 수집 기준**:
  치지직(CHZZK) 및 유튜브(YouTube) 공식 공개 방송 일지와 아카이브를 바탕으로 2023년 이후 데이터를 실시간 집계해요.

- **확률 산출 및 예측**:
  요일별 패턴 가중치, 최근 30일/90일 방송 주기, 휴방 간격 및 최근 영상 업로드 여부 등을 복합 연산하여 산출되는 **통계적 추정치**예요.
  실제 스트리머의 개인 일정이나 당일 컨디션에 따라 실제 방송 시간은 변동될 수 있어요.

- **실시간 데이터 제보 및 심사**:
  유저분들께서 제보해주신 방송 일지는 데이터 무결성을 위해 운영진 심사를 거쳐 승인 후 반영돼요.

- **알림 및 개인정보**:
  PWA 웹 푸시 알림 설정 및 테마 설정은 브라우저 로컬 저장소에 안전하게 유지되며, 불필요한 개인 식별 정보를 수집하지 않아요.`;

/**
 * 예전엔 검색·기록·분석 탭과 홈 맨 아래에 따로 있던 안내 → 일러두기 끝에 항상 붙음
 * (설정 › 일러두기, 그리고 내용이 {{일러두기}} 인 공지에 똑같이 보임)
 */
export function siteNoticesMd(firstYear = '2016') {
  return `---

**과거 데이터 안내:** 본 사이트의 데이터 중 ${firstYear}~2025년 데이터는 스프레드시트와 우주하마 공식 팬카페 자료를 참고해 정리한 것으로, 일부 누락되거나 잘못된 정보가 있을 수 있어요. (또한 ${firstYear}~2025년 데이터에는 쇼츠 영상 정보가 포함되지 않아요)

**정렬 기준:** 업로드 최신순은 유튜브에 올린 날, 방송일 최신순은 방송한 날(생방일) 기준이에요. 생방이 확인되지 않은 영상은 유튜브에 올린 날 기준이에요.

**연결 정보:** 연결된 생방송이나 생방일이 실제와 다를 수 있어요. 틀린 곳을 보시면 영상 카드의 ⋮ › 신고로 정보 수정을 요청해 주세요.

**YouTube 정보:** 영상·썸네일·제목은 [YouTube](https://www.youtube.com/)에서 가져와요 (YouTube API 서비스). 이용하시면 [YouTube 서비스 약관](https://www.youtube.com/t/terms)과 [Google 개인정보처리방침](https://policies.google.com/privacy)이 함께 적용돼요. 방송 기록·생방 연결·게임 정보는 이 사이트가 정리한 것이고, AI 요약은 AI가 영상을 보고 정리한 거예요 (YouTube가 주는 정보가 아니에요).

**Google 로그인:** 구글 로그인은 원할 때 고른 영상을 내 YouTube 재생목록에 저장하는 데만 쓰고, 접근 권한은 브라우저 메모리에만 잠시 두며 서버에 저장하지 않아요. 이 사이트가 Google API에서 받은 정보의 사용·전송은 제한적 사용 요건을 포함한 [Google API 서비스 사용자 데이터 정책](https://developers.google.com/terms/api-services-user-data-policy)을 따라요. 이 사이트는 AI로 사람 이미지를 만들거나 고치지 않으며, Google API를 동의 없는 사적 이미지(NCII) 생성·유포에 쓰지 않아요. 연결은 [Google 계정 › 서드 파티 연결](https://myaccount.google.com/permissions)에서 언제든 끊을 수 있어요.

**데이터·예측 안내:** 본 데이터는 ${firstYear}년 이후 방송만 담고 있고, 예측은 실제 방송 일정과 다를 수 있는 통계적 추정치예요. 치지직·유튜브 데이터는 공개 API와 공식 채널의 공개 정보를 정기적으로 모아 분석해요.

**AI 안내:** AI 영상 요약 · AI 검색 · 패치노트 요약은 Google Gemini가 영상과 글을 보고 정리한 내용이에요. AI는 실수할 수 있으니 중요한 내용은 영상에서 직접 확인해 주세요. 틀린 요약은 ⋮ › 신고 › 'AI 영상 요약이 틀려요'로 알려 주시면 고칠게요. AI 검색은 설정 › 보기·정렬·검색 › 검색 도우미에서 끌 수 있어요.

**비제휴 안내:** 우주하마 방송 예측은 우주하마 본인, 치지직, YouTube·Google과 제휴하지 않은 비공식 팬 프로젝트예요. YouTube는 Google LLC의 상표예요.

**⚠️ 외부 링크 및 보안 주의:** 사이트에 표시되는 모든 외부 링크(유튜브 영상, 치지직 다시보기, 게임 및 외부 웹페이지 등)는 단순 검색 및 팬 아카이브 결과에 불과하며, 당 사이트에서 직접 보증하거나 관리하지 않아요. 외부 링크 접속으로 인해 발생할 수 있는 해킹, 악성코드 감염, 피싱, 개인정보 유출 및 보안 피해 등에 대해 본 사이트는 일체의 책임을 지지 않으므로 링크 클릭 및 이용 시 각별히 주의해 주세요.`;
}

/** 일러두기 전체 (관리자가 쓴 일러두기 + 위 안내) */
export function prefaceFull(system: { preface?: string } | null | undefined, firstYear?: string) {
  return `${system?.preface || DEFAULT_PREFACE_TEMPLATE}\n\n${siteNoticesMd(firstYear)}`;
}

/** 공지 내용에 {{일러두기}} 가 있으면 일러두기 전체로 바꿔 넣음 (공지와 일러두기를 늘 같게) */
export const PREFACE_TOKEN_RE = /\{\{\s*(일러두기|preface)\s*\}\}/g;
export function withPreface<T extends { content?: string }>(n: T, system: any): T {
  if (!n || typeof n.content !== 'string' || !n.content.match(PREFACE_TOKEN_RE)) return n;
  return { ...n, content: n.content.replace(PREFACE_TOKEN_RE, () => prefaceFull(system)) };
}
