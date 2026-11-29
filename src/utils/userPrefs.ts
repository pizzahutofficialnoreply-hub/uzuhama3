import { useEffect, useState } from 'react';

/**
 * 사용자 설정 (기기에 저장). 설정 화면에서 바꾸면 열려 있는 화면에도 바로 반영
 */
export type KeyboardLayout = 'qwerty' | 'cheonjiin' | 'naratgeul' | 'danmoeum' | 'unknown';

export interface UserPrefs {
  /** 재생목록·몰아보기를 펼쳤을 때 한 페이지 영상 수 */
  collectionPageSize: number;
  /** 추천 영상(홈·동영상) 기본 정렬 */
  recommendSort: 'upload' | 'desc' | 'asc';
  /** 쇼츠 기본 정렬 기준·순서 */
  shortsSortBy: 'upload' | 'live';
  shortsOrder: 'desc' | 'asc';
  /** 휴대폰 자판 (검색 오타 보정에 사용) */
  keyboard: KeyboardLayout;
  /** 검색했을 때 기본 정렬 */
  searchSort: 'accuracy' | 'desc' | 'asc';
  /** 카드/목록 보기: 모든 화면 같이 바꾸기 / 화면마다 따로 */
  viewStyleScope: 'global' | 'per-page';
  /** 검색 도우미 켜고 끄기 */
  searchTypo: boolean; // 오타·한/영 자동 보정
  searchChosung: boolean; // 초성으로 찾기 (ㅂㅌㄱㄹㅇㄷ)
  searchSmart: boolean; // 중요한 단어 우선 · 붙여 쓴 말 나누기
  searchAlias: boolean; // 게임 줄임말 (배그 → 배틀그라운드)
  searchNatural: boolean; // 말하듯 검색 (겨울 특집 추천해줘)
  searchRelated: boolean; // 썸네일 글자·태그·설명에서도 찾기
  searchAI: boolean; // AI 검색 (AI가 영상을 미리 보고 정리해 둔 장면에서 찾기)
  /** 실험실: AI 영상 요약 (⋮ 메뉴·검색 결과의 'AI 영상 요약') */
  labAiSummary: boolean;
  /** 실험실: 요약이 끝난 영상 카드 썸네일을 누르면 카드가 펼쳐지며 요약과 함께 보기 */
  labAiCard: boolean;
  /** 실험실: 과거 영상 생방 연동 — 팬카페 정리 글에서 가져온 2020년 전 링크(비교적 부정확)도 보여 주기 */
  labCafeOld: boolean;
  /** 실험실: 아이폰에서 인트로를 화면을 눌러 소리와 함께 재생 (누르기 전까지 기다림) */
  labIntroTap: boolean;
  /** 실험실: 내 유튜브 재생목록에 바로 저장 (준비 중 · 끄면 저장 창에서 유튜브 칸을 숨김) */
  labYtSave: boolean;
  /** 실험실: 휴대폰을 흔들면 문제 신고 창 */
  labShake: boolean;
  /** 누를 때 진동 (안드로이드 진동 · 아이폰 '톡') */
  haptics: boolean;
  /** 목록 보기에서 영상을 누르면: 사이트 안에서 펼쳐 재생 / 유튜브 링크로 */
  listPlay: 'site' | 'link';
  /** 글자 크기 배율 (설정 › 화면) */
  fontScale: number;
}

export const DEFAULT_PREFS: UserPrefs = {
  collectionPageSize: 8,
  recommendSort: 'upload',
  shortsSortBy: 'upload',
  shortsOrder: 'desc',
  keyboard: 'unknown',
  searchSort: 'accuracy',
  viewStyleScope: 'global',
  searchTypo: true,
  searchChosung: true,
  searchSmart: true,
  searchAlias: true,
  searchNatural: true,
  searchRelated: true,
  searchAI: true,
  labAiSummary: true,
  labAiCard: true,
  labCafeOld: true,
  labIntroTap: false,
  labYtSave: true,
  labShake: false,
  haptics: true,
  listPlay: 'site',
  fontScale: 1,
};

export const FONT_SCALES = [
  { v: 0.9, label: '작게' },
  { v: 1, label: '보통' },
  { v: 1.12, label: '크게' },
  { v: 1.25, label: '아주 크게' },
] as const;

/** 글자 크기 반영: 모든 글자 크기에 곱하는 --fs (index.html 에서도 첫 화면 전에 한 번 읽음) */
export function applyFontScale(v: number) {
  try { document.documentElement.style.setProperty('--fs', String(v || 1)); } catch { /* */ }
}

export const PAGE_SIZE_OPTIONS = [8, 12, 20, 30];

const KEY = 'uzuhama_user_prefs_v1';
const EVENT = 'uzuhama-prefs-change';

export function getPrefs(): UserPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const s = saved && typeof saved === 'object' ? saved : {};
    // 과거 영상 생방 연동: 기본 켜짐으로 바뀜 (예전에 저장된 꺼짐 값은 한 번 켜 줌)
    if (s.labCafeOldV !== 2) s.labCafeOld = true;
    // 정렬 기본값: 업로드 최신순 (예전에 저장된 값은 한 번 새 기본으로)
    if (s.sortV !== 3) { s.recommendSort = 'upload'; s.shortsSortBy = 'upload'; s.shortsOrder = 'desc'; }
    // 실험실이 없어지며 정식 기능이 된 것: 늘 켜짐 (AI 영상 요약 · 카드 펼쳐 보기 · 과거 영상 생방 연동)
    return { ...DEFAULT_PREFS, ...s, labAiSummary: true, labAiCard: true, labCafeOld: true };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function setPref<K extends keyof UserPrefs>(key: K, value: UserPrefs[K]) {
  const next = { ...getPrefs(), [key]: value, labCafeOldV: 2, sortV: 3 };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 공간 없음 */ }
  try { window.dispatchEvent(new CustomEvent(EVENT)); } catch { /* 무시 */ }
  if (key === 'fontScale') applyFontScale(value as number);
}

export function usePrefs(): UserPrefs {
  const [prefs, setPrefs] = useState<UserPrefs>(getPrefs);
  useEffect(() => {
    const on = () => setPrefs(getPrefs());
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return prefs;
}

export const KEYBOARD_OPTIONS: { value: KeyboardLayout; label: string; desc: string }[] = [
  { value: 'qwerty', label: '쿼티 (두벌식)', desc: '아이폰 기본 · 갤럭시 쿼티 · 컴퓨터 자판' },
  { value: 'cheonjiin', label: '천지인', desc: '갤럭시 3×4 · ㆍ ㅡ ㅣ 로 모음 만들기' },
  { value: 'naratgeul', label: '나랏글', desc: '획 추가 · 쌍자음 키로 자음 만들기' },
  { value: 'danmoeum', label: '단모음', desc: '아이폰 단모음 · 쿼티와 비슷한 배열' },
  { value: 'unknown', label: '잘 모르겠어요', desc: '모든 자판 기준으로 함께 보정' },
];
