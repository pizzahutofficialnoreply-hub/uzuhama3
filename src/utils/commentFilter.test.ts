import { describe, it, expect } from 'vitest';
import { isOffensive } from './commentFilter';

describe('isOffensive', () => {
  it('걸러야 하는 말', () => {
    for (const s of ['프사 ㅈ되노 ㄱㅊ', '시발 뭐냐', '씨 발', 'ㅅ ㅂ', '일베 ㅋㅋ', '개새끼', '병신ㅋㅋ', '존나 웃기네', '개추ㅋ', '한남충']) expect(isOffensive(s), s).toBe(true);
  });
  it('멀쩡한 말은 그대로', () => {
    for (const s of ['시발점부터 보면 돼요', '병신년 이야기', '일 베이컨 먹고 싶다', '메갈로돈 나옴', '개추가 했어요', '재밌어요 ㅋㅋ', '보지 마세요', '자지 말고 보자', '']) expect(isOffensive(s), s).toBe(false);
  });
});
