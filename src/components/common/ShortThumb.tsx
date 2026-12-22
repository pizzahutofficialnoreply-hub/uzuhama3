import type { ReactNode, SyntheticEvent } from 'react';

/** 유튜브 앱 기록처럼: 쇼츠도 영상(16:9) 크기 칸에, 가운데에 세로 썸네일 + 양옆은 그 썸네일을 흐리게 깐 모양 (부모는 relative + aspect-video + overflow-hidden) */
export function ShortThumb({ id, children }: { id: string; children?: ReactNode }) {
  const src = `https://i.ytimg.com/vi/${id}/oardefault.jpg`;
  const fb = (ev: SyntheticEvent<HTMLImageElement>) => { ev.currentTarget.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`; };
  return (
    <>
      <img src={src} onError={fb} alt="" aria-hidden loading="lazy" className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl opacity-70" />
      <span className="absolute inset-0 bg-black/25" />
      <img src={src} onError={fb} alt="" loading="lazy" className="absolute left-1/2 top-0 -translate-x-1/2 h-full aspect-[9/16] object-cover" />
      {children}
    </>
  );
}
