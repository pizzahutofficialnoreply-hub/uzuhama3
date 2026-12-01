import { ShareBoxArrowIcon } from './common/ShareIcon';
import { chooseSheet, toast as uiToast } from '../utils/ui';
import { askMotionPermission } from '../utils/shake';
import { confirmSheet } from '../utils/ui';
import { isAdminEmail } from '../utils/adminAuth';
import { FlaskConical, Stethoscope, Volume2 } from 'lucide-react';
import { makeMatcher } from '../utils/textMatch';
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { setDefaultList, setDefaultYoutube, useMyPlaylists } from '../utils/myPlaylists';
import { cachedYoutubePlaylists, listMyYoutubePlaylists, onYoutubeConfig, youtubeSaveEnabled, type YtPlaylist } from '../utils/youtubeAccount';
import { YoutubeLogo } from './common/MediaIcons';
import { 
  MessageSquare, User, Bell, Palette, Database, Megaphone, 
  BookOpen, FileText, ExternalLink, Mail, AlertCircle, Gavel, 
  ShieldCheck, Trash2, LogOut, ChevronRight, Check, RefreshCw,
  Copy, Smartphone, Sun, Moon, Laptop, History, Layers, Youtube, X, Share2, Type,
  FileCode2, Lock, Compass, SlidersHorizontal
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { RecommendPrefsPanel } from './settings/RecommendPrefsPanel';
import { usePushNotification, PushSettings } from '../hooks/usePushNotification';
import { SystemConfig } from '../types';
import { BetaJoinSheet, MAIN_URL } from './BetaJoinSheet';
import { isBetaSite } from '../utils/channel';
import { RemuteSheet } from './common/HourWheel';
import { markAiCacheStale } from '../utils/aiCache';
import { BgmControl } from './common/BgmControl';
import { cn } from '../utils';
import { ThemeMode, getThemeMode, applyTheme } from '../utils/theme';
import { useNavigate } from 'react-router-dom';
import { AdminVerificationModal } from './AdminVerificationModal';
import { useTabGlass } from '../hooks/useTabGlass';
import { RichTextRenderer } from './common/RichTextRenderer';
import { DEFAULT_PREFACE_TEMPLATE } from './tabs/admin/system/NoticesSubTab';
import { isAdminUser } from '../utils/adminAuth';
import { usePrefs, setPref, PAGE_SIZE_OPTIONS, KEYBOARD_OPTIONS, FONT_SCALES, type UserPrefs } from '../utils/userPrefs';
import { useAppVersion } from '../utils/appVersion';
import { createPortal } from 'react-dom';
import { squash } from '../utils/smartSearch';
import { useBackToClose } from '../hooks/useBackToClose';
import { DeviceNameSetting } from './settings/DeviceNameSetting';
import { DeviceLinkPanel } from './common/DeviceLinkPanel';
import { useDeviceLink } from '../utils/deviceSync';

interface SettingsViewProps {
  user: any;
  system?: SystemConfig;
  firstYear: string;
  onLogout: () => void;
  onClose?: () => void;
  onOpenFeedback: () => void;
  onOpenNotice: () => void;
  onOpenTutorial?: () => void;
  onOpenSetup?: () => void;
  onOpenTerms: () => void;
  onOpenPrivacy: () => void;
  onOpenPatchNotes?: () => void;
  notifyChoices?: { gameNames: string[]; categories: { name: string; count: number }[] };
  initialSection?: 'notification' | 'theme' | 'share' | 'channels' | 'disclaimer' | 'preface' | 'fontLicense' | null;
}

export function SettingsView({
  user,
  system,
  firstYear,
  onLogout,
  onClose,
  onOpenFeedback,
  onOpenNotice,
  onOpenTutorial,
  onOpenSetup,
  onOpenTerms,
  onOpenPrivacy,
  onOpenPatchNotes,
  notifyChoices,
  initialSection
}: SettingsViewProps) {
  const prefs = usePrefs();
  const appVersion = useAppVersion(system?.appVersion);
  const { 
    isSupported, 
    isSubscribed, 
    loading: pushLoading, 
    settings, 
    permission,
    subscribe, 
    updateSettings,
    triggerLocalNotification
  } = usePushNotification();

  // 게임 알림 추천: 이 기기에서 관심 많은 게임 + 자주 찾는 장르
  // 하위 설정 모달/아코디언 상태
  const navigate = useNavigate();
  // 실제 관리자 계정으로 로그인한 경우만 (기기에 저장된 표시는 믿지 않음)
  const isAdmin = isAdminUser(user);
  const [showAdminVerifyModal, setShowAdminVerifyModal] = useState(false);
  const deviceLinked = Boolean(useDeviceLink());
  const [activeSection, setActiveSection] = useState<'notification' | 'viewPrefs' | 'recommend' | 'theme' | 'sound' | 'share' | 'devices' | 'deviceInfo' | 'channels' | 'disclaimer' | 'preface' | 'fontLicense' | null>(() => initialSection || null);
  // 긴 항목을 접었을 때(다른 항목을 열어서 닫힌 경우 포함): 다음 항목(또는 연 항목)이 화면 가운데 살짝 위에 오게 스크롤 (끝까지 가서 더 못 가면 거기까지)
  const prevSectionRef = useRef<string | null>(activeSection);
  useEffect(() => {
    const prev = prevSectionRef.current;
    prevSectionRef.current = activeSection;
    if (!prev || prev === activeSection) return;
    const headers = Array.from(document.querySelectorAll<HTMLElement>('[data-settings-section]'));
    const prevIdx = headers.findIndex((h) => h.dataset.settingsSection === prev);
    const target = activeSection
      ? headers.find((h) => h.dataset.settingsSection === activeSection)
      : headers[prevIdx + 1] || headers[prevIdx];
    if (!target) return;
    const t = window.setTimeout(() => {
      // 스크롤되는 부모 찾기 (설정 창 안쪽)
      let sc: HTMLElement | null = target.parentElement;
      while (sc && !(sc.scrollHeight > sc.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      const view = sc ? sc.getBoundingClientRect() : { top: 0, height: window.innerHeight } as DOMRect;
      const r = target.getBoundingClientRect();
      const rel = r.top - view.top;
      const delta = rel - view.height * 0.38;
      if (sc) sc.scrollBy({ top: delta, behavior: 'smooth' }); else window.scrollBy({ top: delta, behavior: 'smooth' });
    }, 320); // 접히는 애니메이션(0.28초) 뒤
    return () => window.clearTimeout(t);
  }, [activeSection]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getThemeMode());
  const tabGlass = useTabGlass();

  // initialSection이 지정되었을 때 해당 아코디언 자동 열기 및 스크롤
  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      setTimeout(() => {
        const el = document.getElementById(`settings-section-${initialSection}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  }, [initialSection]);

  // 그래프 및 데이터 공유 설정 상태 (기본값 둘 다 true)
  const [enableWidgetShare, setEnableWidgetShare] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const val = localStorage.getItem('uzuhama_setting_enable_widget_share');
    return val === null ? true : val === 'true';
  });

  const [shareShowDataLabels, setShareShowDataLabels] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const val = localStorage.getItem('uzuhama_setting_share_data_labels');
    return val === null ? true : val === 'true';
  });

  const [introOn, setIntroOn] = useState<boolean>(() => { try { return localStorage.getItem('uzuhama_intro_off') !== '1'; } catch { return true; } });
  const [introSound, setIntroSound] = useState<boolean>(() => { try { return localStorage.getItem('uzuhama_intro_sound_off') !== '1'; } catch { return true; } });

  const handleToggleWidgetShare = () => {
    const nextVal = !enableWidgetShare;
    setEnableWidgetShare(nextVal);
    localStorage.setItem('uzuhama_setting_enable_widget_share', String(nextVal));
    window.dispatchEvent(new Event('uzuhama_settings_changed'));
  };

  const handleToggleShareDataLabels = () => {
    const nextVal = !shareShowDataLabels;
    setShareShowDataLabels(nextVal);
    localStorage.setItem('uzuhama_setting_share_data_labels', String(nextVal));
    window.dispatchEvent(new Event('uzuhama_settings_changed'));
  };

  // 테마 변경 핸들러 및 외부 변경 동기화
  const handleSelectTheme = (mode: ThemeMode) => {
    setThemeMode(mode);
    applyTheme(mode);
  };

  useEffect(() => {
    const handleThemeChange = (e: any) => {
      if (e.detail) {
        setThemeMode(e.detail as ThemeMode);
      }
    };
    window.addEventListener('uzuhama-theme-changed', handleThemeChange);
    return () => window.removeEventListener('uzuhama-theme-changed', handleThemeChange);
  }, []);

  // 알림 켜짐 = 구독 중 + 그 종류가 켜짐 + 잠깐 꺼 둔 시간이 아님
  const muteLeft = (key: string) => Math.max(0, Number(settings.mute?.[key] || 0) - Date.now());
  const isOn = (key: keyof PushSettings) => Boolean(isSubscribed && (settings[key] ?? true) && !muteLeft(key as string));
  const [betaJoin, setBetaJoin] = useState(false);
  const [remute, setRemute] = useState<{ key: keyof PushSettings; label: string } | null>(null);
  const PUSH_LABEL: Record<string, string> = { notifyLive: '생방송 시작 알림', notifyAbsence: '휴방 사유 알림', notifyPeakProb: '최고 확률 시간 알림', notifyReports: '신고 처리 알림', notifyNewVideo: '새 영상 알림' };
  const handleTogglePush = async (key: keyof PushSettings) => {
    if (!isSupported) {
      alert('현재 브라우저는 웹 푸시 알림을 지원하지 않아요.');
      return;
    }

    if (!isSubscribed) {
      await subscribe({ [key]: true });
    } else if (isOn(key)) {
      // 끌 때: 'N시간 뒤에 다시 켤까요?' (기본 24시간)
      setRemute({ key, label: PUSH_LABEL[key as string] || '알림' });
    } else {
      const { [key as string]: _drop, ...rest } = settings.mute || {};
      await updateSettings({ [key]: true, mute: rest });
    }
  };


  // 강력한 캐시 삭제 핸들러 (LocalStorage, SessionStorage, Cache Storage, Service Worker 완전 초기화)
  // 확인은 아래에서 올라오는 시트로
  const handleClearCacheClick = async () => {
    const ok = await confirmSheet({
      title: '캐시와 임시 데이터를 지울까요?',
      message: '이 기기에 저장된 캐시(서비스 워커·PWA 캐시 포함)를 정리하고 최신 상태로 새로고침해요. 화면 테마 설정은 그대로 두고, 방송 기록·공지는 서버에서 새로 받아요.',
      confirmText: '캐시 삭제',
      danger: true,
    });
    if (ok) void executeClearCache();
  };

  const executeClearCache = async () => {
    setIsClearing(true);
    try {
      // 1. 테마 설정은 기억 유지
      const currentTheme = localStorage.getItem('uzuhama_theme_mode');

      // 2. LocalStorage & SessionStorage 전체 삭제
      localStorage.clear();
      sessionStorage.clear();

      if (currentTheme) {
        localStorage.setItem('uzuhama_theme_mode', currentTheme);
      }

      // 3. Cache Storage (Service Worker & PWA 캐시 등) 완전 삭제
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map((name) => window.caches.delete(name)));
      }

      // 4. 등록된 Service Worker 해제
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          await reg.unregister();
        }
      }
    } catch (err) {
      console.error('Failed to clear full cache:', err);
    } finally {
      // 5. 즉시 새로고침하여 청정 상태로 재시작
      window.location.reload();
    }
  };

  const handleAppRefresh = () => {
    markAiCacheStale(); // AI 요약·스크립트도 새로 받게
    window.location.reload();
  };

  return (
    <div className="w-full max-w-2xl mx-auto py-2 pb-24 space-y-6 animate-in fade-in duration-200">
      <RemuteSheet open={!!remute} label={remute?.label || '알림'} onClose={() => setRemute(null)} onPick={async (h) => {
        const r = remute; setRemute(null);
        if (!r) return;
        if (h === null) await updateSettings({ [r.key]: false });
        else await updateSettings({ [r.key]: true, mute: { ...(settings.mute || {}), [r.key as string]: Date.now() + h * 3600000 } });
      }} />
      {/* 1. 의견 섹션: 상단 여백 추가 */}
      <section className="space-y-1.5 pt-4 sm:pt-6">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          의견
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          
          <button 
            type="button"
            onClick={onOpenFeedback}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 active:bg-zinc-200/50 dark:active:bg-zinc-800 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0 pr-2">
              <MessageSquare className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">의견 보내기</p>
                <p className="text-[length:calc(11px*var(--fs,1))] text-zinc-500">의견 · 버그 제보 · 데이터 요청</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => { try { sessionStorage.setItem('uzuhama_feedback_tab', 'check'); } catch { /* */ } onOpenFeedback(); }}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 active:bg-zinc-200/50 dark:active:bg-zinc-800 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0 pr-2">
              <Stethoscope className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">내 앱 점검하기</p>
                <p className="text-[length:calc(11px*var(--fs,1))] text-zinc-500">이 기기에서 화면·기능이 잘 되는지 확인 (1~3분)</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
        </div>
      </section>

      {/* 안내: 일러두기 (의견 바로 밑 · 따로 묶음) */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          안내
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden">
          {/* 일러두기 */}
          <div id="settings-section-preface">
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'preface' ? null : 'preface')}
              data-settings-section="preface"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <BookOpen className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">일러두기</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'preface' && "rotate-90")} />
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'preface' && (
                <motion.div 
                  key="settings-accordion-preface"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50 space-y-2">
                    <RichTextRenderer content={system?.preface || DEFAULT_PREFACE_TEMPLATE} />
                    {/* 예전엔 탭마다 맨 아래에 있던 안내 (검색·기록·분석 탭) → 여기로 모음 */}
                    <div className="mt-4 pt-3 border-t border-zinc-200/60 dark:border-zinc-800/60 space-y-2">
                      <p><b className="text-zinc-800 dark:text-zinc-200">과거 데이터 안내:</b> 본 사이트의 데이터 중 {firstYear}~2025년 데이터는 스프레드시트와 우주하마 공식 팬카페 자료를 참고해 정리한 것으로, 일부 누락되거나 잘못된 정보가 있을 수 있어요. (또한 {firstYear}~2025년 데이터에는 쇼츠 영상 정보가 포함되지 않아요)</p>
                      <p><b className="text-zinc-800 dark:text-zinc-200">정렬 기준:</b> 업로드 최신순은 유튜브에 올린 날, 방송일 최신순은 방송한 날(생방일) 기준이에요. 생방이 확인되지 않은 영상은 유튜브에 올린 날 기준이에요.</p>
                      <p><b className="text-zinc-800 dark:text-zinc-200">연결 정보:</b> 연결된 생방송이나 생방일이 실제와 다를 수 있어요. 틀린 곳을 보시면 영상 카드의 ⋮ › 신고로 정보 수정을 요청해 주세요.</p>
                      <p><b className="text-zinc-800 dark:text-zinc-200">YouTube 정보:</b> 영상·썸네일·제목은 <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" className="underline">YouTube</a>에서 가져와요 (YouTube API 서비스). 이용하시면 <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="underline">YouTube 서비스 약관</a>과 <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">Google 개인정보처리방침</a>이 함께 적용돼요. 방송 기록·생방 연결·게임 정보는 이 사이트가 정리한 것이고, AI 요약은 AI가 영상을 보고 정리한 거예요 (YouTube가 주는 정보가 아니에요).</p>
                      <p><b className="text-zinc-800 dark:text-zinc-200">Google 로그인:</b> 구글 로그인은 원할 때 고른 영상을 내 YouTube 재생목록에 저장하는 데만 쓰고, 접근 권한은 브라우저 메모리에만 잠시 두며 서버에 저장하지 않아요. 이 사이트가 Google API에서 받은 정보의 사용·전송은 제한적 사용 요건을 포함한 <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="underline">Google API 서비스 사용자 데이터 정책</a>을 따라요. 이 사이트는 AI로 사람 이미지를 만들거나 고치지 않으며, Google API를 동의 없는 사적 이미지(NCII) 생성·유포에 쓰지 않아요. 연결은 <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="underline">Google 계정 › 서드 파티 연결</a>에서 언제든 끊을 수 있어요.</p>
                      <p><b className="text-zinc-800 dark:text-zinc-200">비제휴 안내:</b> 우주하마 방송 예측은 우주하마 본인, 치지직, YouTube·Google과 제휴하지 않은 비공식 팬 프로젝트예요. YouTube는 Google LLC의 상표예요.</p>
                      <p className="text-amber-800 dark:text-amber-300/90"><b className="text-amber-900 dark:text-amber-200">외부 링크 및 보안 주의:</b> 사이트에 표시되는 모든 외부 링크(유튜브 영상, 치지직 다시보기, 게임 및 외부 웹페이지 등)는 단순 검색 및 팬 아카이브 결과에 불과하며, 당 사이트에서 직접 보증하거나 관리하지 않아요. 외부 링크 접속으로 인해 발생할 수 있는 해킹, 악성코드 감염, 피싱, 개인정보 유출 및 보안 피해 등에 대해 본 사이트는 일체의 책임을 지지 않으므로 링크 클릭 및 이용 시 각별히 주의해 주세요.</p>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* 1. 관리자 전용 섹션 */}
      {isAdmin && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold text-purple-600 dark:text-purple-400 px-3 tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            관리자 전용
          </h3>
          <div className="bg-purple-500/5 dark:bg-purple-950/20 border border-purple-500/20 dark:border-purple-800/40 rounded-[24px] overflow-hidden divide-y divide-purple-500/10 dark:divide-purple-800/20">
            <button 
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem('admin_verified_session', 'true');
                  localStorage.setItem('admin_verified_time', Date.now().toString());
                  sessionStorage.setItem('admin_verified_session', 'true');
                  sessionStorage.setItem('admin_verified_time', Date.now().toString());
                } catch {}
                onClose?.();
                navigate('/admin');
              }}
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-purple-500/10 active:bg-purple-500/20 transition-colors cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <ShieldCheck className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                    관리자 대시보드
                    <span className="text-[length:calc(10px*var(--fs,1))] px-2 py-0.5 rounded-full bg-purple-600 text-white font-semibold">인앱 이동</span>
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">시스템 설정 및 방송 데이터 관리 대시보드로 이동해요.</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-purple-500 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>

            {/* PWA / 브라우저 새 창에서 /admin 직접 열기 */}
            <a 
              href="/admin"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                try {
                  localStorage.setItem('admin_verified_session', 'true');
                  localStorage.setItem('admin_verified_time', Date.now().toString());
                  sessionStorage.setItem('admin_verified_session', 'true');
                  sessionStorage.setItem('admin_verified_time', Date.now().toString());
                } catch {}

                const isStandalone = typeof window !== 'undefined' && (
                  window.matchMedia('(display-mode: standalone)').matches ||
                  (window.navigator as any).standalone === true ||
                  document.referrer.includes('android-app://')
                );

                if (isStandalone) {
                  // PWA 환경에서는 새 창이 내부 웹뷰에 의해 막힐 수 있으므로
                  // 1. window.open 시도 후 실패 시 인앱 즉시 이동
                  try {
                    const newWin = window.open('/admin', '_blank');
                    if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
                      e.preventDefault();
                      onClose?.();
                      navigate('/admin');
                    }
                  } catch {
                    e.preventDefault();
                    onClose?.();
                    navigate('/admin');
                  }
                }
              }}
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-purple-500/10 active:bg-purple-500/20 transition-colors text-purple-700 dark:text-purple-300 group cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <ExternalLink className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                    관리자 모드 (새 페이지로 열기)
                    <span className="text-[length:calc(10px*var(--fs,1))] px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/50 text-purple-600 dark:text-purple-300 font-semibold">PWA 지원</span>
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">새 브라우저 탭 또는 독립 창에서 /admin 관리자 페이지를 열어요.</p>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-purple-500 shrink-0" />
            </a>

            {isAdminEmail(user?.email) && (
              <button 
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-between p-3 sm:p-3.5 px-4 text-left hover:bg-red-50/50 dark:hover:bg-red-950/20 transition-colors text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <LogOut className="w-4 h-4" />
                  <span>관리자 계정 로그아웃</span>
                </div>
                <span className="text-[length:calc(10px*var(--fs,1))] text-zinc-400 font-normal">{user.email}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* 3. 환경설정: 토스처럼 성격별로 묶음 (영상 · 알림 · 화면과 소리 · 기기와 데이터 · 실험실) */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          영상
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          {/* 보기·정렬 기본값 */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'viewPrefs' ? null : 'viewPrefs')}
              data-settings-section="viewPrefs"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <SlidersHorizontal className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">보기·정렬·검색</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'viewPrefs' && "rotate-90")} />
            </button>
            <AnimatePresence initial={false}>
              {activeSection === 'viewPrefs' && (
                <motion.div
                  key="settings-accordion-viewPrefs"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <ViewPrefsPanel />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 맞춤 추천·시청 기록 */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'recommend' ? null : 'recommend')}
              data-settings-section="recommend"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <History className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">맞춤 추천·시청 기록</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'recommend' && "rotate-90")} />
            </button>
            <AnimatePresence initial={false}>
              {activeSection === 'recommend' && (
                <motion.div
                  key="settings-accordion-recommend"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <RecommendPrefsPanel />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

        </div>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          알림
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          {/* 알림 설정 */}
          <div data-tour="settings-notify">
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'notification' ? null : 'notification')}
              data-settings-section="notification"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Bell className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">알림 설정</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'notification' && "rotate-90")} />
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'notification' && (
                <motion.div 
                  key="settings-accordion-notification"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-1.5 space-y-3 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    {Object.keys(settings.mute || {}).filter((k) => muteLeft(k) > 0).map((k) => (
                      <div key={k} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-[length:calc(12px*var(--fs,1))] text-amber-800 dark:text-amber-200">
                        <span className="flex-1 break-keep">{PUSH_LABEL[k] || '알림'}: {Math.ceil(muteLeft(k) / 3600000)}시간 뒤 다시 켜져요</span>
                        <button type="button" onClick={() => handleTogglePush(k as keyof PushSettings)} className="shrink-0 px-2 py-1 rounded-lg bg-white/70 dark:bg-white/10 font-bold cursor-pointer">지금 켜기</button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">생방송 시작 알림</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">우주하마 생방송 시작 시 푸시 알림 수신</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        disabled={pushLoading}
                        onClick={() => handleTogglePush('notifyLive')}
                        className={cn(
                          "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0",
                          isOn('notifyLive') ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                        )}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", isOn('notifyLive') ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>


                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">새 영상 알림</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">새 편집 영상이 올라와 방송 기록에 연결되면 알림 · 누르면 그 영상 카드로</p>
                      </div>
                      <button type="button" role="switch" aria-checked={isOn('notifyNewVideo')} disabled={pushLoading} onClick={() => handleTogglePush('notifyNewVideo')}
                        className={cn("w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0", isOn('notifyNewVideo') ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700")}>
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", isOn('notifyNewVideo') ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">휴방 사유 알림</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">휴방 공지 등록 시 즉시 알림 수신</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        disabled={pushLoading}
                        onClick={() => handleTogglePush('notifyAbsence')}
                        className={cn(
                          "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0",
                          isOn('notifyAbsence') ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                        )}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", isOn('notifyAbsence') ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">최고 확률 시간 알림</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">당일 최고 방송 확률 시간대 알림</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        disabled={pushLoading}
                        onClick={() => handleTogglePush('notifyPeakProb')}
                        className={cn(
                          "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0",
                          isOn('notifyPeakProb') ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                        )}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", isOn('notifyPeakProb') ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>

                    {(settings.notifyPeakProb ?? true) && (
                      <div className="pt-2 border-t border-zinc-200/50 dark:border-zinc-800/50">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">사전 알림 시점</span>
                          <span className="text-xs font-bold text-purple-600 dark:text-purple-400">{settings.leadTimeMinutes ?? 30}분 전</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[10, 20, 30, 60].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => updateSettings({ leadTimeMinutes: mins })}
                              className={cn(
                                "py-1.5 text-xs font-semibold rounded-xl border transition-all text-center cursor-pointer",
                                (settings.leadTimeMinutes ?? 30) === mins
                                  ? "bg-purple-50 dark:bg-purple-950/50 border-purple-500 dark:border-purple-500 text-purple-600 dark:text-purple-300 shadow-sm"
                                  : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              )}
                            >
                              {mins}분
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 관리자 전용: 새 제보 알림 받기 */}
                    {isAdminEmail(user?.email) && (
                      <div className="flex items-center justify-between py-1.5 border-t border-purple-200/40 dark:border-purple-800/40 pt-2.5">
                        <div className="pr-2">
                          <p className="text-sm font-semibold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                            새 제보 알림 받기
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">새로운 시청자 데이터 제보 등록 시 푸시 알림 수신</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          disabled={pushLoading}
                          onClick={() => handleTogglePush('notifyReports')}
                          className={cn(
                            "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer",
                            isOn('notifyReports') ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                          )}
                        >
                          <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", isOn('notifyReports') ? "translate-x-4" : "translate-x-0")} />
                        </button>
                      </div>
                    )}

                    {/* 테스트 알림 발송 및 기기 안내 */}
                    <div className="pt-2.5 border-t border-zinc-200/60 dark:border-zinc-800/60 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">내 기기 테스트 알림</p>
                          <p className="text-[length:calc(11px*var(--fs,1))] text-zinc-400">현재 브라우저에 알림이 제대로 뜨는지 즉시 확인</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            if (permission !== 'granted') {
                              const ok = await subscribe();
                              if (!ok) return;
                            }
                            await triggerLocalNotification(
                              '[우주하마] 테스트 알림',
                              '알림이 정상적으로 수신돼요. 방송 시작 및 휴방 공지를 실시간으로 받아보실 수 있어요!'
                            );
                          }}
                          className="px-3 py-1.5 text-xs font-bold rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/40 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 transition-colors shrink-0 cursor-pointer"
                        >
                          테스트 알림 받기
                        </button>
                      </div>

                      <div className="p-2.5 rounded-xl bg-zinc-100/70 dark:bg-zinc-800/50 text-[length:calc(11px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 space-y-1 leading-relaxed">
                        <p className="font-semibold text-zinc-700 dark:text-zinc-300">알림이 오지 않는 경우 체크리스트:</p>
                        <p>• <strong>아이폰(iOS)</strong>: 사파리 공유 버튼 &gt; <strong>'홈 화면에 추가'</strong> 후 실행해야 웹 푸시가 작동해요.</p>
                        <p>• <strong>안드로이드/PC</strong>: 브라우저 주소창 좌측 자물쇠(설정) 아이콘에서 <strong>알림 '허용'</strong>인지 확인해주세요.</p>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

        </div>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          화면과 소리
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          {/* 화면 모드: 테마 · 글자 크기 · 탭바 투명도 */}
          <div>
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'theme' ? null : 'theme')}
              data-settings-section="theme"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Palette className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">화면 모드</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2.5 py-1 rounded-full border border-purple-200/60 dark:border-purple-800/60">
                  {themeMode === 'system' ? '시스템 설정' : themeMode === 'dark' ? '다크 모드' : '라이트 모드'}
                </span>
                <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'theme' && "rotate-90")} />
              </div>
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'theme' && (
                <motion.div 
                  key="settings-accordion-theme"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <div className="grid grid-cols-3 gap-2.5" data-tour="settings-theme">
                      <button
                        type="button"
                        onClick={() => handleSelectTheme('light')}
                        className={cn(
                          "flex flex-col items-center gap-2 p-3.5 rounded-2xl border text-xs font-semibold transition-all cursor-pointer relative",
                          themeMode === 'light'
                            ? "border-purple-600 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 shadow-sm ring-2 ring-purple-600/30"
                            : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        )}
                      >
                        <Sun className="w-5 h-5" />
                        <span>라이트</span>
                        {themeMode === 'light' && (
                          <div className="w-1.5 h-1.5 rounded-full bg-purple-600 dark:bg-purple-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectTheme('dark')}
                        className={cn(
                          "flex flex-col items-center gap-2 p-3.5 rounded-2xl border text-xs font-semibold transition-all cursor-pointer relative",
                          themeMode === 'dark'
                            ? "border-purple-600 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 shadow-sm ring-2 ring-purple-600/30"
                            : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        )}
                      >
                        <Moon className="w-5 h-5" />
                        <span>다크</span>
                        {themeMode === 'dark' && (
                          <div className="w-1.5 h-1.5 rounded-full bg-purple-600 dark:bg-purple-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectTheme('system')}
                        className={cn(
                          "flex flex-col items-center gap-2 p-3.5 rounded-2xl border text-xs font-semibold transition-all cursor-pointer relative",
                          themeMode === 'system'
                            ? "border-purple-600 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 shadow-sm ring-2 ring-purple-600/30"
                            : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        )}
                      >
                        <Laptop className="w-5 h-5" />
                        <span>시스템 설정</span>
                        {themeMode === 'system' && (
                          <div className="w-1.5 h-1.5 rounded-full bg-purple-600 dark:bg-purple-400" />
                        )}
                      </button>
                    </div>

                    {/* 글자 크기: 사이트 모든 글자에 곱함 (여백·그림은 그대로) */}
                    <div className="mt-4 pt-3.5 border-t border-zinc-200/60 dark:border-zinc-800/60">
                      <div className="flex items-center gap-1.5 mb-2.5">
                        <Type className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                        <span className="text-xs font-bold text-zinc-900 dark:text-white">글자 크기</span>
                      </div>
                      <div data-tour="settings-font" className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-zinc-800" role="radiogroup" aria-label="글자 크기">
                        {FONT_SCALES.map((o) => (
                          <button key={o.v} type="button" role="radio" aria-checked={prefs.fontScale === o.v} onClick={() => setPref('fontScale', o.v)}
                            className={cn("py-2 rounded-xl font-bold font-hanna font-pro cursor-pointer transition-colors", prefs.fontScale === o.v ? "bg-white dark:bg-zinc-600 text-zinc-900 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400")}
                            style={{ fontSize: `${Math.round(13 * o.v)}px` }}>
                            {o.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[length:calc(11px*var(--fs,1))] text-zinc-500 dark:text-zinc-400">가 나 다 라 마 바 사 · 바꾸면 바로 적용돼요</p>
                    </div>

                    {/* 하단 탭바 글래스모피즘 (투명도 및 블러) 슬라이더 */}
                    <div className="mt-4 pt-3.5 border-t border-zinc-200/60 dark:border-zinc-800/60 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                          <span className="text-xs font-bold text-zinc-900 dark:text-white">
                            하단 탭바 투명도 및 블러 효과
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[length:calc(11px*var(--fs,1))] font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2 py-0.5 rounded-md border border-purple-200/60 dark:border-purple-800/60">
                            {tabGlass.sliderValue === 30 ? '기본값' : `${tabGlass.sliderValue}%`}
                          </span>
                          {tabGlass.sliderValue !== 30 && (
                            <button
                              type="button"
                              onClick={tabGlass.resetToDefault}
                              className="text-[length:calc(11px*var(--fs,1))] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 underline cursor-pointer"
                            >
                              기본값 복원
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 안내 문구 */}
                      <p className="text-[length:calc(11.5px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        왼쪽으로 갈수록 블러가 많아지고 더 투명해지며, 오른쪽으로 갈수록 블러가 적어지고 더 불투명해져요.
                      </p>

                      {/* 슬라이더 트랙 및 좌우 라벨 */}
                      <div className="space-y-1.5 pt-1">
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="1"
                          value={tabGlass.sliderValue}
                          onChange={(e) => tabGlass.updateGlassValue(parseInt(e.target.value, 10))}
                          className="w-full h-2 bg-zinc-200 dark:bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-purple-600 dark:accent-purple-500 focus:outline-none"
                        />
                        <div className="flex items-center justify-between text-[length:calc(10.5px*var(--fs,1))] font-medium text-zinc-500 dark:text-zinc-400">
                          <span className="flex items-center gap-1">
                            ← 블러 많음 · 더 투명
                          </span>
                          <span className="flex items-center gap-1">
                            블러 적음 · 더 불투명 →
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 사운드 및 햅틱: 시작 애니메이션·인트로 소리·배경음·진동 */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'sound' ? null : 'sound')}
              data-settings-section="sound"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Volume2 className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">사운드 및 햅틱</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'sound' && "rotate-90")} />
            </button>
            <AnimatePresence initial={false}>
              {activeSection === 'sound' && (
                <motion.div
                  key="settings-accordion-sound"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-0.5 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <div className="flex items-center justify-between pt-3.5">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">누를 때 진동</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">버튼·탭을 누르면 '톡' (아이폰은 가벼운 한 번, 시스템 햅틱이 켜져 있어야 해요)</p>
                      </div>
                      <button type="button" role="switch" aria-checked={prefs.haptics !== false} onClick={() => setPref('haptics', prefs.haptics === false)}
                        className={cn("w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer", prefs.haptics !== false ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700")}>
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", prefs.haptics !== false ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-3.5">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">시작 애니메이션</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">우주하마 채널 인트로 모방 애니메이션 재생</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={introOn}
                        onClick={() => { const v = !introOn; setIntroOn(v); try { if (v) localStorage.removeItem('uzuhama_intro_off'); else localStorage.setItem('uzuhama_intro_off', '1'); } catch { /* */ } }}
                        className={cn("w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer", introOn ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700")}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", introOn ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>
                    {introOn && (
                      <div className="flex items-center justify-between pt-3.5">
                        <div>
                          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">인트로 소리</p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">채널 인트로 노래와 함께 (아이폰은 소리가 막혀 있으면 조용히 나와요)</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={introSound}
                          onClick={() => { const v = !introSound; setIntroSound(v); try { if (v) localStorage.removeItem('uzuhama_intro_sound_off'); else localStorage.setItem('uzuhama_intro_sound_off', '1'); } catch { /* */ } }}
                          className={cn("w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer", introSound ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700")}
                        >
                          <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", introSound ? "translate-x-4" : "translate-x-0")} />
                        </button>
                      </div>
                    )}
                    <BgmControl />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

        </div>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          기기와 데이터
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          {/* 기기 연결 (QR·코드) */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'devices' ? null : 'devices')}
              data-settings-section="devices"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Smartphone className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">기기 연결 (기록·재생목록 공유)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2.5 py-1 rounded-full border border-purple-200/60 dark:border-purple-800/60">{deviceLinked ? '연결됨' : 'QR'}</span>
                <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'devices' && "rotate-90")} />
              </div>
            </button>
            <AnimatePresence initial={false}>
              {activeSection === 'devices' && (
                <motion.div key="settings-accordion-devices" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }} className="overflow-hidden">
                  <div className="px-4 pb-4 pt-2 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <DeviceLinkPanel />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 이 기기 정보 (의견 보낼 때 붙는 기기 이름) */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'deviceInfo' ? null : 'deviceInfo')}
              data-settings-section="deviceInfo"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Smartphone className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">이 기기 정보</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'deviceInfo' && "rotate-90")} />
            </button>
            <AnimatePresence initial={false}>
              {activeSection === 'deviceInfo' && (
                <motion.div key="settings-accordion-deviceInfo" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }} className="overflow-hidden">
                  <div className="px-4 pb-4 pt-2 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <DeviceNameSetting />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 그래프 및 데이터 공유 설정 */}
          <div>
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'share' ? null : 'share')}
              data-settings-section="share"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <ShareBoxArrowIcon className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">그래프 및 데이터 공유 설정</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2.5 py-1 rounded-full border border-purple-200/60 dark:border-purple-800/60">
                  {enableWidgetShare ? '공유 활성화' : '공유 숨김'}
                </span>
                <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'share' && "rotate-90")} />
              </div>
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'share' && (
                <motion.div 
                  key="settings-accordion-share"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-1.5 space-y-3 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">위젯 공유 버튼 활성화</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">각 분석 카드 및 표의 우측 상단 이미지 공유 버튼 표시 여부</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enableWidgetShare}
                        onClick={handleToggleWidgetShare}
                        className={cn(
                          "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer",
                          enableWidgetShare ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                        )}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", enableWidgetShare ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <div>
                        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">공유 시 그래프 데이터 수치(라벨) 표시</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">그래프를 이미지로 공유할 때 막대나 데이터 포인트 위의 수치(라벨)를 포함</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={shareShowDataLabels}
                        onClick={handleToggleShareDataLabels}
                        className={cn(
                          "w-10 h-6 flex items-center rounded-full p-0.5 transition-colors shrink-0 cursor-pointer",
                          shareShowDataLabels ? "bg-purple-600" : "bg-zinc-300 dark:bg-zinc-700"
                        )}
                      >
                        <div className={cn("bg-white w-5 h-5 rounded-full shadow-sm transform transition-transform duration-200", shareShowDataLabels ? "translate-x-4" : "translate-x-0")} />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 데이터 관리 */}
          <div className="p-3.5 sm:p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Database className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <div>
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">데이터 관리</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">캐시 데이터 정리 및 설정 초기화</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button 
                type="button"
                onClick={handleAppRefresh}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors active:scale-95 cursor-pointer"
              >
                새로고침
              </button>
              <button 
                type="button"
                onClick={handleClearCacheClick}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 transition-colors active:scale-95 cursor-pointer"
              >
                캐시 삭제
              </button>
            </div>
          </div>

        </div>
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          베타 테스트
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden">
          {/* 정식: 안내를 읽고 베타 링크로 / 베타: 정식 버전으로 돌아가기 */}
          <button
            type="button"
            data-settings-section="beta"
            onClick={() => { if (isBetaSite()) { try { window.open(MAIN_URL, '_blank', 'noopener'); } catch { location.href = MAIN_URL; } } else setBetaJoin(true); }}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <FlaskConical className="w-5 h-5 text-zinc-600 dark:text-zinc-300 shrink-0" />
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-zinc-900 dark:text-white">{isBetaSite() ? '정식 버전으로 가기' : '베타 테스트 참여하기'}</span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400 break-keep">{isBetaSite() ? '지금은 베타예요 · uzuhama.web.app 을 열어요' : '새 기능을 먼저 써 보고 의견 보내기'}</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
        </div>
      </section>
      <BetaJoinSheet open={betaJoin} onClose={() => setBetaJoin(false)} />

      {/* 4. 정보 섹션 (기존 푸터 기능 및 채널 링크 완벽 통합) */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          정보
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          
          <button 
            type="button"
            onClick={onOpenNotice}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <Megaphone className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-white">공지사항</span>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400" />
          </button>

          {/* 패치노트 & 업데이트 공지 아카이브 바로가기 (세션 유지 인앱 라우팅) */}
          <button 
            type="button"
            onClick={() => {
              if (onOpenPatchNotes) {
                onOpenPatchNotes();
              } else {
                window.location.href = '/patch';
              }
            }}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <FileCode2 className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <div>
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">패치노트 & 업데이트 아카이브</span>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">버전별 패치노트, 핫픽스, 개발자 노트</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400" />
          </button>

          {onOpenSetup && (
            <button
              type="button"
              data-tour="settings-setup"
              onClick={onOpenSetup}
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Smartphone className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <div>
                  <span className="text-sm font-semibold text-zinc-900 dark:text-white">앱 설치 · 알림 · 캘린더 안내</span>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">내 기기 화면에 맞춰 한 단계씩 알려 드려요</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-400" />
            </button>
          )}

          {onOpenTutorial && (
            <button
              type="button"
              onClick={onOpenTutorial}
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Compass className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <div>
                  <span className="text-sm font-semibold text-zinc-900 dark:text-white">사이트 둘러보기 다시 보기</span>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">처음 왔을 때 나온 기능 안내를 다시 볼 수 있어요</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-400" />
            </button>
          )}

          <a 
            href="https://hushed-sailboat-ece.notion.site/d176b75d9cf94efbb96f5e5168bbe18a?source=copy_link"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <BookOpen className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <div>
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">사이트 안내</span>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">우주하마 방송 통계 안내 및 가이드 문서</p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-zinc-400" />
          </a>

          {/* 우주하마 공식 채널 링크 */}
          <div>
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'channels' ? null : 'channels')}
              data-settings-section="channels"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <ExternalLink className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">우주하마 공식 채널</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'channels' && "rotate-90")} />
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'channels' && (
                <motion.div 
                  key="settings-accordion-channels"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 space-y-2 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
                    <a 
                      href="https://www.youtube.com/@uzuhama" 
                      target="_blank" 
                      rel="noreferrer" 
                      className="flex items-center justify-between p-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-red-500"></span>
                        <span>유튜브 (YouTube)</span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                    </a>

                    <a 
                      href="https://chzzk.naver.com/c6e1c8cf1b128bd321cc2684c92b5a00" 
                      target="_blank" 
                      rel="noreferrer" 
                      className="flex items-center justify-between p-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <span>치지직 (CHZZK)</span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                    </a>

                    <a 
                      href="https://cafe.naver.com/uzuhama" 
                      target="_blank" 
                      rel="noreferrer" 
                      className="flex items-center justify-between p-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-green-500"></span>
                        <span>우주하마 네이버 팬카페</span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                    </a>

                    {system?.archiveSourceUrl && (
                      <a 
                        href={system.archiveSourceUrl} 
                        target="_blank" 
                        rel="noreferrer" 
                        className="flex items-center justify-between p-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/60 transition-colors text-xs font-semibold text-purple-600 dark:text-purple-400"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-purple-500"></span>
                          <span>우주하마 생방송 아카이브 시트</span>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-purple-400" />
                      </a>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 데이터 안내 및 주의사항 (경고문) */}
          <div>
            <button 
              type="button"
              onClick={() => setActiveSection(activeSection === 'disclaimer' ? null : 'disclaimer')}
              data-settings-section="disclaimer"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">데이터 · 예측 · AI 안내</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'disclaimer' && "rotate-90")} />
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'disclaimer' && (
                <motion.div 
                  key="settings-accordion-disclaimer"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50 space-y-2">
                    <p>※ 본 데이터는 <b>{firstYear}년 이후</b> 방송 데이터만 포함하며, 실제 방송 일정과 다를 수 있는 통계적 예측치예요.</p>
                    <p>※ 본 사이트는 사용자 설정(테마, 알림 설정 등) 유지를 위해 브라우저 로컬 저장소를 일부 사용해요.</p>
                    <p>※ 치지직 및 유튜브 데이터는 공용 API 및 공식 채널 공개 정보를 바탕으로 정기 수집/분석돼요.</p>
                    <p>※ 유튜브 영상·썸네일·제목은 <b>YouTube API 서비스</b>로 가져와요. 이용하시면 <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="underline">YouTube 서비스 약관</a>과 <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">Google 개인정보처리방침</a>이 함께 적용돼요.</p>
                    <p>※ 유튜브 계정을 연결했다면 <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="underline">Google 계정 › 보안 › 서드 파티 연결</a>에서 언제든 연결을 끊을 수 있어요.</p>
                    <p className="font-bold text-zinc-800 dark:text-zinc-200">※ 본 서비스는 우주하마 본인, 치지직(CHZZK), YouTube·Google과 어떠한 제휴 관계도 없는 비공식·비영리 팬 프로젝트예요. YouTube는 Google LLC의 상표예요.</p>
                    <p>※ <b>AI 영상 요약 · AI 검색 · 패치노트 요약</b>은 Google Gemini가 영상과 글을 보고 정리한 내용이에요.</p>
                    <p className="font-bold text-zinc-800 dark:text-zinc-200">※ AI는 실수할 수 있어요. 중요한 내용은 영상에서 직접 확인해 주세요.</p>
                    <p>※ 틀린 요약은 ⋮ › 신고 › 'AI 영상 요약이 틀려요'로 알려 주시면 고칠게요. AI 검색은 설정 › 보기·정렬·검색 › 검색 도우미에서 끌 수 있어요.</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>



          {/* 폰트 출처 및 라이선스 안내 */}
          <div>
            <button
              type="button"
              onClick={() => setActiveSection(activeSection === 'fontLicense' ? null : 'fontLicense')}
              data-settings-section="fontLicense"
              className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Type className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-900 dark:text-white">폰트 출처 및 라이선스</span>
              </div>
              <ChevronRight className={cn("w-4 h-4 text-zinc-400 transition-transform duration-200", activeSection === 'fontLicense' && "rotate-90")} />
            </button>

            <AnimatePresence initial={false}>
              {activeSection === 'fontLicense' && (
                <motion.div 
                  key="settings-accordion-font-license"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50 space-y-2">
                    <p className="font-bold text-zinc-900 dark:text-zinc-100 text-sm">배달의민족 한나체 Pro & 한나체 Air</p>
                    <p>• <b>서체 제공:</b> (주)우아한형제들 (Woowa Brothers Corp.)</p>
                    <p>• <b>사용 영역:</b> 제목/헤드라인 (한나체 Pro), 본문/줄글 (한나체 Air)</p>
                    <p>• <b>라이선스:</b> SIL Open Font License (OFL-1.1) / 무료 이용</p>
                    <p>• <b>라이선스 전문 요약:</b> 배달의민족 한나체의 지적재산권은 (주)우아한형제들에 있어요. 개인 및 기업 사용자를 포함한 모든 사용자에게 무료로 제공되며 자유롭게 수정하고 재배포할 수 있어요. (단, 폰트 파일 자체를 유료로 판매하는 행위는 금지돼요.)</p>
                    <div className="pt-1">
                      <a 
                        href="https://www.woowahan.com/#/fonts" 
                        target="_blank" 
                        rel="noreferrer" 
                        className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400 font-semibold hover:underline"
                      >
                        <span>우아한형제들 글꼴 공식 사이트 방문</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <a 
            href="/licenses"
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-white">오픈소스 라이선스</span>
            </div>
            <ExternalLink className="w-4 h-4 text-zinc-400" />
          </a>

        </div>
      </section>

      {/* 5. 법적 정보 섹션 */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 tracking-wider">
          법적 정보
        </h3>
        <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800/80 rounded-[24px] overflow-hidden divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
          
          <a 
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <Gavel className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-white">이용약관</span>
            </div>
            <ExternalLink className="w-4 h-4 text-zinc-400" />
          </a>

          <a 
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-between p-3.5 sm:p-4 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-white">개인정보처리방침</span>
            </div>
            <ExternalLink className="w-4 h-4 text-zinc-400" />
          </a>

        </div>
      </section>

      {/* 최하단 버전 정보 (클릭 시 관리자 진입 제거, v0.0.0+00 형식 정밀 지원) */}
      {(() => {
        const displayVer = appVersion;
        return (
          <div className="pt-4 text-center">
            <span 
              className="text-xs font-medium text-zinc-400 dark:text-zinc-500 tracking-wider select-text inline-block"
              title={`버전: ${displayVer}`}
            >
              {displayVer}
            </span>
          </div>
        );
      })()}

      {/* 관리자 검증 모달 */}
      {showAdminVerifyModal && (
        <AdminVerificationModal
          onClose={() => setShowAdminVerifyModal(false)}
          onSuccess={() => {
            setShowAdminVerifyModal(false);
            onClose?.();
            navigate('/admin');
          }}
        />
      )}

    </div>
  );
}


/** 저장 버튼: 누르면 어디에 담을지 (매번 묻기 · 사이트 재생목록 · 내 유튜브 재생목록) */
function SaveLocationRow() {
  const { lists, defaultListId, defaultYoutube } = useMyPlaylists();
  const def = defaultYoutube ? { name: `유튜브 ${defaultYoutube.title}` } : lists.find((l) => l.id === defaultListId);
  const [open, setOpen] = useState(false);
  const [ytOn, setYtOn] = useState(youtubeSaveEnabled());
  useEffect(() => onYoutubeConfig(() => setYtOn(youtubeSaveEnabled())), []);
  const [yt, setYt] = useState<{ state: 'idle' | 'loading' | 'list' | 'error'; lists?: YtPlaylist[]; error?: string }>(() => (cachedYoutubePlaylists() ? { state: 'list', lists: cachedYoutubePlaylists()! } : { state: 'idle' }));
  // 누른 그 순간에 불러야 구글 로그인 창이 막히지 않음
  const loadYt = () => { setYt({ state: 'loading' }); listMyYoutubePlaylists().then((l) => setYt({ state: 'list', lists: l })).catch((e) => setYt({ state: 'error', error: String(e?.message || e) })); };
  const opt = (on: boolean) => cn('w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-sm cursor-pointer', on ? 'bg-purple-50 dark:bg-purple-950/40 font-bold text-purple-700 dark:text-purple-300' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200');
  const dot = (on: boolean) => <span className={cn('w-4 h-4 rounded-full border-2 shrink-0', on ? 'border-purple-600 bg-purple-600 shadow-[inset_0_0_0_2px_white] dark:shadow-[inset_0_0_0_2px_#18181b]' : 'border-zinc-300 dark:border-zinc-600')} />;
  return (
    <div className="py-1.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">저장 버튼</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 break-keep">{def ? `누르면 묻지 않고 '${def.name}'에 저장해요` : '누를 때마다 저장할 재생목록을 물어봐요'}</p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} className="shrink-0 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-bold cursor-pointer">{open ? '닫기' : '바꾸기'}</button>
      </div>
      {open && (
        <div className="mt-2 space-y-1">
          <button type="button" onClick={() => { setDefaultList(null); setDefaultYoutube(null); }} className={opt(!def)}>{dot(!def)}매번 묻기</button>
          {lists.length > 0 && <p className="pt-1.5 px-1 text-[11px] font-bold text-zinc-500">이 사이트의 내 재생목록</p>}
          {lists.map((l) => (
            <button key={l.id} type="button" onClick={() => setDefaultList(l.id)} className={opt(!defaultYoutube && defaultListId === l.id)}>{dot(!defaultYoutube && defaultListId === l.id)}<span className="truncate">{l.name}</span></button>
          ))}
          {ytOn && (
            <>
              <p className="pt-1.5 px-1 text-[11px] font-bold text-zinc-500 flex items-center gap-1"><YoutubeLogo className="w-3.5 h-3.5 text-red-600" /> 내 유튜브 재생목록</p>
              {yt.state === 'list' ? (yt.lists || []).map((p) => (
                <button key={p.id} type="button" onClick={() => setDefaultYoutube({ id: p.id, title: p.title })} className={opt(defaultYoutube?.id === p.id)}>{dot(defaultYoutube?.id === p.id)}<span className="truncate">{p.title}</span></button>
              )) : (
                <button type="button" onClick={loadYt} disabled={yt.state === 'loading'} className="w-full px-3 py-2 rounded-xl text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer">
                  <span className="block font-semibold text-zinc-800 dark:text-zinc-100">{yt.state === 'loading' ? '불러오는 중…' : defaultYoutube ? `지금: ${defaultYoutube.title} · 다른 목록 고르기` : '유튜브 재생목록 불러와서 고르기'}</span>
                  <span className={cn('block text-[11px]', yt.state === 'error' ? 'text-red-600' : 'text-zinc-500')}>{yt.state === 'error' ? yt.error : '구글 계정으로 로그인해요 (쇼츠는 사이트 재생목록에 담겨요)'}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** 설정 > 보기·정렬·검색: 펼친 목록 한 페이지 개수, 정렬 기본값, 자판 */
function ViewPrefsPanel() {
  const prefs = usePrefs();
  const Seg = <K extends keyof UserPrefs>({ k, options }: { k: K; options: [UserPrefs[K], string][] }) => (
    <div className="flex flex-wrap gap-1 bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700/60 w-fit">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => setPref(k, v)}
          aria-pressed={prefs[k] === v}
          className={cn(
            'px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer',
            prefs[k] === v ? 'bg-white dark:bg-zinc-700 text-purple-600 dark:text-purple-300 shadow-2xs font-bold' : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const Row = ({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) => (
    <div className="py-1.5 space-y-2">
      <div>
        <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 font-hanna font-pro">{title}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{desc}</p>
      </div>
      {children}
    </div>
  );
  // 너무 많아서 세 칸으로 나눔: 보기 / 정렬 / 검색 (검색 도우미는 한 번에 고르기 + 자세히)
  const [part, setPart] = React.useState<'view' | 'sort' | 'search'>(() => { try { return (sessionStorage.getItem('uzuhama_viewprefs_part') as any) || 'view'; } catch { return 'view'; } });
  const pick = (x: 'view' | 'sort' | 'search') => { setPart(x); try { sessionStorage.setItem('uzuhama_viewprefs_part', x); } catch { /* */ } };
  const HELPERS: [keyof UserPrefs, string, string][] = [
    ['searchTypo', '오타·한/영 자동 보정', "'현강' → 현상, 'gustkd' → 현상"],
    ['searchChosung', '초성으로 찾기', 'ㅂㅌㄱㄹㅇㄷ → 배틀그라운드'],
    ['searchSmart', '중요한 단어 먼저', "'IQ 테스트' 는 IQ 가 들어간 걸 먼저, '테스트'만 맞는 건 빼요. 붙여 써도 나눠서 찾아요"],
    ['searchAlias', '게임 줄임말', '배그 → 배틀그라운드, 콜옵 → 콜 오브 듀티, 옵치 → 오버워치'],
    ['searchNatural', '말하듯 검색', "'겨울 특집 추천해줘', '무서운 거 보여줘' 처럼 써도 계절·분위기에 맞춰 찾아요"],
    ['searchRelated', '썸네일·태그에서도 찾기', '제목에 없어도 썸네일 글자·유튜브 태그·설명에 있으면 아래쪽에 보여 줘요'],
    ['searchAI', 'AI 검색', "AI가 영상을 미리 보고 정리해 둔 장면에서 찾아요. '귀신 나오는 장면'처럼 쓰면 그 장면 시간까지 알려 줘요"],
  ];
  const onCount = HELPERS.filter(([k]) => prefs[k] !== false).length;
  const mode = onCount === HELPERS.length ? 'all' : onCount === 0 ? 'none' : 'custom';
  const [detail, setDetail] = React.useState(mode === 'custom');
  const setAll = (v: boolean) => HELPERS.forEach(([k]) => setPref(k, v as any));
  return (
    <div className="px-4 pb-4 pt-3 space-y-3 bg-white/50 dark:bg-black/30 border-t border-zinc-200/50 dark:border-zinc-800/50">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800" role="tablist">
        {([['view', '보기'], ['sort', '정렬'], ['search', '검색']] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={part === k} onClick={() => pick(k)} className={cn('py-1.5 rounded-lg text-xs font-bold cursor-pointer', part === k ? 'bg-white dark:bg-zinc-700 text-purple-600 dark:text-purple-300 shadow-2xs' : 'text-zinc-500')}>{l}</button>
        ))}
      </div>

      {part === 'view' && (<>
        <div data-tour="settings-play">
        <Row title="영상 재생 기본값" desc="영상·생방송·쇼츠 버튼을 눌렀을 때 (카드 아래 큰 버튼은 늘 유튜브로)">
          <Seg k="listPlay" options={[['site', '사이트 안에서 재생'], ['link', '유튜브 링크로']]} />
        </Row>
        </div>
        <Row title="카드·목록 보기 바꾸기" desc="한 곳에서 바꾸면 모든 화면이 같이 바뀔지, 화면마다 따로 기억할지">
          <Seg k="viewStyleScope" options={[['global', '모든 화면 같이'], ['per-page', '화면마다 따로']]} />
        </Row>
        <Row title="펼친 목록 한 페이지 개수" desc="재생목록·몰아보기를 펼쳤을 때 한 번에 보이는 영상 수">
          <Seg k="collectionPageSize" options={PAGE_SIZE_OPTIONS.map((n) => [n, `${n}개`] as [number, string])} />
        </Row>
        <SaveLocationRow />
      </>)}

      {part === 'sort' && (<>
        <Row title="추천 영상" desc="홈·동영상 탭을 처음 열 때">
          <Seg k="recommendSort" options={[['upload', '업로드 최신순'], ['desc', '방송일 최신순'], ['asc', '과거순']]} />
        </Row>
        <Row title="검색했을 때" desc="검색어를 넣으면 이 순서로 (지우면 원래 정렬로)">
          <Seg k="searchSort" options={[['accuracy', '정확도순'], ['desc', '최신순'], ['asc', '과거순']]} />
        </Row>
        <Row title="쇼츠" desc="정렬 기준과 순서">
          <div className="flex flex-wrap gap-2">
            <Seg k="shortsSortBy" options={[['upload', '업로드일'], ['live', '방송일']]} />
            <Seg k="shortsOrder" options={[['desc', '최신순'], ['asc', '과거순']]} />
          </div>
        </Row>
      </>)}

      {part === 'search' && (<>
        <Row title="검색 도우미" desc="오타 보정·초성·줄임말·말하듯 검색·AI 검색 같은 도움 기능">
          <div className="grid grid-cols-3 gap-1.5">
            {([['all', '모두 켜기', '추천'], ['none', '글자 그대로', '똑같은 글자만'], ['custom', '직접 고르기', `${onCount}/${HELPERS.length}개 켬`]] as const).map(([k, l, d]) => (
              <button key={k} type="button" aria-pressed={k === 'custom' ? detail || mode === 'custom' : mode === k && !detail}
                onClick={() => { if (k === 'custom') setDetail(true); else { setAll(k === 'all'); setDetail(false); } }}
                className={cn('p-2 rounded-xl border text-left cursor-pointer', (k === 'custom' ? detail || mode === 'custom' : mode === k && !detail) ? 'border-purple-500 bg-purple-50 dark:bg-purple-950/40' : 'border-zinc-200 dark:border-zinc-700')}>
                <span className="block text-[length:calc(12.5px*var(--fs,1))] font-bold text-zinc-900 dark:text-white">{l}</span>
                <span className="block text-[length:calc(10.5px*var(--fs,1))] text-zinc-500">{d}</span>
              </button>
            ))}
          </div>
        </Row>
        {detail && HELPERS.map(([k, title, desc]) => {
          const on = prefs[k] !== false;
          return (
            <div key={k} className="flex items-center justify-between gap-3 py-1.5">
              <div className="min-w-0">
                <p className="text-[length:calc(13px*var(--fs,1))] font-semibold text-zinc-800 dark:text-zinc-200">{title}</p>
                <p className="text-[length:calc(11px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 break-keep">{desc}</p>
              </div>
              <button type="button" role="switch" aria-checked={on} aria-label={title} onClick={() => setPref(k, !on as any)}
                className={cn('relative shrink-0 w-11 h-6 rounded-full transition-colors cursor-pointer', on ? 'bg-purple-600' : 'bg-zinc-300 dark:bg-zinc-700')}>
                <span className={cn('absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
              </button>
            </div>
          );
        })}
      </>)}
    </div>
  );
}

