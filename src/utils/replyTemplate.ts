/**
 * 관리자 답변 자동 작성: 상황(영상·게임·버그·제안)에 맞는 칸을 고르면 문장이 채워짐
 * 순서: 시작 인사 → (선택)늦은 답변 사과 → 확인 내용 → 처리 → 마무리 멘트(필수)
 */
export type ReplyKind = 'video' | 'game' | 'bug' | 'suggest' | 'other';
export type ReplyStatus = 'approved' | 'rejected' | 'asking';
export type ReplyForm = {
  opening: string; late: boolean; closing: string;
  date: string; part: string; game: string; verdict: 'ok' | 'wrong' | ''; action: string; detail: string; note: string;
};

export const OPENINGS: Record<ReplyKind, string[]> = {
  video: ['신고해 주셔서 감사합니다!', '소중한 의견 보내주셔서 감사합니다!', '제보해 주셔서 감사합니다!'],
  game: ['신고해 주셔서 감사합니다!', '소중한 의견 보내주셔서 감사합니다!', '제보해 주셔서 감사합니다!'],
  bug: ['불편을 알려 주셔서 감사합니다!', '소중한 의견 보내주셔서 감사합니다!', '제보해 주셔서 감사합니다!'],
  suggest: ['좋은 의견 보내주셔서 감사합니다!', '소중한 의견 보내주셔서 감사합니다!'],
  other: ['소중한 의견 보내주셔서 감사합니다!', '의견 보내주셔서 감사합니다!'],
};
export const LATE = '답변이 늦어 죄송합니다.';

/** 처리 선택지: key → [버튼 글자, 문장, 처리 상태] */
type Act = { label: string; text: string; status: ReplyStatus; closings: string[] };
const CLOSE_DONE = ['앞으로도 더 정확한 정보를 전해드릴 수 있도록 꼼꼼히 신경 쓰겠습니다.', '알려 주신 덕분에 더 좋아졌어요. 감사합니다!', '앞으로도 우주하마 방송 예측을 잘 부탁드립니다!'];
const CLOSE_NOFIX = ['혹시 다른 부분이 있다면 언제든 말씀해 주세요. 앞으로도 꼼꼼히 신경 쓰겠습니다.', '앞으로도 더 정확한 정보를 전해드릴 수 있도록 노력하겠습니다.'];
const CLOSE_ASK = ['답해 주시면 바로 다시 확인해 보겠습니다. 감사합니다!', '앞으로도 더 정확한 정보를 전해드릴 수 있도록 꼼꼼히 신경 쓰겠습니다.'];
const CLOSE_DEV = ['조금만 기다려 주시면 좋은 모습으로 찾아뵙겠습니다. 감사합니다!', '앞으로도 많은 관심 부탁드립니다!'];

export const ACTIONS: Record<ReplyKind, Record<string, Act>> = {
  video: {
    fixed: { label: '고쳤어요', text: '바로잡아 반영했습니다.', status: 'approved', closings: CLOSE_DONE },
    will: { label: '고칠게요', text: '곧 수정하겠습니다.', status: 'approved', closings: CLOSE_DONE },
    keep: { label: '안 고쳐도 돼요', text: '따로 수정하지는 않아도 될 것 같습니다.', status: 'rejected', closings: CLOSE_NOFIX },
    ask: { label: '다시 물어보기', text: '혹시 제가 놓친 다른 부분이 있다면 번거로우시겠지만 한 번 더 말씀해 주시면 감사하겠습니다.', status: 'asking', closings: CLOSE_ASK },
  },
  game: {
    fixed: { label: '고쳤어요', text: '바로잡아 반영했습니다.', status: 'approved', closings: CLOSE_DONE },
    will: { label: '고칠게요', text: '곧 수정하겠습니다.', status: 'approved', closings: CLOSE_DONE },
    keep: { label: '안 고쳐도 돼요', text: '따로 수정하지는 않아도 될 것 같습니다.', status: 'rejected', closings: CLOSE_NOFIX },
    ask: { label: '다시 물어보기', text: '혹시 제가 놓친 다른 부분이 있다면 번거로우시겠지만 한 번 더 말씀해 주시면 감사하겠습니다.', status: 'asking', closings: CLOSE_ASK },
  },
  bug: {
    done: { label: '이미 수정됐어요', text: '말씀해 주신 문제는 이미 수정되어 있습니다. 앱을 완전히 닫았다가 다시 열어 보시면 반영되어 있을 거예요.', status: 'approved', closings: CLOSE_DONE },
    soon: { label: '반영 예정이에요', text: '말씀해 주신 내용은 반영할 예정입니다.', status: 'approved', closings: CLOSE_DEV },
    dev: { label: '아직 개발 중이에요', text: '해당 부분은 아직 개발 중입니다.', status: 'approved', closings: CLOSE_DEV },
    will: { label: '수정할 거예요', text: '말씀해 주신 문제를 확인했고, 수정할 예정입니다.', status: 'approved', closings: CLOSE_DEV },
    ask: { label: '재현이 안 돼요', text: '확인해 보았지만 같은 문제를 재현하지 못했습니다. 어떤 기기와 화면에서 어떻게 나타나는지 알려 주시면 다시 확인해 보겠습니다.', status: 'asking', closings: CLOSE_ASK },
  },
  suggest: {
    done: { label: '반영했어요', text: '말씀해 주신 의견을 반영했습니다.', status: 'approved', closings: CLOSE_DONE },
    soon: { label: '반영 예정이에요', text: '말씀해 주신 의견은 반영할 예정입니다.', status: 'approved', closings: CLOSE_DEV },
    dev: { label: '검토 중이에요', text: '말씀해 주신 의견은 현재 검토 중입니다.', status: 'approved', closings: CLOSE_DEV },
    keep: { label: '지금은 어려워요', text: '말씀해 주신 의견은 아쉽게도 지금은 반영이 어려울 것 같습니다.', status: 'rejected', closings: CLOSE_NOFIX },
    ask: { label: '더 물어보기', text: '조금 더 자세히 알려 주시면 큰 도움이 될 것 같습니다.', status: 'asking', closings: CLOSE_ASK },
  },
  other: {
    done: { label: '확인했어요', text: '내용을 확인했습니다.', status: 'approved', closings: CLOSE_DONE },
    keep: { label: '안 고쳐도 돼요', text: '따로 수정하지는 않아도 될 것 같습니다.', status: 'rejected', closings: CLOSE_NOFIX },
    ask: { label: '다시 물어보기', text: '조금 더 자세히 알려 주시면 다시 확인해 보겠습니다.', status: 'asking', closings: CLOSE_ASK },
  },
};

export const emptyForm = (kind: ReplyKind): ReplyForm => ({
  opening: OPENINGS[kind][0], late: false, closing: '', date: '', part: '', game: '', verdict: '', action: '', detail: '', note: '',
});

/** 확인 내용 문장 */
function checkLine(kind: ReplyKind, f: ReplyForm): string {
  const d = f.date.trim(), p = f.part.trim(), g = f.game.trim();
  if (kind === 'video') {
    if (!f.verdict) return '';
    const where = `${d ? `${d} ` : ''}방송${p ? `의 ${p}` : ''}`;
    return f.verdict === 'ok'
      ? `확인해 보니 해당 영상은 ${where}에 해당하는 것이 맞고, 현재 연결된 내용도 알맞게 되어 있는 것으로 확인됩니다.`
      : `확인해 보니 알려 주신 대로 ${where} 연결이 잘못되어 있었습니다.`;
  }
  if (kind === 'game') {
    if (!f.verdict) return '';
    const what = `${g ? `'${g}' ` : ''}${p ? `${p} 부분의 ` : ''}게임 정보`;
    return f.verdict === 'ok' ? `확인해 보니 ${what}가 맞게 되어 있는 것으로 확인됩니다.` : `확인해 보니 알려 주신 대로 ${what}가 잘못되어 있었습니다.`;
  }
  return f.detail.trim();
}

export function composeReply(kind: ReplyKind, f: ReplyForm): { text: string; status: ReplyStatus | null; closings: string[] } {
  const act = ACTIONS[kind][f.action];
  const parts = [f.opening, f.late ? LATE : '', checkLine(kind, f), kind === 'video' || kind === 'game' ? f.detail.trim() : '', act?.text || '', f.note.trim(), f.closing]
    .map((s) => s.trim()).filter(Boolean);
  return { text: parts.join('\n'), status: act?.status ?? null, closings: act?.closings || CLOSE_DONE };
}

/** 제보 내용으로 상황 짐작 */
export function kindOfFeedback(x: { type?: string; reason?: string }): ReplyKind {
  if (x.type === 'bug') return 'bug';
  if (x.type === 'suggestion') return 'suggest';
  if (x.type === 'search_report') {
    const r = String(x.reason || '');
    if (r.startsWith('wrong_game')) return 'game';
    if (r.startsWith('wrong_link') || r === 'wrong_date') return 'video';
  }
  return 'other';
}
