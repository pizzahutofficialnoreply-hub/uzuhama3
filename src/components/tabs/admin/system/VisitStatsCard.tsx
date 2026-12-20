import { useEffect, useState } from 'react';
import { Users, RefreshCw } from 'lucide-react';
import { auth } from '../../../../lib/firebase';

const API_BASE = (import.meta.env.VITE_VERCEL_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname.endsWith('vercel.app') ? '' : 'https://uzuhama.vercel.app')
).replace(/\/+$/, '');

type Day = { day: string; total?: number; new?: number; back?: number; main?: number; beta?: number; main_new?: number; main_back?: number; beta_new?: number; beta_back?: number; app?: number; hours?: Record<string, number> };
type Scope = 'all' | 'main' | 'beta';
const SCOPES: [Scope, string][] = [['all', '전체'], ['main', '정식'], ['beta', '베타']];

/** 방문자 수: 기기마다 하루 한 번 센 숫자 (처음 온 기기 · 다시 온 기기) — 최근 30일 */
export function VisitStatsCard() {
  const [days, setDays] = useState<Day[] | null>(null);
  const [err, setErr] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const load = async () => {
    setErr('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch(`${API_BASE}/api/health?visit=1&days=30`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || r.status);
      setDays((j.days || []).slice().reverse());
    } catch (e: any) { setErr(String(e?.message || e)); }
  };
  useEffect(() => { void load(); }, []);
  const scoped: Day[] | null = days && days.map((d) => (scope === 'all' ? d : { ...d, total: d[scope] || 0, new: d[`${scope}_new` as keyof Day] as number || 0, back: d[`${scope}_back` as keyof Day] as number || 0 }));
  const list = (scoped || []).filter((d, i, a) => d.total || a.slice(0, i).some((x) => x.total));
  const max = Math.max(1, ...list.map((d) => d.total || 0));
  const sum = (k: keyof Day, n: number) => list.slice(-n).reduce((a, d) => a + (Number(d[k]) || 0), 0);
  const today = list[list.length - 1];

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3" data-testid="visit-stats">
      <div className="flex items-center gap-2">
        <Users className="w-4 h-4 text-purple-500" />
        <h3 className="font-bold text-sm text-zinc-900 dark:text-white">방문자 수</h3>
        <button type="button" onClick={() => void load()} className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold cursor-pointer"><RefreshCw className="w-3.5 h-3.5" /> 새로 보기</button>
      </div>
      <div className="flex gap-1">
        {SCOPES.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setScope(k)} className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${scope === k ? 'bg-purple-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'}`}>{l}</button>
        ))}
      </div>
      <p className="text-[11px] text-zinc-500 break-keep">기기마다 하루 한 번만 세요 (한국 시간 기준 · 이름·기기 정보 없이 숫자만). 검색 로봇·자동 점검은 빼요.</p>
      {err && <p className="text-xs text-red-500">{err}</p>}
      {!days && !err && <p className="text-xs text-zinc-400">불러오는 중…</p>}
      {days && !list.length && <p className="text-xs text-zinc-400">아직 모인 숫자가 없어요. (세기 시작한 날부터 쌓여요)</p>}
      {list.length > 0 && (<>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['오늘', today?.total || 0, `처음 ${today?.new || 0} · 다시 ${today?.back || 0}`], ['최근 7일', sum('total', 7), `처음 ${sum('new', 7)} · 다시 ${sum('back', 7)}`], ['최근 30일', sum('total', 30), `처음 ${sum('new', 30)} · 다시 ${sum('back', 30)}`]].map(([l, n, sub]) => (
            <div key={String(l)} className="rounded-xl bg-zinc-50 dark:bg-zinc-800/60 py-2">
              <p className="text-[11px] text-zinc-500">{l}</p>
              <p className="text-lg font-black tabular-nums text-zinc-900 dark:text-white">{Number(n).toLocaleString()}</p>
              <p className="text-[10px] text-zinc-400 tabular-nums">{sub}</p>
            </div>
          ))}
        </div>
        <div>
          <div className="flex items-end gap-[3px] h-24">
            {list.map((d) => (
              <div key={d.day} className="flex-1 flex flex-col justify-end h-full" title={`${d.day} · ${d.total || 0}명 (처음 ${d.new || 0} · 다시 ${d.back || 0}${d.app ? ` · 홈 화면 앱 ${d.app}` : ''})`}>
                <div className="bg-purple-300 dark:bg-purple-800 rounded-t-sm" style={{ height: `${((d.new || 0) / max) * 100}%` }} />
                <div className="bg-purple-600 dark:bg-purple-400" style={{ height: `${((d.back || 0) / max) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-zinc-400 tabular-nums"><span>{list[0]?.day.slice(5)}</span><span>{today?.day.slice(5)}</span></div>
          <p className="mt-1 text-[10px] text-zinc-400"><span className="inline-block w-2 h-2 rounded-sm bg-purple-600 dark:bg-purple-400 align-middle" /> 다시 온 기기 <span className="ml-2 inline-block w-2 h-2 rounded-sm bg-purple-300 dark:bg-purple-800 align-middle" /> 처음 온 기기</p>
        </div>
      </>)}
    </div>
  );
}
