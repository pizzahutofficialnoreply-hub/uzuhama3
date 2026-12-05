import { describe, it, expect } from 'vitest';
import { nestReplies } from './CommentsSheet';

const r = (id: string, author: string, text: string, at: string) => ({ id, author, avatar: '', channel: '', text, likes: 0, at });

describe('nestReplies', () => {
  it('@누구 로 시작하는 답글은 그 사람 답글 밑으로, 원댓 작성자를 부른 건 그대로', () => {
    const t = nestReplies('@Top', [
      r('b', '@B', '@a 맞아', '2026-01-02'),
      r('a', '@A', '첫 답글', '2026-01-01'),
      r('c', '@C', '@Top 저도요', '2026-01-03'),
      r('d', '@D', '@B 그러게', '2026-01-04'),
    ]);
    expect(t.map((x) => x.id)).toEqual(['a', 'c']);
    expect(t[0].kids?.map((x) => x.id)).toEqual(['b']);
    expect(t[0].kids?.[0].kids?.map((x) => x.id)).toEqual(['d']);
  });
});

describe('nestReplies 순서', () => {
  it('미리보기 답글이 맨 위, 나머지는 좋아요 많은 순', () => {
    const x = (id: string, likes: number, at: string) => ({ ...r(id, '@' + id, '글', at), likes });
    const t = nestReplies('@Top', [x('a', 1, '2026-01-01'), x('b', 9, '2026-01-02'), x('p', 0, '2026-01-03'), x('c', 5, '2026-01-04')], 'relevance', 'p');
    expect(t.map((n) => n.id)).toEqual(['p', 'b', 'c', 'a']);
  });
  it('원댓 작성자가 답글을 달았으면 그 사람을 부른 답글은 그 밑으로', () => {
    const t = nestReplies('@Top', [r('a', '@Top', '저도 그래요', '2026-01-01'), r('b', '@B', '@Top 그렇군요', '2026-01-02')]);
    expect(t.map((n) => n.id)).toEqual(['a']);
    expect(t[0].kids?.map((n) => n.id)).toEqual(['b']);
  });
});

describe('nestReplies 실제 모양', () => {
  it('앞에 보이지 않는 글자(U+200B)가 붙은 멘션도 알아보고, 세 단계까지 가지로', () => {
    const t = nestReplies('@H', [
      r('j', '@자몽', '구독료도 있고', '2026-09-28'),
      r('e', '@elise', '@자몽 구독료가 왜?', '2026-10-04a'.slice(0, 10)),
      r('h', '@H', '@elise 모르겠어요', '2026-10-05'),
      r('x', '@X', '\u200b@H 치지직 구독료요', '2026-10-07'),
      r('y', '@Y', '\u200b@자몽 멤버쉽 없는데', '2026-10-08'),
    ]);
    expect(t.map((n) => n.id)).toEqual(['j']);
    expect(t[0].kids?.map((n) => n.id)).toEqual(['e', 'y']);
    expect(t[0].kids?.[0].kids?.map((n) => n.id)).toEqual(['h', 'x']);
  });
});
