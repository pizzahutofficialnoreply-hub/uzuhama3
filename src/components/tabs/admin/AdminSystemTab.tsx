import React, { useState, useEffect } from 'react';
import { deleteField } from 'firebase/firestore';
import { AppData, SystemConfig } from '../../../types';
import { 
  AlertTriangle, Bell, Plane, Shield, Database, 
  Save, Sparkles, Activity, BarChart3, FileText 
} from 'lucide-react';
import { MaintenanceSubTab } from './system/MaintenanceSubTab';
import { NoticesSubTab } from './system/NoticesSubTab';
import { AbsenceHealthSubTab } from './system/AbsenceHealthSubTab';
import { PushNotificationSubTab } from './system/PushNotificationSubTab';
import { TermsPolicySubTab } from './system/TermsPolicySubTab';
import { DataOptionsSubTab } from './system/DataOptionsSubTab';
import { OnboardingSubTab } from './system/OnboardingSubTab';
import { AutomationSubTab } from './system/AutomationSubTab';
import { VisitStatsCard } from './system/VisitStatsCard';
import { ReadStatsCard } from './system/ReadStatsCard';
import { WeeklyReportCard } from './system/WeeklyReportCard';
import { ClientErrorsCard } from './system/ClientErrorsCard';
import { SelfTestCard } from './system/SelfTestCard';
import { TestModeCard } from './system/TestModeCard';
import { DdayEventsCard } from './system/DdayEventsCard';
import { TitleDecorCard } from './system/TitleDecorCard';
import { DataCheckCard } from './system/DataCheckCard';
import { SearchTuningCard } from './system/SearchTuningCard';
import { AdminSecurityCard } from './system/AdminSecurityCard';
import { BackupCard } from './system/BackupCard';

/**
 * 관리자 › 시스템: 하위 탭 (자주 보는 순서)
 *  현황 · 방송·휴방 · 공지·알림 · 꾸미기·첫 화면 · 점검 · 자동화 · 약관 · 보안·데이터
 */
export type SystemSubTabId = 'overview' | 'absence' | 'notices' | 'decor' | 'maintenance' | 'automation' | 'terms' | 'data';
const SUBTAB_KEY = 'uzuhama_admin_system_subtab';
const SUBTAB_IDS: SystemSubTabId[] = ['overview', 'absence', 'notices', 'decor', 'maintenance', 'automation', 'terms', 'data'];
/** 저장 버튼이 필요한 탭 (설정 값을 고치는 탭만) */
const EDIT_TABS = new Set<SystemSubTabId>(['absence', 'notices', 'decor', 'maintenance', 'terms', 'data']);

/** 하위 탭의 하위 탭: 긴 화면을 한 번에 하나씩 보여 줌 (고른 것은 이 탭을 다시 열어도 기억) */
export function Nested({ k, items }: { k: string; items: [string, string, React.ReactNode][] }) {
  const key = `uzuhama_admin_nested_${k}`;
  const [cur, setCur] = useState<string>(() => { try { const v = sessionStorage.getItem(key); return items.some((i) => i[0] === v) ? (v as string) : items[0][0]; } catch { return items[0][0]; } });
  const pick = (v: string) => { setCur(v); try { sessionStorage.setItem(key, v); } catch { /* */ } };
  const active = items.find((i) => i[0] === cur) || items[0];
  return (
    <div className="space-y-5">
      <div role="tablist" className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
        {items.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={active[0] === id} onClick={() => pick(id)}
            className={`shrink-0 px-3.5 py-1.5 rounded-xl text-[length:calc(12.5px*var(--fs,1))] font-bold cursor-pointer transition-colors ${active[0] === id ? 'bg-purple-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'}`}>{label}</button>
        ))}
      </div>
      {active[2]}
    </div>
  );
}

export function AdminSystemTab({ 
  data, 
  onUpdateSystemConfig 
}: { 
  data: AppData, 
  onUpdateSystemConfig?: (sys: Partial<SystemConfig>) => Promise<void> 
}) {
  const [activeSubTab, setActiveSubTabRaw] = useState<SystemSubTabId>(() => {
    try { const v = sessionStorage.getItem(SUBTAB_KEY) as SystemSubTabId; if (SUBTAB_IDS.includes(v)) return v; } catch { /* */ }
    return 'overview';
  });
  const setActiveSubTab = (v: SystemSubTabId) => { setActiveSubTabRaw(v); try { sessionStorage.setItem(SUBTAB_KEY, v); } catch { /* */ } };
  const [saving, setSaving] = useState(false);

  const [systemEdit, setSystemEdit] = useState<Partial<SystemConfig>>({
    noticeContent: data.system?.noticeContent || '',
    absenceReason: data.system?.absenceReason || '',
    customAbsenceReason: data.system?.customAbsenceReason || '',
    illnessName: data.system?.illnessName || '',
    illnessSummary: data.system?.illnessSummary || '',
    illnessSource: data.system?.illnessSource || '',
    illnessSourceUrl: data.system?.illnessSourceUrl || '',
    absenceDuration: data.system?.absenceDuration || '',
    maintenance: data.system?.maintenance || false,
    maintenanceTitle: data.system?.maintenanceTitle || '',
    maintenanceContent: data.system?.maintenanceContent || '',
    maintenanceStart: data.system?.maintenanceStart || '',
    maintenanceEnd: data.system?.maintenanceEnd || '',
    maintenanceLinkUrl: data.system?.maintenanceLinkUrl || '',
    maintenanceLinkText: data.system?.maintenanceLinkText || '',
    maintenanceLinks: data.system?.maintenanceLinks || (data.system?.maintenanceLinkUrl ? [{ url: data.system.maintenanceLinkUrl, title: data.system.maintenanceLinkText || '' }] : []),
    maintenanceHistory: data.system?.maintenanceHistory || [],
    maintenanceStatusText: data.system?.maintenanceStatusText || '점검 진행 중',
    maintenanceNote: data.system?.maintenanceNote || '없음',
    maintenanceChanges: data.system?.maintenanceChanges || [
      '데이터베이스 점검 및 최적화',
      '서버 연동 점검',
      '서비스 코드 수정 및 테스트'
    ],
    recurringMaintenance: data.system?.recurringMaintenance || {
      enabled: false,
      intervalWeeks: 1,
      dayOfWeek: 6,
      startTime: '10:00',
      endTime: '16:00',
      autoApply: false
    },
    adminEmail: data.system?.adminEmail || '',
    noticeType: data.system?.noticeType || 'none',
    noticeList: data.system?.noticeList || [],
    termsOfService: data.system?.termsOfService || '',
    privacyPolicy: data.system?.privacyPolicy || '',
    preface: data.system?.preface || '',
    travelStart: data.system?.travelStart || '',
    travelEnd: data.system?.travelEnd || '',
    recentVideoUploadDate: data.system?.recentVideoUploadDate || '',
    appVersion: data.system?.appVersion || '1.0.0',
    latestIphone: data.system?.latestIphone || '',
    latestGalaxy: data.system?.latestGalaxy || '',
    termsVersion: data.system?.termsVersion || 1,
    ...(data.system?.termsRevision ? { termsRevision: data.system.termsRevision } : {}),
    termsHistory: data.system?.termsHistory || [],
    showLegacyCategoryAnalysis: data.system?.showLegacyCategoryAnalysis !== false,
    tutorialEnabled: data.system?.tutorialEnabled !== false,
    archiveSourceUrl: data.system?.archiveSourceUrl || '',
    absenceReasonOptions: data.system?.absenceReasonOptions || [
      "개인 사정",
      "건강 문제/컨디션 난조",
      "인터넷/장비 이슈",
      "가족 행사/일정",
      "지각",
      "기타 (직접 입력)"
    ],
    feedbackTabs: data.system?.feedbackTabs || [
      "요약 탭",
      "기록 탭",
      "분석 탭",
      "검색 탭",
      "데이터 제보 (+)",
      "설정",
      "패치노트",
      "기타"
    ]
  });

  useEffect(() => {
    if (data.system) {
      setSystemEdit(prev => {
        const next = {
          ...prev,
          ...data.system,
          maintenanceLinks: data.system?.maintenanceLinks || (data.system?.maintenanceLinkUrl ? [{ url: data.system.maintenanceLinkUrl, title: data.system.maintenanceLinkText || '' }] : prev.maintenanceLinks),
          maintenanceChanges: data.system?.maintenanceChanges || prev.maintenanceChanges,
          recurringMaintenance: data.system?.recurringMaintenance || prev.recurringMaintenance,
        };
        // 병명이 아닌 사유로 설정된 경우 기존 병명 데이터가 화면에 남아있지 않도록 제거
        if (next.absenceReason !== '병명') {
          delete next.illnessName;
          delete next.illnessSummary;
          delete next.illnessSource;
          delete next.illnessSourceUrl;
          delete next.diseaseName;
          delete next.diseaseSummary;
          delete next.diseaseSource;
          delete next.diseaseSourceUrl;
        }
        if (next.absenceReason !== '직접 입력' && next.absenceReason !== '기타 (직접 입력)') {
          delete next.customAbsenceReason;
        }
        return next;
      });
    }
  }, [data.system]);

  const handleChange = (key: keyof SystemConfig, value: any) => {
    setSystemEdit(prev => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!onUpdateSystemConfig) return;
    setSaving(true);
    try {
      const configToSave: Partial<SystemConfig> = { ...systemEdit };
      if (configToSave.absenceReason !== '병명') {
        configToSave.illnessName = deleteField() as any;
        configToSave.illnessSummary = deleteField() as any;
        configToSave.illnessSource = deleteField() as any;
        configToSave.illnessSourceUrl = deleteField() as any;
        configToSave.diseaseName = deleteField() as any;
        configToSave.diseaseSummary = deleteField() as any;
        configToSave.diseaseSource = deleteField() as any;
        configToSave.diseaseSourceUrl = deleteField() as any;
      }
      if (configToSave.absenceReason !== '직접 입력' && configToSave.absenceReason !== '기타 (직접 입력)') {
        configToSave.customAbsenceReason = deleteField() as any;
      }
      await onUpdateSystemConfig(configToSave);
      setSystemEdit(configToSave);
      alert('시스템 설정이 성공적으로 저장되었어요.');
    } catch (err: any) {
      console.error('handleSave error:', err);
      alert('시스템 설정 저장 중 오류가 발생했어요:\n' + (err?.message || '알 수 없는 오류'));
    } finally {
      setSaving(false);
    }
  };

  const activeNotices = (systemEdit.noticeList || []).filter(n => n.active).length;
  const subTabs: { id: SystemSubTabId; label: string; icon: any; desc: string; badge?: string; badgeColor?: string }[] = [
    { id: 'overview', label: '현황', icon: BarChart3, desc: '방문자 수 · DB 읽기 · 주간 리포트 · 앱 오류 · 자체 점검' },
    { id: 'absence', label: '방송·휴방', icon: Plane, desc: '장기 휴방·건강 정보 · 날짜 지정(방송 예정일·휴방일) · 생방송 화면 테스트',
      badge: systemEdit.absenceReason ? '설정됨' : undefined, badgeColor: 'bg-amber-500 text-white' },
    { id: 'notices', label: '공지·알림', icon: Bell, desc: '공지사항 목록·노출 방식 · 일러두기 · 웹 푸시 알림 보내기',
      badge: activeNotices > 0 ? `${activeNotices}` : undefined, badgeColor: 'bg-purple-600 text-white' },
    { id: 'decor', label: '꾸미기·첫 화면', icon: Sparkles, desc: 'D-DAY·기념일 · 제목 꾸미기 · 서비스 모드 · 처음 시작 화면' },
    { id: 'maintenance', label: '점검', icon: AlertTriangle, desc: '점검 모드 · 점검 일정 · 정기 점검 · 점검 화면 문구',
      badge: systemEdit.maintenance ? 'ON' : undefined, badgeColor: 'bg-red-500 text-white' },
    { id: 'automation', label: '자동화', icon: Activity, desc: '알림 자동 확인 · 방송 기록 자동 만들기 · 편집본 자동 연결 · 자동 패치 · 검색 색인 · 채널 목록 · 데이터 점검 · 검색 조정' },
    { id: 'terms', label: '약관', icon: FileText, desc: '이용약관·개인정보처리방침 원문 · 개정안 발행·전자고지' },
    { id: 'data', label: '보안·데이터', icon: Shield, desc: '관리자 보안 · 백업 · 앱 버전·표시 설정 · 의견 위치 목록 · DB 이관' },
  ];
  const cur = subTabs.find((t) => t.id === activeSubTab) || subTabs[0];

  return (
    <div className="space-y-6">
      {/* 탭 안의 탭: 서브탭 네비게이션 바 */}
      <div className="border border-black/[0.06] dark:border-white/10 rounded-full p-1 shadow-sm sticky top-[calc(env(safe-area-inset-top,0px)+64px)] z-20 backdrop-blur-xl bg-white/85 dark:bg-zinc-900/85">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 px-0.5">
          {subTabs.map(tab => {
            const isActive = activeSubTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[length:calc(13px*var(--fs,1))] font-bold transition-all shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-zinc-200/80 dark:bg-white/15 text-zinc-950 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-purple-600 dark:text-purple-400' : 'text-zinc-500 dark:text-zinc-400'}`} />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span className={`px-1.5 py-0.2 rounded-full text-[length:calc(10px*var(--fs,1))] font-extrabold ${tab.badgeColor}`}>
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <p className="-mt-3 px-2 text-[length:calc(12px*var(--fs,1))] text-zinc-500 dark:text-zinc-400 break-keep">{cur.desc}</p>

      {/* 세부 서브탭 렌더링 (긴 화면은 하위 탭의 하위 탭으로 나눔) */}
      <div className="min-h-[500px] space-y-6">
        {activeSubTab === 'overview' && (
          <Nested k="overview" items={[
            ['visit', '방문자', <VisitStatsCard />],
            ['reads', 'DB 읽기', <ReadStatsCard />],
            ['weekly', '주간 리포트', <WeeklyReportCard />],
            ['errors', '앱 오류', <ClientErrorsCard />],
            ['selftest', '자체 점검', <SelfTestCard />],
          ]} />
        )}

        {activeSubTab === 'maintenance' && (
          <Nested k="maintenance" items={[
            ['master', '점검 켜기', <MaintenanceSubTab section="master" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['regular', '정기 점검', <MaintenanceSubTab section="regular" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['detail', '진행 항목', <MaintenanceSubTab section="detail" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['text', '점검 문구', <MaintenanceSubTab section="text" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['done', '완료 안내', <MaintenanceSubTab section="done" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['links', '링크', <MaintenanceSubTab section="links" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
          ]} />
        )}

        {activeSubTab === 'notices' && (
          <Nested k="notices" items={[
            ['mode', '노출 방식', <NoticesSubTab section="mode" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['list', '공지 목록', <NoticesSubTab section="list" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['preface', '일러두기', <NoticesSubTab section="preface" systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['push', '웹 푸시', <PushNotificationSubTab />],
          ]} />
        )}

        {activeSubTab === 'absence' && (
          <Nested k="absence" items={[
            ['absence', '휴방·날짜 지정', <AbsenceHealthSubTab systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
            ['test', '생방송 화면 테스트', <TestModeCard />],
          ]} />
        )}

        {activeSubTab === 'terms' && (
          <Nested k="terms" items={[
            ['amend', '개정안', <TermsPolicySubTab section="amend" systemEdit={systemEdit} handleChange={handleChange} onUpdateSystemConfig={onUpdateSystemConfig} onSave={handleSave} saving={saving} />],
            ['original', '원문', <TermsPolicySubTab section="original" systemEdit={systemEdit} handleChange={handleChange} onUpdateSystemConfig={onUpdateSystemConfig} onSave={handleSave} saving={saving} />],
          ]} />
        )}

        {activeSubTab === 'decor' && (
          <Nested k="decor" items={[
            ['dday', 'D-DAY·기념일', <DdayEventsCard value={(systemEdit.events as any) || []} onChange={(v) => handleChange('events', v)} />],
            ['title', '제목 꾸미기', <TitleDecorCard value={((systemEdit as any).titleDecor as any) || []} onChange={(v) => handleChange('titleDecor' as any, v)} />],
            ['first', '서비스·첫 화면', <OnboardingSubTab systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} onUpdateSystemConfig={onUpdateSystemConfig} />],
          ]} />
        )}

        {activeSubTab === 'automation' && (
          <Nested k="automation" items={[
            ['auto', '자동화', <AutomationSubTab />],
            ['check', '데이터 점검', <DataCheckCard />],
            ['search', '검색 튜닝', <SearchTuningCard />],
          ]} />
        )}

        {activeSubTab === 'data' && (
          <Nested k="data" items={[
            ['security', '관리자 보안', <AdminSecurityCard />],
            ['backup', '백업', <BackupCard />],
            ['options', '표시·데이터 설정', <DataOptionsSubTab systemEdit={systemEdit} handleChange={handleChange} onSave={handleSave} saving={saving} />],
          ]} />
        )}
      </div>

      {/* 전체 저장 플로팅 액션 바 (설정을 고치는 탭에서만) */}
      {EDIT_TABS.has(activeSubTab) && <div className="flex justify-end pt-4 pb-2 sticky bottom-[calc(max(10px,env(safe-area-inset-bottom)-12px)+66px)] sm:bottom-6 z-30 pointer-events-auto">
        <button 
          onClick={handleSave}
          disabled={saving}
          className="w-full sm:w-auto bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-bold px-8 py-3 rounded-2xl shadow-xl transition-all hover:-translate-y-0.5 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? '시스템 설정 저장 중...' : '모든 시스템 설정 저장'}</span>
        </button>
      </div>}
    </div>
  );
}
