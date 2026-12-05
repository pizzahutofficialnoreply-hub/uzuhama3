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
    expect(t[0].kids?.map((x) => x.id)).toEqual(['b', 'd']);
  });
});
