import { describe, it, expect } from 'vitest';
import { shortEditMap } from './shortEdits';

describe('쇼츠 ↔ 편집본 짝', () => {
  const log = {
    edited: [
      { title: '이 게임은 절대 19금 게임이 아닙니다. 진정하세요;;', url: 'https://www.youtube.com/watch?v=y3xgLz-GjPQ' },
      { title: '항아리게임 뺨따구 후려치는 개꿀잼 게임^_^', url: 'https://youtu.be/KbKnseq2NVE' },
    ],
    shorts: [
      { title: '19금 게임 아닙니다 #shorts', url: 'https://youtu.be/j236lE9-sDk' },
      { title: '재활 치료 #shorts', url: 'https://youtu.be/384IxaYiPFQ' },
    ],
  };
  it('제목이 비슷한 것끼리, 남은 하나는 남은 하나와', () => {
    const m = shortEditMap(log);
    expect(m.get('j236lE9-sDk')).toBe('https://www.youtube.com/watch?v=y3xgLz-GjPQ');
    expect(m.get('384IxaYiPFQ')).toBe('https://youtu.be/KbKnseq2NVE');
  });
  it('편집본 하나면 다 그것', () => {
    const m = shortEditMap({ edited: [log.edited[1]], shorts: log.shorts });
    expect([...m.values()]).toEqual([log.edited[1].url, log.edited[1].url]);
  });
  it('애매하면 짓지 않음', () => {
    const m = shortEditMap({ edited: [{ title: '가나다', url: 'a' }, { title: '라마바', url: 'b' }, { title: '사아자', url: 'c' }], shorts: [{ title: '하하', url: 'https://youtu.be/AAAAAAAAAAA' }, { title: '호호', url: 'https://youtu.be/BBBBBBBBBBB' }] });
    expect(m.size).toBe(0);
  });
});
