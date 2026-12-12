import { describe, it, expect } from 'vitest';
import { composeReply, emptyForm, kindOfFeedback } from './replyTemplate';

describe('replyTemplate', () => {
  it('영상: 맞음 + 다시 물어보기', () => {
    const f = { ...emptyForm('video'), date: '2025년 10월 17일', part: '노가리 일부', verdict: 'ok' as const, action: 'ask', closing: '마무리' };
    const r = composeReply('video', f);
    expect(r.status).toBe('asking');
    expect(r.text).toContain('2025년 10월 17일 방송의 노가리 일부에 해당하는 것이 맞고');
    expect(r.text.split('\n')[0]).toBe('신고해 주셔서 감사합니다!');
    expect(r.text.endsWith('마무리')).toBe(true);
  });
  it('버그: 늦은 답변 사과가 인사 뒤에', () => {
    const r = composeReply('bug', { ...emptyForm('bug'), late: true, action: 'done', closing: '끝' });
    expect(r.text.split('\n').slice(0, 2)).toEqual(['불편을 알려 주셔서 감사합니다!', '답변이 늦어 죄송합니다.']);
    expect(r.status).toBe('approved');
  });
  it('분류', () => {
    expect(kindOfFeedback({ type: 'search_report', reason: 'wrong_link_short' })).toBe('video');
    expect(kindOfFeedback({ type: 'search_report', reason: 'wrong_game_name' })).toBe('game');
    expect(kindOfFeedback({ type: 'bug' })).toBe('bug');
  });
});
