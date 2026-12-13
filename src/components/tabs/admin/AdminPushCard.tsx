import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { usePushNotification } from '../../../hooks/usePushNotification';
import { toast } from '../../../utils/ui';

/**
 * 관리자 화면 맨 위: 이 기기로 '새 제보' 푸시 받기
 * - /admin 으로 설치한 앱(홈 화면)에서도 여기서 바로 켤 수 있음 (관리자 로그인 상태로 등록해야 서버가 관리자 기기로 앎)
 */
export function AdminPushCard() {
  const push = usePushNotification();
  const [busy, setBusy] = useState(false);
  const on = push.isSubscribed && push.settings.notifyReports !== false;

  // 알림이 켜진 기기는 이 화면을 열 때마다 '관리자 기기'로 등록하고 결과를 보여 줌 (서버가 관리자 로그인을 확인해야 푸시가 감)
  const [reg, setReg] = useState('');
  useEffect(() => {
    if (!push.isSubscribed) { setReg(''); return; }
    let alive = true;
    const t = window.setTimeout(() => { void push.registerAdmin().then((r) => { if (alive) setReg(r); }); }, 800); // 기기 토큰이 준비될 시간
    return () => { alive = false; window.clearTimeout(t); };
  }, [push.isSubscribed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!push.isSupported) {
    return <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 px-4 py-3 text-xs text-zinc-500">이 브라우저는 푸시 알림을 지원하지 않아요. 아이폰은 홈 화면에 추가한 앱에서만 돼요.</div>;
  }
  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        await push.updateSettings({ notifyReports: false });
        toast('새 제보 알림을 껐어요', 'info');
      } else {
        const ok = push.isSubscribed ? (await push.updateSettings({ notifyReports: true }), true) : await push.subscribe({ notifyReports: true });
        if (ok) { setReg(await push.registerAdmin()); toast('이 기기로 새 제보 알림을 받아요', 'success'); }
      }
    } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-purple-200/70 dark:border-purple-900/50 bg-purple-50/50 dark:bg-purple-950/20 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">{on ? <Bell className="w-4 h-4 text-purple-600" /> : <BellOff className="w-4 h-4 text-zinc-400" />}새 제보 알림 (이 기기)</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{on ? (reg === 'ok' ? '✓ 관리자 기기로 등록됐어요 · 의견·신고가 들어오면 5분 안에 알려 줘요' : reg ? `⚠ ${reg}` : '등록 확인 중…') : push.permission === 'denied' ? '브라우저 설정에서 알림 권한을 허용해 주세요' : '켜면 새 의견·신고를 푸시로 알려 줘요'}</p>
      </div>
      <button type="button" disabled={busy || push.loading} onClick={toggle} className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer disabled:opacity-50 ${on ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200' : 'bg-purple-600 text-white'}`}>{on ? '끄기' : '켜기'}</button>
    </div>
  );
}
