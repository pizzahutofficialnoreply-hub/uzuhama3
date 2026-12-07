import React from 'react';
import { useVideoMeta, formatDuration, formatRelativeTime } from '../../hooks/useVideoDuration';

/**
 * 유튜브 재생목록처럼 번호 없이: 왼쪽 썸네일(오른쪽 아래 길이) · 오른쪽 제목 / 채널 · 날짜
 * 연결된 생방송·재생목록·결산 자동 재생목록 등 영상이 여러 개 나열되는 곳에서 같이 씀
 */
export function PlaylistRow({ id, title, sub, badge, onPick, children }: {
  id: string; title: string; sub?: string; badge?: string;
  onPick: (id: string, title: string, el: Element | null) => void;
  children?: React.ReactNode;
}) {
  const meta = useVideoMeta(id);
  const rel = meta?.publishedAt ? formatRelativeTime(meta.publishedAt) : '';
  const line = [sub, rel].filter(Boolean).join(' · ');
  return (
    <li className="list-none">
      <button type="button" data-lp={id} data-lp-title={title} onClick={(e) => onPick(id, title, (e.currentTarget.querySelector('[data-thumb]') as Element) || e.currentTarget)}
        className="w-full flex items-start gap-3 p-1.5 rounded-xl text-left hover:bg-zinc-100 dark:hover:bg-white/5 active:bg-zinc-200 dark:active:bg-white/10 cursor-pointer">
        <span data-thumb className="relative w-[40%] max-w-[170px] aspect-video rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0">
          <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" className="w-full h-full object-cover" />
          {badge && <span className="absolute left-1 top-1 px-1.5 rounded bg-black/60 text-[10px] font-bold text-white">{badge}</span>}
          {typeof meta?.durationSec === 'number' && meta.durationSec > 0 && (
            <span className="absolute bottom-1 right-1 px-1 py-px rounded bg-black/80 text-white text-[length:calc(10.5px*var(--fs,1))] font-bold tabular-nums">{formatDuration(meta.durationSec)}</span>
          )}
        </span>
        <span className="min-w-0 flex-1 pt-0.5">
          <span className="block text-[length:calc(13px*var(--fs,1))] font-bold text-zinc-900 dark:text-zinc-100 leading-snug line-clamp-2 break-keep">{title}</span>
          <span className="block mt-1 text-[length:calc(11.5px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 truncate">우주하마{line ? ` · ${line}` : ''}</span>
        </span>
      </button>
      {children}
    </li>
  );
}
