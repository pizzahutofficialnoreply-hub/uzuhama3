import { confirmSheet, chooseSheet } from '../../utils/ui';

const TrendTooltip = ({ active, payload, label }: any) => {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<any>(null);
  const currentKeyRef = useRef<string>('');

  const dataKey = (active && payload && payload.length)
    ? `${label || ''}_${payload[0]?.value}_${payload[0]?.payload?.datesDesc || ''}`
    : '';

  useEffect(() => {
    if (active && payload && payload.length) {
      if (currentKeyRef.current !== dataKey) {
        currentKeyRef.current = dataKey;
        setVisible(true);

        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          setVisible(false);
        }, 2200);
      }
    } else {
      if (currentKeyRef.current !== '') {
        currentKeyRef.current = '';
        setVisible(false);
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [active, dataKey]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (visible && active && payload && payload.length) {
    return (
      <div className="bg-white/95 dark:bg-zinc-800/95 backdrop-blur-md p-3 rounded-xl shadow-xl border border-zinc-200 dark:border-zinc-700 text-sm pointer-events-none transition-opacity duration-300">
        <p className="font-bold text-zinc-900 dark:text-white mb-1">{payload[0]?.payload?.weekFull || label} 주간</p>
        <p className="text-purple-600 dark:text-purple-400 font-medium">방송 횟수: {payload[0].payload?.count}회</p>
        {payload[0].payload?.count2 != null && <p className="font-medium" style={{ color: '#f59e0b' }}>비교 기간 같은 순번 주: {payload[0].payload.count2}회</p>}
        <p className="text-zinc-500 dark:text-zinc-400 text-xs mt-1">방송일: {payload[0].payload.datesDesc}</p>
      </div>
    );
  }
  return null;
};

import { StatsSummary } from '../stats/StatsSummary';
import { useState, useMemo, useEffect, useRef } from 'react';
import { BarChart, Bar, LineChart, Line, PieChart, Pie, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine, LabelList } from 'recharts';
import { format, startOfYear, startOfMonth, endOfMonth, parseISO, startOfWeek, endOfWeek, eachDayOfInterval, subDays, subYears, formatISO, addDays } from 'date-fns';
import { AppData, BroadcastLog } from '../../types';
import { CustomTooltip, DottedBarCursor } from '../CustomTooltip';
import { parseTimeString, parseTimeTo24, cn, useBodyScrollLock, formatWeekTick } from '../../utils';
import { Download, FileText, AlertCircle, X, HelpCircle, CalendarRange } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { BroadcastHeatmap } from '../stats/BroadcastHeatmap';
import { CategoryStatsTab } from '../stats/CategoryStatsTab';
import { simplePresets, yearRanges, type Range as CmpRange } from '../stats/CompareStats';
/** 지금 기간 = 기존 색, 비교 기간 = 주황 */
const COLOR_A = '#7791c1';
const COLOR_B = '#f59e0b';
import { SmartTrendLabel } from '../stats/SmartTrendLabel';
import { StatInsightSummary } from '../stats/StatInsightSummary';
import { WidgetShareButton } from '../common/WidgetShareButton';
import { HEATMAP_LEVEL_COLORS, getBroadcastHeatmapLevel } from '../../utils/heatmapUtils';
import { wideAt } from '../../utils/layoutSize';
import { fmtHM } from '../../utils/fmtHM';

const PDF_CATEGORY_PALETTE = [
  '#93a9d2', '#93c5fd', '#6ee7b7', '#fcd34d', '#f472b6',
  '#818cf8', '#5eead4', '#fdba74', '#aebfdf', '#67e8f9'
];

interface DetailedStatsTabProps {
  data: AppData;
  fetchLogs?: (startDate: string, endDate: string) => Promise<void>;
  isActive?: boolean;
  onNavigateToCalendar?: (dateStr: string) => void;
  onNavigateToRecommend?: (category?: string, searchTerm?: string) => void;
}

/** 비교 기간 표시 띠 (따로 보여 주는 표·카테고리 위) */
function CompareBadge({ range }: { range: { start: string; end: string } }) {
  return (
    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#f59e0b' }} />
      <span style={{ color: '#d97706' }}>비교 기간</span>
      <span className="tabular-nums">{range.start} ~ {range.end}</span>
    </div>
  );
}

/** 기간 하나의 분석 숫자 (비교 기간에도 같은 계산을 씀) */
function computeDetailedStats(logsArray: BroadcastLog[], startDate: string, endDate: string, excl: { start: string; end: string }[] = []) {
    const isExcl = (d: Date) => { if (!excl.length) return false; const k = format(d, 'yyyy-MM-dd'); return excl.some((x) => k >= x.start && k <= x.end); };
    const dailyMap: Record<string, number> = { '일': 0, '월': 0, '화': 0, '수': 0, '목': 0, '금': 0, '토': 0 };
    const dailyTimeMap: Record<string, Record<string, number>> = { '일': {}, '월': {}, '화': {}, '수': {}, '목': {}, '금': {}, '토': {} };
    const hourMap: Record<string, number> = {};
    for (let i = 0; i < 24; i++) {
      hourMap[`${i}:00`] = 0;
    }
    for (let i = 0; i < 24; i++) {
      hourMap[`${i}:00`] = 0;
    }
    const exactTimeMap: Record<string, number> = {};
    const durationMap: Record<string, number> = {
      '1시간 대': 0,
      '2시간 대': 0,
      '3시간 대': 0,
      '4시간 이상': 0,
    };
    const trendMap: Record<string, { count: number, dates: Set<string> }> = {};

    let total = logsArray.length;
    let timedTotal = 0;
    let durationTotal = 0;
    const hasValidTime = (l: any) => typeof l?.time === 'string' && /^\s*\d{1,2}:\d{2}/.test(l.time);

    // 조회 기간 내 모든 주차(week)를 사전에 0으로 초기화하여, 방송이 없던 주도 누락 없이 표시
    let rangeStartWeek: Date | null = null;
    let rangeEndWeek: Date | null = null;
    if (startDate && endDate) {
      const pStart = parseISO(startDate);
      const pEnd = parseISO(endDate);
      if (!isNaN(pStart.getTime()) && !isNaN(pEnd.getTime()) && pStart <= pEnd) {
        rangeStartWeek = startOfWeek(pStart);
        rangeEndWeek = startOfWeek(pEnd);
      }
    }
    if (!rangeStartWeek || !rangeEndWeek) {
      if (logsArray.length > 0) {
        const sortedD = logsArray.map(l => l.date).filter(Boolean).sort();
        rangeStartWeek = startOfWeek(parseISO(sortedD[0]));
        rangeEndWeek = startOfWeek(parseISO(sortedD[sortedD.length - 1]));
      }
    }

    if (rangeStartWeek && rangeEndWeek && rangeStartWeek <= rangeEndWeek) {
      let curW = new Date(rangeStartWeek);
      while (curW <= rangeEndWeek) {
        const wKey = format(curW, 'yyyy-MM-dd');
        trendMap[wKey] = { count: 0, dates: new Set() };
        curW = addDays(curW, 7);
      }
    }

    logsArray.forEach(log => {
      const dateObj = parseISO(log.date);
      const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
      dailyMap[dayNames[dateObj.getDay()]]++;

      // 시작 시각·방송 길이가 없는 기록(2025년 이전 아카이브 등)은 시간·길이 통계에서 제외
      // (예전에는 시각 없음 → 0시, 길이 없음 → 4시간 이상으로 잘못 집계됨)
      if (hasValidTime(log)) {
        timedTotal++;
        const timeObj = parseTimeTo24(log.time);
        const hourLabel = `${timeObj.hour}:00`;
        hourMap[hourLabel] = (hourMap[hourLabel] || 0) + 1;
        const exactLabel = `${timeObj.hour}시 대`;
        exactTimeMap[exactLabel] = (exactTimeMap[exactLabel] || 0) + 1;
        const dayName = dayNames[dateObj.getDay()];
        dailyTimeMap[dayName][exactLabel] = (dailyTimeMap[dayName][exactLabel] || 0) + 1;
      }

      if (typeof log.durationHours === 'number' && log.durationHours > 0) {
        durationTotal++;
        if (log.durationHours < 2) durationMap['1시간 대']++;
        else if (log.durationHours < 3) durationMap['2시간 대']++;
        else if (log.durationHours < 4) durationMap['3시간 대']++;
        else durationMap['4시간 이상']++;
      }

      const weekStart = format(startOfWeek(dateObj), 'yyyy-MM-dd');
      if (!trendMap[weekStart]) trendMap[weekStart] = { count: 0, dates: new Set() };
      trendMap[weekStart].count++;
      trendMap[weekStart].dates.add(log.date);
    });

    // 조회 기간 내 각 요일이 실제로 몇 번 존재했는지 산출하여 요일별 실제 방송 확률 및 평균 계산
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const weekdayOccurrenceMap: Record<string, number> = { '일': 0, '월': 0, '화': 0, '수': 0, '목': 0, '금': 0, '토': 0 };

    let rangeStart = parseISO(startDate);
    let rangeEnd = parseISO(endDate);
    const now = new Date();
    if (rangeEnd > now) rangeEnd = now;

    if (!isNaN(rangeStart.getTime()) && !isNaN(rangeEnd.getTime()) && rangeStart <= rangeEnd) {
      const cur = new Date(rangeStart);
      while (cur <= rangeEnd) {
        const dName = dayNames[cur.getDay()];
        if (!isExcl(cur)) weekdayOccurrenceMap[dName]++;
        cur.setDate(cur.getDate() + 1);
      }
    } else if (logsArray.length > 0) {
      const dates = logsArray.map(l => l.date).sort();
      const minD = parseISO(dates[0]);
      const maxD = parseISO(dates[dates.length - 1]);
      const cur = new Date(minD);
      while (cur <= maxD) {
        const dName = dayNames[cur.getDay()];
        weekdayOccurrenceMap[dName]++;
        cur.setDate(cur.getDate() + 1);
      }
    }

    // 요일별 실제 방송 진행 일수 집계 (하루에 여러 번 켜도 해당 일자 방송 여부는 1일로 반영)
    const uniqueDatesByWeekday: Record<string, Set<string>> = {
      '일': new Set(), '월': new Set(), '화': new Set(), '수': new Set(), '목': new Set(), '금': new Set(), '토': new Set()
    };
    logsArray.forEach(log => {
      const dateObj = parseISO(log.date);
      const dayName = dayNames[dateObj.getDay()];
      uniqueDatesByWeekday[dayName].add(log.date);
    });

    const dailyStatsArray = dayNames.map(day => {
      const totalWeekdayOccurrences = weekdayOccurrenceMap[day] || 0;
      const broadcastDays = uniqueDatesByWeekday[day].size;
      const probability = totalWeekdayOccurrences > 0
        ? Math.min(100, (broadcastDays / totalWeekdayOccurrences) * 100)
        : (total > 0 ? (dailyMap[day] / total) * 100 : 0);

      return {
        day,
        count: dailyMap[day],
        broadcastDays,
        totalDays: totalWeekdayOccurrences,
        probability
      };
    });

    const hourStatsArray = Object.keys(hourMap).map(time => {
      const h = parseInt(time);
      return {
        time,
        label: `${h >= 12 ? '오후' : '오전'} ${h % 12 || 12}시대`,
        count: hourMap[time],
        probability: timedTotal > 0 ? (hourMap[time] / timedTotal) * 100 : 0,
        hour: h
      };
    }).filter(stat => stat.hour >= 12 || stat.count > 0)
      .sort((a, b) => a.hour - b.hour);

    const exactTimeStatsArray = Object.keys(exactTimeMap).map(label => {
      return {
        label,
        count: exactTimeMap[label],
        probability: timedTotal > 0 ? (exactTimeMap[label] / timedTotal) * 100 : 0
      };
    }).sort((a, b) => b.count - a.count);

    const durationStatsArray = Object.keys(durationMap).map(label => ({
      label,
      count: durationMap[label],
      probability: durationTotal > 0 ? (durationMap[label] / durationTotal) * 100 : 0
    }));

    const trendStatsArray = Object.keys(trendMap).sort().map(week => {
      const weekStartDate = parseISO(week);
      let weekStartLabel = format(weekStartDate, 'MM/dd');
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStartDate);
        d.setDate(d.getDate() + i);
        if (d.getMonth() === 0 && d.getDate() === 1) {
          weekStartLabel = '01/01';
          break;
        }
      }
      return {
        week: weekStartLabel,
        // 축·툴팁은 연도까지 포함한 고유 키로 (기간이 1년을 넘으면 MM/dd 가 겹쳐 툴팁이 엉뚱한 주를 가리키던 문제)
        weekKey: week,
        weekFull: format(weekStartDate, 'yyyy.MM.dd'),
        count: trendMap[week].count,
        datesDesc: trendMap[week].dates.size > 0 ? Array.from(trendMap[week].dates).sort().map((d) => format(parseISO(d), 'M/d')).join(', ') : '방송 없음 (0회)'
      };
    });

    // 요일별 실제 방송 확률의 평균값 (고정 14.3%가 아닌 조회 기간의 실질 일평균 확률 반영)
    const validProbabilities = dailyStatsArray.map(d => d.probability);
    const avgDaily = validProbabilities.length > 0
      ? validProbabilities.reduce((acc, p) => acc + p, 0) / validProbabilities.length
      : 0;

    return { dailyStatsArray, hourStatsArray, exactTimeStatsArray, durationStatsArray, dailyTimeMap, trendStatsArray, avgDaily, total };
}

export function DetailedStatsTab({ 
  data, 
  fetchLogs, 
  isActive = true,
  onNavigateToCalendar,
  onNavigateToRecommend
}: DetailedStatsTabProps) {
  const printRef = useRef<HTMLDivElement>(null);
  
  // 데이터가 존재하는 가장 최신 연도를 기본 시작일로 지정
  const latestYear = useMemo(() => {
    const dates = Object.values(data.logs || {}).map(l => l.date).filter(Boolean).sort();
    if (dates.length > 0) {
      return dates[dates.length - 1].substring(0, 4);
    }
    return new Date().getFullYear().toString();
  }, [data.logs]);

  const firstYear = useMemo(() => {
    const dates = Object.values(data.logs || {}).map(l => l.date).filter(Boolean).sort();
    return dates.length > 0 ? dates[0].substring(0, 4) : '2016';
  }, [data.logs]);

  const { firstDateStr, maxDateStr } = useMemo(() => {
    const dates = Object.values(data.logs || {}).map(l => l.date).filter(Boolean).sort();
    const minD = dates.length > 0 ? dates[0] : '2016-01-01';
    const latestDbDate = dates.length > 0 ? dates[dates.length - 1] : format(new Date(), 'yyyy-MM-dd');
    const today = format(new Date(), 'yyyy-MM-dd');
    const maxD = latestDbDate > today ? latestDbDate : today;
    return { firstDateStr: minD, maxDateStr: maxD };
  }, [data.logs]);

  // 처음엔 '올해' (1월 1일 ~ 오늘) — 기록의 마지막 해가 아니라 지금 해로 (그래야 '올해' 칩이 켜져 보임)
  const defaultStartDate = `${new Date().getFullYear()}-01-01`; void latestYear;
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [activeSubTab, setActiveSubTab] = useState<'trend' | 'day' | 'category'>('trend');
  // 비교: 날짜 옆 + 로 기간 하나를 더 고르면 지금 분석 위에 덧씌워 비교
  const [range2, setRange2] = useState<CmpRange | null>(null);
  const [cmpMode, setCmpMode] = useState<'pick' | 'custom'>('pick');
  const compare = false;
  const selectSub = (t: 'trend' | 'day' | 'category') => setActiveSubTab(t);
  // 요약 탭 카드에서 '분석 탭의 ○○로' 이동 (하위 탭 + 기간)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ sub?: 'trend' | 'day' | 'category'; start?: string; end?: string }>).detail || {};
      if (d.sub) setActiveSubTab(d.sub);
      if (d.start && d.end) { setStartDate(d.start); setEndDate(d.end); fetchLogs?.(d.start, d.end); }
    };
    window.addEventListener('uzuhama:stats-open', on);
    return () => window.removeEventListener('uzuhama:stats-open', on);
  }, [fetchLogs]);
  const [downloadConfirm, setDownloadConfirm] = useState<'csv' | 'pdf' | null>(null);
  // 내보내기 전 확인: 다른 확인 창과 같은 '아래에서 올라오는 창'
  useEffect(() => {
    if (!downloadConfirm) return;
    const kind = downloadConfirm;
    confirmSheet({
      title: kind === 'csv' ? 'CSV 파일로 내보낼까요?' : 'PDF 리포트로 내보낼까요?',
      message: '개인적으로 보는 용도로만 쓸 수 있어요. 판매나 광고 같은 상업적인 곳에는 쓰지 말아 주세요. 퍼 갈 때는 출처(우주하마 방송 예측)를 같이 적어 주세요.',
      confirmText: '동의하고 내보내기',
      cancelText: '취소',
      danger: false,
    }).then((ok) => {
      if (ok) { if (kind === 'csv') executeDownloadCSV(); else executeDownloadPDF(); }
      setDownloadConfirm(null);
    });
  }, [downloadConfirm]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showLegacyTooltip, setShowLegacyTooltip] = useState(false);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    top: number;
    left: number;
    arrowLeft: number;
    showAbove: boolean;
  } | null>(null);

  const previousRangeBeforePresetRef = useRef<{ start: string; end: string } | null>(null);

  // 날짜 직접 고르기·조회·비교는 '직접 고르기'를 눌렀을 때만 (토스식: 처음엔 결과부터)
  const [showCustom, setShowCustom] = useState(false);
  const handleApplyPreset = (preset: 'ty' | '30d' | '1y' | '5y' | 'all') => {
    // 이미 선택된 프리셋을 한 번 더 클릭하면 프리셋 누르기 전 상태로 취소 복귀
    if (activePreset === preset) {
      if (previousRangeBeforePresetRef.current) {
        const prev = previousRangeBeforePresetRef.current;
        setStartDate(prev.start);
        setEndDate(prev.end);
        if (fetchLogs) {
          fetchLogs(prev.start, prev.end);
        }
        previousRangeBeforePresetRef.current = null;
      }
      return;
    }

    // 프리셋 적용 전의 기존 기간 저장
    if (!activePreset) {
      previousRangeBeforePresetRef.current = { start: startDate, end: endDate };
    }

    const today = new Date();
    const todayStr = format(today, 'yyyy-MM-dd');
    let newStart = '';
    let newEnd = todayStr;

    if (preset === 'ty') {
      newStart = `${today.getFullYear()}-01-01`;
    } else if (preset === '30d') {
      newStart = format(subDays(today, 30), 'yyyy-MM-dd');
    } else if (preset === '1y') {
      newStart = format(subYears(today, 1), 'yyyy-MM-dd');
    } else if (preset === '5y') {
      newStart = format(subYears(today, 5), 'yyyy-MM-dd');
    } else if (preset === 'all') {
      newStart = firstDateStr;
      newEnd = maxDateStr > todayStr ? maxDateStr : todayStr;
    }

    setStartDate(newStart);
    setEndDate(newEnd);
    if (fetchLogs) {
      fetchLogs(newStart, newEnd);
    }
  };

  const activePreset = useMemo<'ty' | '30d' | '1y' | '5y' | 'all' | null>(() => {
    const today = new Date();
    const todayStr = format(today, 'yyyy-MM-dd');
    const d30Start = format(subDays(today, 30), 'yyyy-MM-dd');
    const y1Start = format(subYears(today, 1), 'yyyy-MM-dd');
    const y5Start = format(subYears(today, 5), 'yyyy-MM-dd');
    const allEnd = maxDateStr > todayStr ? maxDateStr : todayStr;

    if (startDate === `${today.getFullYear()}-01-01` && endDate === todayStr) return 'ty';
    if (startDate === d30Start && endDate === todayStr) return '30d';
    if (startDate === y1Start && endDate === todayStr) return '1y';
    if (startDate === y5Start && endDate === todayStr) return '5y';
    if (startDate === firstDateStr && (endDate === todayStr || endDate === allEnd)) return 'all';
    return null;
  }, [startDate, endDate, firstDateStr, maxDateStr]);

  // 관리자 설정: 과거(~2025) 카테고리 분석 표시 여부
  // ~2025 과거 데이터도 카테고리 분석을 항상 제공 (예전 관리자 토글로 꺼 두었던 제한 해제)
  const showLegacyCategory = true;

  const updateTooltipPosition = () => {
    if (!helpButtonRef.current) return;
    const rect = helpButtonRef.current.getBoundingClientRect();
    const popupWidth = Math.min(320, typeof window !== 'undefined' ? window.innerWidth - 32 : 320);

    let left = rect.left + rect.width / 2 - popupWidth / 2;
    const minLeft = 16;
    const maxLeft = typeof window !== 'undefined' ? window.innerWidth - popupWidth - 16 : 16;
    left = Math.max(minLeft, Math.min(left, maxLeft));

    const buttonCenter = rect.left + rect.width / 2;
    const arrowLeft = Math.max(16, Math.min(popupWidth - 16, buttonCenter - left));

    const popupHeight = 170;
    const showAbove = typeof window !== 'undefined' && rect.bottom + popupHeight + 16 > window.innerHeight && rect.top > popupHeight + 16;
    const top = showAbove ? (rect.top - 8) : (rect.bottom + 8);

    setTooltipPos({ top, left, arrowLeft, showAbove });
  };

  const handleToggleLegacyTooltip = () => {
    if (!showLegacyTooltip) {
      updateTooltipPosition();
      setShowLegacyTooltip(true);
    } else {
      setShowLegacyTooltip(false);
    }
  };

  useEffect(() => {
    if (!showLegacyTooltip) return;

    const handleScrollOrResize = () => {
      updateTooltipPosition();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowLegacyTooltip(false);
      }
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showLegacyTooltip]);


  // Removes the auto-fetch useEffect to prevent delay when clicking the tab

  const handleFilter = () => {
    if (fetchLogs) {
      fetchLogs(startDate, endDate);
    }
  };

  const allLogsList = useMemo(() => Object.values(data.logs || {}) as BroadcastLog[], [data.logs]);
  // 제외할 기간: 그 날짜의 기록과 '그 요일이 있었던 날 수'에서 빼고 계산
  const [excludes, setExcludes] = useState<{ start: string; end: string }[]>([]);
  const inExcl = (d: string) => excludes.some((x) => d >= x.start && d <= x.end);
  const logsArray = useMemo(() => {
    return Object.values(data.logs).filter(log => log.date >= startDate && log.date <= endDate && !inExcl(log.date));
  }, [data.logs, startDate, endDate, excludes]); // eslint-disable-line react-hooks/exhaustive-deps

  // ~2025 데이터라도 방송 시작·종료 시간이 대부분 있으면(유튜브 생방송 기록으로 채움) 2026년과 같은 양식으로 분석
  // 시간 없는 기록이 많을 때만 예전 간단 양식 (주간 추이·요일 빈도)
  const isLegacyRange = useMemo(() => {
    if (startDate >= '2026-01-01') return false;
    const real = logsArray.filter((l: any) => !l.isAbsence);
    if (!real.length) return true;
    const timed = real.filter((l: any) => typeof l.time === 'string' && /^\s*\d{1,2}:\d{2}/.test(l.time)).length;
    return timed / real.length < 0.7;
  }, [startDate, logsArray]);

  const executeDownloadCSV = () => {
    const allLogs = Object.values(data.logs);
    if (!allLogs || allLogs.length === 0) return;
    
    const sortedLogs = [...allLogs].sort((a, b) => b.date.localeCompare(a.date));
    
    // Find max array lengths to determine dynamic columns
    const maxGames = Math.max(1, ...sortedLogs.map(l => Math.max(l.games?.length || 0, l.game ? 1 : 0)));
    const maxVods = Math.max(1, ...sortedLogs.map(l => (l.vods || []).length));
    const maxEdited = Math.max(1, ...sortedLogs.map(l => (l.edited || []).length));
    const maxShorts = Math.max(1, ...sortedLogs.map(l => (l.shorts || []).length));
    
    const headers = ['날짜', '시작 시간', '종료 시간', '길이(시간)'];
    
    for (let i = 0; i < maxGames; i++) headers.push(maxGames > 1 ? `진행 게임 ${i+1}` : '진행 게임');
    for (let i = 0; i < maxVods; i++) headers.push(maxVods > 1 ? `생방 다시보기 ${i+1}` : '생방 다시보기');
    for (let i = 0; i < maxEdited; i++) headers.push(maxEdited > 1 ? `편집 영상 ${i+1}` : '편집 영상');
    for (let i = 0; i < maxShorts; i++) headers.push(maxShorts > 1 ? `쇼츠 영상 ${i+1}` : '쇼츠 영상');

    const csvRows = [headers.join(',')];
    
    const formatLink = (item?: {name?: string, url?: string}) => {
      if (!item || (!item.name && !item.url)) return '""';
      const name = item.name || '제목 없음';
      if (item.url) {
        const escapedName = name.replace(/"/g, '""');
        const escapedUrl = item.url.replace(/"/g, '""');
        return `"=HYPERLINK(""${escapedUrl}"", ""${escapedName}"")"`;
      }
      return `"${name.replace(/"/g, '""')}"`;
    };

    sortedLogs.forEach(log => {
      let endTime = log.endTime || '';
      if (!endTime && log.time && log.durationHours) {
        const start = parseTimeTo24(log.time);
        const endMin = start.hour * 60 + start.minute + Math.round(log.durationHours * 60);
        const endH = Math.floor(endMin / 60) % 24;
        const endM = endMin % 60;
        endTime = `${endH.toString().padStart(2, '0')}:${endM.toString().padStart(2, '0')}`;
      }

      const gamesList = (log.games || []).length > 0 
        ? log.games.map(g => ({name: g.name, url: g.link || (g as any).url || (g as any).gameUrl || (g as any).steamUrl || (log as any)?.gameLink || ''})) 
        : (log.game ? [{name: log.game, url: (log as any)?.gameLink || ''}] : []);
      
      const vodsList = (log.vods || []).map(v => ({name: v.title, url: v.url}));
      const editedList = (log.edited || []).map(v => ({name: v.title, url: v.url}));
      const shortsList = (log.shorts || []).map(v => ({name: v.title, url: v.url}));

      const row = [
        log.date,
        log.time || '',
        endTime,
        log.durationHours || ''
      ];

      for (let i = 0; i < maxGames; i++) row.push(formatLink(gamesList[i]));
      for (let i = 0; i < maxVods; i++) row.push(formatLink(vodsList[i]));
      for (let i = 0; i < maxEdited; i++) row.push(formatLink(editedList[i]));
      for (let i = 0; i < maxShorts; i++) row.push(formatLink(shortsList[i]));

      csvRows.push(row.join(','));
    });
    
    const csvString = '\uFEFF' + csvRows.join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `uzuhama_broadcast_logs_${format(new Date(), 'yyyyMMdd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const executeDownloadPDF = async () => {
    if (!printRef.current) return;
    try {
      // 무거운 PDF·이미지 라이브러리는 내보낼 때만 불러옴 (첫 화면 로딩 가볍게)
      const [{ default: jsPDF }, htmlToImage] = await Promise.all([import('jspdf'), import('html-to-image')]);
      const dataUrl = await htmlToImage.toPng(printRef.current, {
        quality: 1.0,
        pixelRatio: 2,
        backgroundColor: '#ffffff'
      });
      
      const img = new Image();
      img.src = dataUrl;
      img.onload = () => {
        const pdfWidth = 210; // A4 width in mm
        const pdfHeight = (img.height * pdfWidth) / img.width;
        
        // Create PDF with exact dimensions to prevent clipping
        const pdf = new jsPDF('p', 'mm', [pdfWidth, pdfHeight]);
        pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`uzuhama_stats_report_${format(new Date(), 'yyyyMMdd')}.pdf`);
      };
    } catch (err) {
      console.error('Failed to generate PDF', err);
    }
  };

  const stats = useMemo(() => computeDetailedStats(logsArray, startDate, endDate, excludes), [logsArray, startDate, endDate, excludes]);
  // 비교 기간 (+ 로 더한 것): 같은 계산 → 기존 그래프·표 위에 덧씌움
  const logs2 = useMemo(() => (range2 ? allLogsList.filter((l) => l.date >= range2.start && l.date <= range2.end && !inExcl(l.date)) : []), [allLogsList, range2, excludes]);
  const stats2 = useMemo(() => (range2 ? computeDetailedStats(logs2, range2.start, range2.end, excludes) : null), [logs2, range2, excludes]);
  // 그래프용: 지금 기간 데이터에 비교 기간 값을 같은 칸(요일·시간대, 주는 같은 순번)에 붙임
  const trendData = useMemo(() => stats.trendStatsArray.map((d, i) => ({ ...d, count2: stats2 ? (stats2.trendStatsArray[i]?.count ?? null) : undefined })), [stats, stats2]);
  const dailyData = useMemo(() => stats.dailyStatsArray.map((d) => ({ ...d, probability2: stats2?.dailyStatsArray.find((x) => x.day === d.day)?.probability })), [stats, stats2]);
  const hourData = useMemo(() => stats.hourStatsArray.map((d: any) => ({ ...d, probability2: stats2 ? ((stats2.hourStatsArray as any[]).find((x) => x.label === d.label)?.probability ?? 0) : undefined })), [stats, stats2]);
  // 기존 한 줄 정리 자리에 붙는 비교 문장 (앞선 기간 → 나중 기간 순서로)
  const cmpNote = useMemo(() => {
    if (!stats2 || !range2) return null;
    const short = (a: string, b: string) => { const y = (x: string) => `'${x.slice(2, 4)}.${Number(x.slice(5, 7))}`; return a.slice(0, 7) === b.slice(0, 7) ? y(a) : `${y(a)}~${y(b)}`; };
    const cur = { s: stats, label: `지금 기간(${short(startDate, endDate)})` };
    const cmp = { s: stats2, label: `비교 기간(${short(range2.start, range2.end)})` };
    const [o, n] = startDate <= range2.start ? [cur, cmp] : [cmp, cur];
    const weekAvg = (x: typeof stats) => (x.trendStatsArray.length ? x.trendStatsArray.reduce((a, w) => a + w.count, 0) / x.trendStatsArray.length : 0);
    const topDay = (x: typeof stats) => (x.total ? [...x.dailyStatsArray].sort((a, b) => b.probability - a.probability)[0] : null);
    const topHour = (x: typeof stats) => (x.total ? [...(x.hourStatsArray as any[])].sort((a, b) => b.count - a.count)[0] : null);
    const topDur = (x: typeof stats) => (x.total ? [...x.durationStatsArray].sort((a, b) => b.count - a.count)[0] : null);
    const B = (t: React.ReactNode) => <strong className="font-bold" style={{ color: COLOR_B }}>{t}</strong>;
    const wa = weekAvg(o.s), wb = weekAvg(n.s);
    const weekly = !o.s.total || !n.s.total ? <>{(!o.s.total ? o : n).label}에는 방송 기록이 없어요.</> : Math.abs(wb - wa) < 0.2
      ? <>{o.label}와 {n.label} 모두 주 평균 {B(`${wb.toFixed(1)}회`)} 정도로 비슷해요.</>
      : <>{o.label}에는 주 평균 {B(`${wa.toFixed(1)}회`)}였는데, {n.label}로 올수록 {B(`${wb.toFixed(1)}회`)}로 {wb > wa ? '늘었어요' : '줄었어요'}.</>;
    const da = topDay(o.s), db = topDay(n.s);
    const daily = !da || !db ? null : da.day === db.day
      ? <>두 기간 모두 {B(`${db.day}요일`)}에 방송이 가장 많았어요 ({da.probability.toFixed(1)}% → {db.probability.toFixed(1)}%).</>
      : <>{o.label}에는 {B(`${da.day}요일`)}에 방송이 가장 많았는데, {n.label}로 올수록 {B(`${db.day}요일`)}에 방송이 많아졌어요.</>;
    const ha = topHour(o.s), hb = topHour(n.s);
    const hour = !ha || !hb || !ha.count || !hb.count ? null : ha.label === hb.label
      ? <>두 기간 모두 {B(ha.label)}에 가장 많이 시작했어요.</>
      : <>{o.label}에는 {B(ha.label)}에 주로 시작했는데, {n.label}로 올수록 {B(hb.label)} 시작이 많아졌어요.</>;
    const ua = topDur(o.s), ub = topDur(n.s);
    const duration = !ua || !ub || !ua.count || !ub.count ? null : ua.label === ub.label
      ? <>두 기간 모두 {B(ua.label)} 방송이 가장 많아요 ({ua.probability.toFixed(1)}% → {ub.probability.toFixed(1)}%).</>
      : <>{o.label}에는 {B(ua.label)} 방송이 가장 많았는데, {n.label}로 올수록 {B(ub.label)} 방송이 많아졌어요.</>;
    return { weekly, daily, hour, duration };
  }, [stats, stats2, range2, startDate, endDate]);

  const insights = useMemo(() => {
    // 1. 주간 방송 횟수 추이 한줄 정리
    let weeklySummary: React.ReactNode = null;
    if (stats.trendStatsArray.length > 0) {
      const totalTrendCount = stats.trendStatsArray.reduce((acc, w) => acc + w.count, 0);
      const avgWeekly = (totalTrendCount / stats.trendStatsArray.length).toFixed(1);
      const maxWeekly = Math.max(...stats.trendStatsArray.map(w => w.count));
      const minWeekly = Math.min(...stats.trendStatsArray.map(w => w.count));
      if (totalTrendCount === 0) {
        weeklySummary = '조회 기간에 진행된 방송 기록이 없어요.';
      } else if (stats.trendStatsArray.length === 1) {
        weeklySummary = (
          <span>해당 주간에는 총 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{totalTrendCount}회</strong> 방송을 진행했어요.</span>
        );
      } else {
        weeklySummary = (
          <span>조회 기간 동안 주 평균 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{avgWeekly}회</strong> 방송을 진행했으며, 한 주 최다 방송은 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{maxWeekly}회</strong>, 최소는 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{minWeekly}회</strong>예요.</span>
        );
      }
    } else {
      weeklySummary = '조회 기간에 방송 추이 데이터가 없어요.';
    }

    // 2. 요일별 방송 확률 및 빈도 한줄 정리
    let dailySummary: React.ReactNode = null;
    if (stats.dailyStatsArray.length > 0 && stats.total > 0) {
      const sortedDaily = [...stats.dailyStatsArray].sort((a, b) => b.probability !== a.probability ? b.probability - a.probability : b.count - a.count);
      const topDay = sortedDaily[0];
      const bottomDay = sortedDaily[sortedDaily.length - 1];
      dailySummary = (
        <span>방송 확률이 가장 높은 요일은 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topDay.day}요일</strong> (<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topDay.probability.toFixed(1)}%</strong>, <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topDay.count}회</strong>)이며, 가장 낮은 요일은 <strong className="text-purple-600 dark:text-purple-300 font-bold">{bottomDay.day}요일</strong> (<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{bottomDay.probability.toFixed(1)}%</strong>, <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{bottomDay.count}회</strong>)이에요.</span>
      );
    } else {
      dailySummary = '조회 기간에 요일별 방송 기록이 없어요.';
    }

    // 3. 요일별 자주 오는 시간 한줄 정리
    let dayTimesSummary: React.ReactNode = null;
    if (stats.total > 0) {
      const sortedDaily = [...stats.dailyStatsArray].sort((a, b) => b.count - a.count);
      const topDay = sortedDaily[0];
      const times = stats.dailyTimeMap[topDay.day] || {};
      const sortedTimes = Object.keys(times).sort((a, b) => times[b] - times[a]);
      const topTimeStr = sortedTimes[0];
      if (topTimeStr) {
        dayTimesSummary = (
          <span>방송이 가장 잦은 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topDay.day}요일</strong>(총 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topDay.count}회</strong>)에는 주로 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topTimeStr}</strong>에 방송을 시작했어요.</span>
        );
      } else {
        dayTimesSummary = (
          <span>방송이 가장 잦은 요일은 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topDay.day}요일</strong>(총 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topDay.count}회</strong>)이에요.</span>
        );
      }
    } else {
      dayTimesSummary = '조회 기간에 시간대별 방송 기록이 없어요.';
    }

    // 4. 시작 시간대별 분석 한줄 정리
    let hourSummary: React.ReactNode = null;
    if (stats.total > 0 && stats.hourStatsArray.length > 0) {
      const sortedHours = [...stats.hourStatsArray].sort((a, b) => b.count - a.count);
      const topHour = sortedHours[0];
      const topExact = stats.exactTimeStatsArray[0];
      if (topExact) {
        hourSummary = (
          <span>가장 선호하는 방송 시작 시간대는 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topHour.label}</strong> (<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topHour.probability.toFixed(1)}%</strong>)이며, 단일 시간대로는 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topExact.label}</strong> (<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topExact.probability.toFixed(1)}%</strong>)이 1위예요.</span>
        );
      } else {
        hourSummary = (
          <span>가장 선호하는 방송 시작 시간대는 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topHour.label}</strong> (<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topHour.probability.toFixed(1)}%</strong>)이에요.</span>
        );
      }
    } else {
      hourSummary = '조회 기간에 시작 시간대 데이터가 없어요.';
    }

    // 5. 1회당 방송 진행 시간 한줄 정리
    let durationSummary: React.ReactNode = null;
    if (stats.total > 0 && stats.durationStatsArray.length > 0) {
      const sortedDurations = [...stats.durationStatsArray].sort((a, b) => b.count - a.count);
      const topDuration = sortedDurations[0];
      durationSummary = (
        <span>1회 방송 진행 시간은 <strong className="text-purple-600 dark:text-purple-300 font-bold">{topDuration.label}</strong> 구간이 <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{topDuration.probability.toFixed(1)}% ({topDuration.count}회)</strong>로 가장 높은 비중을 차지해요.</span>
      );
    } else {
      durationSummary = '진행 시간 데이터가 없어요.';
    }

    return {
      weeklySummary,
      dailySummary,
      dayTimesSummary,
      hourSummary,
      durationSummary
    };
  }, [stats]);

  // PDF 리포트용 히트맵 데이터 계산
  const pdfHeatmap = useMemo(() => {
    let s = parseISO(startDate);
    let e = parseISO(endDate);
    const start = isNaN(s.getTime()) ? subDays(new Date(), 180) : s;
    const end = isNaN(e.getTime()) ? new Date() : e;

    const logsByDate = new Map<string, BroadcastLog>();
    logsArray.forEach(log => {
      if (log.date) logsByDate.set(log.date, log);
    });

    const gridStart = startOfWeek(start, { weekStartsOn: 0 });
    const gridEnd = endOfWeek(end, { weekStartsOn: 0 });
    const allDays = eachDayOfInterval({ start: gridStart, end: gridEnd });

    let totalAnalyzedDays = 0;
    let totalBroadcastDays = 0;
    let totalDurationHours = 0;
    let maxStreak = 0;
    let currentStreak = 0;
    let maxBreakStreak = 0;
    let currentBreakStreak = 0;

    const weeksList: { date: Date; dateStr: string; level: number; isOutside: boolean; durationHours: number }[][] = [];
    let currentWeek: { date: Date; dateStr: string; level: number; isOutside: boolean; durationHours: number }[] = [];

    allDays.forEach(d => {
      const dateStr = format(d, 'yyyy-MM-dd');
      const isWithin = d >= start && d <= end;
      const log = logsByDate.get(dateStr);
      const isAbsence = Boolean(log?.isAbsence);
      const hasBroadcast = Boolean(log && !isAbsence && (log.time || log.durationHours > 0 || log.vods?.length > 0 || log.game));
      const durationHours = log?.durationHours || 0;

      // 20분 단위 레벨 구분 (0: 휴방, 1~15: 20분 단위 구간, 16: 5시간 이상)
      const level = getBroadcastHeatmapLevel(durationHours, hasBroadcast);

      if (isWithin) {
        totalAnalyzedDays++;
        if (hasBroadcast) {
          totalBroadcastDays++;
          totalDurationHours += durationHours;
          currentStreak++;
          if (currentStreak > maxStreak) maxStreak = currentStreak;
          currentBreakStreak = 0;
        } else {
          currentBreakStreak++;
          if (currentBreakStreak > maxBreakStreak) maxBreakStreak = currentBreakStreak;
          currentStreak = 0;
        }
      }

      currentWeek.push({
        date: d,
        dateStr,
        level,
        durationHours,
        isOutside: !isWithin
      });

      if (currentWeek.length === 7) {
        weeksList.push(currentWeek);
        currentWeek = [];
      }
    });

    if (currentWeek.length > 0) weeksList.push(currentWeek);

    const monthLabels: { monthName: string; weekIndex: number }[] = [];
    let lastMonth = -1;
    weeksList.forEach((wk, wIndex) => {
      const firstValidDay = wk.find(day => !day.isOutside) || wk[0];
      const m = firstValidDay.date.getMonth();
      if (m !== lastMonth && firstValidDay.date.getDate() <= 14) {
        monthLabels.push({
          monthName: format(firstValidDay.date, 'M월'),
          weekIndex: wIndex
        });
        lastMonth = m;
      }
    });

    const broadcastRate = totalAnalyzedDays > 0 ? (totalBroadcastDays / totalAnalyzedDays) * 100 : 0;
    const avgDuration = totalBroadcastDays > 0 ? totalDurationHours / totalBroadcastDays : 0;

    return {
      weeks: weeksList,
      monthLabels,
      totalAnalyzedDays,
      totalBroadcastDays,
      broadcastRate,
      totalDurationHours,
      avgDuration,
      maxStreak,
      maxBreakStreak
    };
  }, [logsArray, startDate, endDate]);

  // PDF 리포트용 카테고리 데이터 계산
  const pdfCategoryStats = useMemo(() => {
    const catMap = new Map<string, {
      count: number;
      estimatedHours: number;
      gamesMap: Map<string, number>;
    }>();

    const allGamesMap = new Map<string, { name: string; count: number }>();
    let totalPlays = 0;

    logsArray.forEach(log => {
      if (log.isAbsence) return;

      const duration = log.durationHours || 0;
      const gameList = (log.games && log.games.length > 0)
        ? log.games
        : (log.game ? [{ name: log.game, link: '', category: log.category || '종합' }] : []);

      const durationPerGame = gameList.length > 0 ? duration / gameList.length : duration;

      gameList.forEach(g => {
        const gameName = (g.name || '').trim();
        if (!gameName) return;

        const prevGame = allGamesMap.get(gameName);
        if (prevGame) {
          prevGame.count += 1;
        } else {
          allGamesMap.set(gameName, { name: gameName, count: 1 });
        }

        const rawCategory = g.category || log.category || '기타';
        const splitted = rawCategory
          .split(/[,/]/)
          .map(c => c.trim())
          .filter(c => c.length > 0);

        const targetCategories = splitted.length > 0 ? splitted : ['기타'];

        targetCategories.forEach(catName => {
          totalPlays++;

          if (!catMap.has(catName)) {
            catMap.set(catName, {
              count: 0,
              estimatedHours: 0,
              gamesMap: new Map()
            });
          }

          const catEntry = catMap.get(catName)!;
          catEntry.count += 1;
          catEntry.estimatedHours += durationPerGame / targetCategories.length;
          catEntry.gamesMap.set(gameName, (catEntry.gamesMap.get(gameName) || 0) + 1);
        });
      });
    });

    const categories = Array.from(catMap.entries()).map(([name, val], idx) => {
      const sortedGames = Array.from(val.gamesMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([gName, count]) => ({ name: gName, count }));

      return {
        name,
        count: val.count,
        share: totalPlays > 0 ? (val.count / totalPlays) * 100 : 0,
        estimatedHours: Math.round(val.estimatedHours * 10) / 10,
        games: sortedGames,
        color: PDF_CATEGORY_PALETTE[idx % PDF_CATEGORY_PALETTE.length]
      };
    }).sort((a, b) => b.count - a.count);

    const topGamesList = Array.from(allGamesMap.values()).sort((a, b) => b.count - a.count);

    const top6 = categories.slice(0, 6);
    const others = categories.slice(6);
    const otherCount = others.reduce((acc, c) => acc + c.count, 0);

    const chartData = [
      ...top6.map(c => ({ name: c.name, value: c.count, share: c.share, color: c.color })),
      ...(otherCount > 0 ? [{
        name: '기타',
        value: otherCount,
        share: totalPlays > 0 ? (otherCount / totalPlays) * 100 : 0,
        color: '#cbd5e1'
      }] : [])
    ];

    return {
      categories,
      chartData,
      totalPlays,
      topCategory: categories[0] || null,
      totalGamesCount: allGamesMap.size,
      topIndividualGame: topGamesList[0] || null
    };
  }, [logsArray]);

  // 휴대폰: 화면을 옆으로 밀어 하위 탭 이동 (검색 탭과 같게, 차트·표·가로 스크롤 위에서는 안 함)
  const swipeRef = useRef<{ x: number; y: number; t: number; ok: boolean } | null>(null);
  const subTabs: ('trend' | 'day' | 'category')[] = isLegacyRange ? (showLegacyCategory ? ['trend', 'category'] : ['trend']) : ['trend', 'day', 'category'];
  const onSwipeStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const target = e.target as HTMLElement;
    const blocked = wideAt(640) || e.touches.length > 1 ||
      Boolean(target.closest('.overflow-x-auto, .hide-scrollbar, .no-scrollbar, input, textarea, select, iframe, .recharts-wrapper, table, [data-no-swipe], [role="dialog"]'));
    swipeRef.current = t ? { x: t.clientX, y: t.clientY, t: Date.now(), ok: !blocked } : null;
  };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const s0 = swipeRef.current;
    swipeRef.current = null;
    const t = e.changedTouches[0];
    if (!s0?.ok || !t) return;
    const dx = t.clientX - s0.x;
    const dy = t.clientY - s0.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - s0.t > 700) return;
    const cur = isLegacyRange && activeSubTab === 'day' ? 'trend' : activeSubTab;
    const next = subTabs[subTabs.indexOf(cur) + (dx < 0 ? 1 : -1)];
    if (next) setActiveSubTab(next);
  };

  return (
    <div className="space-y-3" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
      
      {/* 맨 위 카드 (토스식): 제목 + 내보내기 · 기간 칩 · 직접 고르기는 접어 둠 */}
      <div id="detailed-main-card" className="w-full max-w-full bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-5 flex flex-col gap-3.5 box-border overflow-hidden relative">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[length:calc(22px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">상세 분석</h3>
          {/* 직접 고르기: 기간 칩 줄 끝에 있으면 잘려서 제목 줄 내보내기 옆으로 */}
          <div className="flex items-center gap-1 shrink-0">
          <button type="button" aria-expanded={showCustom || !!range2} onClick={() => setShowCustom((v) => !v)}
            className={cn("press-row shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[length:calc(13px*var(--fs,1))] font-bold cursor-pointer",
              !activePreset || showCustom ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" : "text-zinc-500 dark:text-zinc-400")}>
            <CalendarRange className="w-4 h-4" />직접 고르기
          </button>
          <button type="button" data-testid="stats-export"
            onClick={async () => { const v = await chooseSheet({ title: '내보내기', options: [{ value: 'csv', label: 'CSV 파일', desc: '엑셀·구글 시트에서 열 수 있어요' }, { value: 'pdf', label: 'PDF 리포트', desc: '그래프까지 한 장으로 정리해요' }] }); if (v === 'csv' || v === 'pdf') setDownloadConfirm(v); }}
            className="press-row shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[length:calc(13px*var(--fs,1))] font-bold text-zinc-500 dark:text-zinc-400 cursor-pointer">
            <Download className="w-4 h-4" />내보내기
          </button>
          </div>
        </div>
        <div className="flex flex-col gap-3 text-sm w-full min-w-0 max-w-full box-border">
          {/* 기간 프리셋 버튼 그룹 */}
          <div data-tour="stats-presets" className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 hide-scrollbar shrink-0">
            {[
              { key: 'ty' as const, label: '올해' },
              { key: '30d' as const, label: '최근 30일' },
              { key: '1y' as const, label: '최근 1년' },
              { key: '5y' as const, label: '최근 5년' },
              { key: 'all' as const, label: '전체' },
            ].map((p) => {
              const isSelected = activePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleApplyPreset(p.key)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer",
                    isSelected
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs"
                      : "bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {(showCustom || !!range2) && (<>
          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            {range2 && <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ background: COLOR_A }} title="기간 1" aria-label="기간 1" />}
            <input 
              type="date" 
              value={startDate} 
              onChange={(e) => setStartDate(e.target.value)}
              className="flex-1 w-full min-w-0 max-w-full box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 sm:px-3.5 py-2 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-zinc-400 text-sm"
            />
            <span className="text-zinc-400 shrink-0">~</span>
            <input 
              type="date" 
              value={endDate} 
              onChange={(e) => setEndDate(e.target.value)}
              className="flex-1 w-full min-w-0 max-w-full box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 sm:px-3.5 py-2 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-zinc-400 text-sm"
            />
          </div>
          <button onClick={handleFilter} className="w-full sm:w-auto px-5 py-2 bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white rounded-xl text-sm font-semibold transition-colors shrink-0 cursor-pointer shadow-xs hover:shadow active:scale-[0.98]">
            조회
          </button>
          </>)}
        </div>

        {/* 제외할 기간: 비교보다 먼저. 고른 기간의 방송은 빼고 나머지로만 계산 */}
        {showCustom && <div className="w-full min-w-0 space-y-2" data-testid="stats-exclude">
          {excludes.map((x, i) => (
            <div key={i} className="flex items-center gap-2 min-w-0">
              <span className="shrink-0 text-xs font-bold text-rose-500">제외</span>
              <input type="date" value={x.start} min={firstDateStr} max={x.end} onChange={(e) => e.target.value && setExcludes(excludes.map((y, j) => j === i ? { ...y, start: e.target.value } : y))}
                className="flex-1 w-full min-w-0 box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-zinc-900 dark:text-white text-sm" />
              <span className="text-zinc-400 shrink-0">~</span>
              <input type="date" value={x.end} min={x.start} onChange={(e) => e.target.value && setExcludes(excludes.map((y, j) => j === i ? { ...y, end: e.target.value } : y))}
                className="flex-1 w-full min-w-0 box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-zinc-900 dark:text-white text-sm" />
              <button type="button" aria-label="제외 기간 지우기" onClick={() => setExcludes(excludes.filter((_, j) => j !== i))} className="shrink-0 p-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-500 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" data-testid="stats-exclude-add" onClick={() => setExcludes([...excludes, { start: startDate, end: startDate }])}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 cursor-pointer">
            <span className="leading-none">+</span> 제외할 기간
          </button>
        </div>}

        {/* 비교: + 로 기간 하나 더 → 아래 분석 위에 색을 달리해 겹쳐 보여 줌 */}
        {(showCustom || !!range2) && <div className="w-full min-w-0">
          {!range2 ? (
            <button type="button" data-testid="stats-compare-add"
              onClick={() => {
                // 처음엔 바로 앞 같은 길이 기간으로
                const len = Math.max(1, Math.round((parseISO(endDate).getTime() - parseISO(startDate).getTime()) / 86400000));
                const e2 = format(subDays(parseISO(startDate), 1), 'yyyy-MM-dd');
                setRange2({ start: format(subDays(parseISO(e2), len), 'yyyy-MM-dd'), end: e2 });
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 cursor-pointer transition-all">
              <span className="leading-none">+</span> 다른 기간과 비교
            </button>
          ) : (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 text-sm min-w-0" data-testid="stats-compare-range">
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 hide-scrollbar min-w-0 flex-1" data-no-swipe>
                {(['pick', 'custom'] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={cmpMode === m} onClick={() => setCmpMode(m)}
                    className={cn('px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer', cmpMode === m ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300')}>
                    {m === 'pick' ? '선택' : '직접 날짜'}
                  </button>
                ))}
                {cmpMode === 'pick' && simplePresets(firstDateStr).map((p) => {
                  const on = p.r.start === range2.start && p.r.end === range2.end;
                  return (
                    <button key={p.key} type="button" aria-pressed={on} onClick={() => setRange2(p.r)}
                      className={cn('px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer', on ? 'text-white shadow-xs' : 'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300')}
                      style={on ? { background: COLOR_B } : undefined}>
                      {p.label}
                    </button>
                  );
                })}
                {cmpMode === 'pick' && (
                  <select aria-label="연도로 고르기" value={yearRanges(firstDateStr).find((y) => y.r.start === range2.start && y.r.end === range2.end)?.year ?? ''}
                    onChange={(e) => { const y = yearRanges(firstDateStr).find((x) => String(x.year) === e.target.value); if (y) setRange2(y.r); }}
                    className="shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-0 cursor-pointer">
                    <option value="" className="text-zinc-900 bg-white dark:text-zinc-100 dark:bg-zinc-900">연도</option>
                    {yearRanges(firstDateStr).map((y) => <option key={y.year} value={y.year} className="text-zinc-900 bg-white dark:text-zinc-100 dark:bg-zinc-900">{y.year}년</option>)}
                  </select>
                )}
              </div>
                <button type="button" onClick={() => setRange2(null)} className="shrink-0 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-500 inline-flex items-center gap-1 cursor-pointer" aria-label="비교 끄기"><X className="w-3.5 h-3.5" />비교 끄기</button>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                <span className="shrink-0 w-2.5 h-2.5 rounded-full" style={{ background: COLOR_B }} title="비교 기간" aria-label="비교 기간" />
                {cmpMode === 'pick' && <span className="text-xs text-zinc-500 tabular-nums">{range2.start} ~ {range2.end}</span>}
                {cmpMode === 'custom' && <>
                <input type="date" value={range2.start} min={firstDateStr} onChange={(e) => e.target.value && setRange2({ ...range2, start: e.target.value })}
                  className="flex-1 w-full min-w-0 max-w-full box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 sm:px-3.5 py-2 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-zinc-400 text-sm" aria-label="비교 기간 시작일" />
                <span className="text-zinc-400 shrink-0">~</span>
                <input type="date" value={range2.end} min={range2.start} onChange={(e) => e.target.value && setRange2({ ...range2, end: e.target.value })}
                  className="flex-1 w-full min-w-0 max-w-full box-border bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 sm:px-3.5 py-2 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-zinc-400 text-sm" aria-label="비교 기간 종료일" />
                </>}
              </div>
            </div>
          )}
        </div>}
      </div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div data-tour="stats-subtabs" className="flex items-center gap-1 p-1 rounded-2xl bg-zinc-200/60 dark:bg-zinc-800/80 overflow-x-auto hide-scrollbar w-full sm:w-auto">
          {isLegacyRange ? (
            <>
              <button
                onClick={() => selectSub('trend')} data-testid="stats-tab-trend"
                className={cn(
                  "flex-1 px-3 py-2 rounded-xl text-[length:calc(14px*var(--fs,1))] font-bold font-hanna font-pro transition-colors whitespace-nowrap cursor-pointer",
                  !compare && activeSubTab !== 'category' ? "bg-white text-zinc-900 dark:bg-zinc-600 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                )}
              >
                방송 추이 및 요일별 분석
              </button>
              {showLegacyCategory && (
                <button
                  onClick={() => selectSub('category')} data-testid="stats-tab-category"
                  className={cn(
                    "flex-1 px-3 py-2 rounded-xl text-[length:calc(14px*var(--fs,1))] font-bold font-hanna font-pro transition-colors whitespace-nowrap cursor-pointer",
                    !compare && activeSubTab === 'category' ? "bg-white text-zinc-900 dark:bg-zinc-600 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  )}
                >
                  카테고리 분석
                </button>
              )}
            </>
          ) : (
            <>
              <button
                onClick={() => selectSub('trend')} data-testid="stats-tab-trend"
                className={cn(
                  "flex-1 px-3 py-2 rounded-xl text-[length:calc(14px*var(--fs,1))] font-bold font-hanna font-pro transition-colors whitespace-nowrap cursor-pointer",
                  !compare && activeSubTab === 'trend' ? "bg-white text-zinc-900 dark:bg-zinc-600 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                )}
              >
                방송 추이
              </button>
              <button
                onClick={() => selectSub('day')} data-testid="stats-tab-day"
                className={cn(
                  "flex-1 px-3 py-2 rounded-xl text-[length:calc(14px*var(--fs,1))] font-bold font-hanna font-pro transition-colors whitespace-nowrap cursor-pointer",
                  !compare && activeSubTab === 'day' ? "bg-white text-zinc-900 dark:bg-zinc-600 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                )}
              >
                요일별 분석
              </button>
              <button
                onClick={() => selectSub('category')} data-testid="stats-tab-category"
                className={cn(
                  "flex-1 px-3 py-2 rounded-xl text-[length:calc(14px*var(--fs,1))] font-bold font-hanna font-pro transition-colors whitespace-nowrap cursor-pointer",
                  !compare && activeSubTab === 'category' ? "bg-white text-zinc-900 dark:bg-zinc-600 dark:text-white shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                )}
              >
                카테고리 분석
              </button>
            </>
          )}

        </div>
          {isLegacyRange && (
            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
              <span className="text-[length:calc(11px*var(--fs,1))] font-bold px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                ~2025 포함 데이터
              </span>
              <button
                ref={helpButtonRef}
                type="button"
                onClick={handleToggleLegacyTooltip}
                className={cn(
                  "p-1 rounded-full transition-colors",
                  showLegacyTooltip 
                    ? "text-zinc-900 dark:text-white bg-zinc-200 dark:bg-zinc-700" 
                    : "text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                )}
                title="과거 데이터 안내 보기"
                aria-label="과거 데이터 안내 보기"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            </div>
          )}
        
      </div>

      <div className="space-y-3 bg-transparent">
        {/* 각 하위 탭 맨 위: 그 탭 요약 (예전 기록은 추이 탭이 요일까지 합쳐 보여 줌) */}
        {!compare && <StatsSummary logs={logsArray} start={startDate} end={endDate} part={activeSubTab} withDay={isLegacyRange} onSearch={onNavigateToRecommend ? (q) => onNavigateToRecommend(undefined, q) : undefined} onCategory={onNavigateToRecommend ? (c) => onNavigateToRecommend(c) : undefined} />}
        {/* ~2025 데이터일 때: 방송 추이와 요일별 분석을 합치고 히트맵은 숨김 */}
        {isLegacyRange ? (
          <>
            {activeSubTab !== 'category' && (
              <div className="space-y-3">
                {/* 1. 주간 방송 횟수 추이 */}
                <div id="detailed-legacy-trend-card" className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 relative space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">주간 방송 횟수 추이</h4>
                    <WidgetShareButton targetId="detailed-legacy-trend-card" title="주간 방송 횟수 추이" />
                  </div>
                  <StatInsightSummary>
                    {insights.weeklySummary}
                    {cmpNote?.weekly && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.weekly}</span>}
                  </StatInsightSummary>
                  <div className="h-[300px] w-full">
                    {isActive && (
                      <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                        <LineChart data={trendData} margin={{ top: 25, right: 10, left: -20, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" strokeOpacity={0.2} vertical={false} />
                          <XAxis dataKey="weekKey" tickFormatter={(k: string) => formatWeekTick(k, stats.trendStatsArray.length)} minTickGap={12} stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} />
                          <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                          <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#a1a1aa', strokeWidth: 1, strokeDasharray: '3 3' }} />
                          <Line type="monotone" dataKey="count" stroke="#7791c1" strokeWidth={stats.trendStatsArray.length > 26 ? 2.75 : 3.5} dot={stats.trendStatsArray.length > 26 ? false : { r: 4, fill: '#7791c1' }} activeDot={{ r: 6 }} animationDuration={300} animationEasing="ease-out">
                            <LabelList 
                              dataKey="count" 
                              content={(props: any) => (
                                <SmartTrendLabel 
                                  {...props} 
                                  totalPoints={stats.trendStatsArray.length} values={stats.trendStatsArray.map((d: any) => d.count)} 
                                  strokeColor="#7791c1" 
                                  textColor="#5d76a6"
                                  className="chart-capture-only-label"
                                />
                              )} 
                            />
                          </Line>
                          {stats2 && <Line type="monotone" dataKey="count2" name="비교 기간" stroke={COLOR_B} strokeWidth={2.5} strokeDasharray="6 4" dot={false} connectNulls animationDuration={300} />}
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                {/* 2. 요일별 방송 빈도 그래프 & 요일별 방송 확률 표 (그래프와 표 함께 캡처) */}
                <div id="detailed-legacy-weekday-combo" className="relative space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">요일별 방송</h4>
                    <WidgetShareButton targetId="detailed-legacy-weekday-combo" title="요일별 방송 분석" />
                  </div>
                  <StatInsightSummary>
                    {insights.dailySummary}
                    {cmpNote?.daily && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.daily}</span>}
                  </StatInsightSummary>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em] mb-3">요일별 방송 빈도 그래프</h4>
                      <div className="h-[300px] w-full">
                        {isActive && (
                          <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                            <BarChart data={dailyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" strokeOpacity={0.2} vertical={false} />
                              <XAxis dataKey="day" stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} />
                              <YAxis stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                              <Tooltip 
                                cursor={<DottedBarCursor />} 
                                position={{ y: 0 }}
                                wrapperStyle={{ zIndex: 1000, pointerEvents: 'none' }}
                                allowEscapeViewBox={{ x: false, y: true }}
                                content={<CustomTooltip formatter={(value: number, name: string) => [`${Number(value || 0).toFixed(1)}%`, name === 'probability2' ? '비교 기간' : '방송 확률']} />} 
                              />
                              <ReferenceLine y={stats.avgDaily} stroke="#f43f5e" strokeDasharray="3 3" label={{ position: 'top', value: `평균(${stats.avgDaily.toFixed(1)}%)`, fill: '#f43f5e', fontSize: 10 }} />
                              <Bar dataKey="probability" radius={[4, 4, 0, 0]} animationDuration={300} animationEasing="ease-out">
                                {stats.dailyStatsArray.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.probability > stats.avgDaily * 1.2 ? '#7791c1' : entry.probability < stats.avgDaily * 0.8 ? '#ef4444' : '#a3b4d6'} />
                                ))}
                              </Bar>
                              {stats2 && <Bar dataKey="probability2" fill={COLOR_B} radius={[4, 4, 0, 0]} animationDuration={300} />}
                            </BarChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em] mb-3">요일별 방송 확률 표</h4>
                      <div className="overflow-x-auto custom-scrollbar flex-1 w-full">
                        <table className="w-full min-w-[280px] text-left text-xs sm:text-sm whitespace-nowrap table-auto lg:table-fixed">
                          <thead className="bg-zinc-50 dark:bg-zinc-950/50 text-zinc-500 dark:text-zinc-400 font-semibold border-y border-zinc-200 dark:border-zinc-800">
                            <tr>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 w-1/3">요일</th>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-1/3">방송 횟수</th>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-1/3">확률</th>
                              {stats2 && <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right" style={{ color: COLOR_B }}>비교</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                            {stats.dailyStatsArray.map((stat) => (
                              <tr key={stat.day} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 font-bold text-purple-600 dark:text-purple-300">{stat.day}요일</td>
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-semibold text-emerald-600 dark:text-emerald-400">{stat.count}회</td>
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                  {stat.probability.toFixed(1)}%
                                </td>
                                {stats2 && (() => { const x = stats2.dailyStatsArray.find((d) => d.day === stat.day); return <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold" style={{ color: COLOR_B }}>{x ? `${x.probability.toFixed(1)}%` : '-'}</td>; })()}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSubTab === 'category' && showLegacyCategory && (
<div className="space-y-3">
              <CategoryStatsTab 
                logs={logsArray} 
                compareLogs={range2 ? logs2 : null}
                isActive={isActive} 
                onNavigateToCalendar={onNavigateToCalendar}
                onNavigateToRecommend={onNavigateToRecommend}
                kpis={!!range2}
              />
              </div>
            )}
          </>
        ) : (
          /* 기존 2026년 이후 데이터: 방송 추이 / 요일별 분석 / 카테고리 분석 개별 탭 */
          <>
            {activeSubTab === 'trend' && (
              <div className="space-y-3">
                <div id="detailed-trend-weekly-card" className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 relative space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">주간 방송 횟수 추이</h4>
                    <WidgetShareButton targetId="detailed-trend-weekly-card" title="주간 방송 횟수 추이" />
                  </div>
                  <StatInsightSummary>
                    {insights.weeklySummary}
                    {cmpNote?.weekly && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.weekly}</span>}
                  </StatInsightSummary>
                  <div className="h-[300px] w-full">
                    {isActive && (<ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                      <LineChart data={trendData} margin={{ top: 25, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" strokeOpacity={0.2} vertical={false} />
                        <XAxis dataKey="weekKey" tickFormatter={(k: string) => formatWeekTick(k, stats.trendStatsArray.length)} minTickGap={12} stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} />
                        <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#a1a1aa', strokeWidth: 1, strokeDasharray: '3 3' }} />
                        <Line type="monotone" dataKey="count" stroke="#7791c1" strokeWidth={stats.trendStatsArray.length > 26 ? 2.75 : 3.5} dot={stats.trendStatsArray.length > 26 ? false : { r: 4, fill: '#7791c1' }} activeDot={{ r: 6 }} animationDuration={300} animationEasing="ease-out">
                          <LabelList 
                            dataKey="count" 
                            content={(props: any) => (
                              <SmartTrendLabel 
                                {...props} 
                                totalPoints={stats.trendStatsArray.length} values={stats.trendStatsArray.map((d: any) => d.count)} 
                                strokeColor="#7791c1" 
                                textColor="#5d76a6"
                                className="chart-capture-only-label"
                              />
                            )} 
                          />
                        </Line>
                        {stats2 && <Line type="monotone" dataKey="count2" name="비교 기간" stroke={COLOR_B} strokeWidth={2.5} strokeDasharray="6 4" dot={false} connectNulls animationDuration={300} />}
                      </LineChart>
                    </ResponsiveContainer>)}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div id="detailed-day-times-card" className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 col-span-1 lg:col-span-2 relative space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">요일별 자주 오는 시간</h4>
                      <WidgetShareButton targetId="detailed-day-times-card" title="요일별 자주 오는 시간" />
                    </div>
                    <StatInsightSummary>
                      {insights.dayTimesSummary}
                    </StatInsightSummary>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
                      {['월', '화', '수', '목', '금', '토', '일'].map(day => {
                        const times = stats.dailyTimeMap[day];
                        const sortedTimes = Object.keys(times).sort((a, b) => times[b] - times[a]);
                        const top1 = sortedTimes[0];
                        return (
                          <div key={day} className="bg-zinc-50 dark:bg-zinc-950 border border-zinc-100 dark:border-zinc-800 rounded-xl p-3 flex flex-col items-center">
                            <div className="text-zinc-500 dark:text-zinc-400 font-semibold mb-2">{day}요일</div>
                            <div className="text-sm font-bold text-purple-600 dark:text-purple-400 text-center mb-1">{top1 ? top1 : '기록 없음'}</div>
                            {stats2 && (() => { const t2 = stats2.dailyTimeMap[day] || {}; const k = Object.keys(t2).sort((a, b) => t2[b] - t2[a])[0]; return <div className="text-xs font-bold text-center" style={{ color: COLOR_B }}>{k || '기록 없음'}</div>; })()}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  
                  <div id="detailed-start-hour-card" className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col relative space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">시작 시간대별 그래프 & 순위</h4>
                      <WidgetShareButton targetId="detailed-start-hour-card" title="시작 시간대별 분석" />
                    </div>
                    <StatInsightSummary>
                      {insights.hourSummary}
                      {cmpNote?.hour && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.hour}</span>}
                    </StatInsightSummary>
                    <div className="h-[250px] w-full mb-4">
                      {isActive && (<ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                        <BarChart data={hourData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" strokeOpacity={0.2} vertical={false} />
                          <XAxis dataKey="label" stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} />
                          <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                          <Tooltip 
                            cursor={<DottedBarCursor />} 
                            position={{ y: 0 }}
                            wrapperStyle={{ zIndex: 1000, pointerEvents: 'none' }}
                            allowEscapeViewBox={{ x: false, y: true }}
                            content={<CustomTooltip formatter={(value: number, name: string) => [`${Number(value || 0).toFixed(1)}%`, name === 'probability2' ? '비교 기간' : '비율']} />} 
                          />
                          <Bar dataKey="probability" radius={[4, 4, 0, 0]} fill="#7791c1" animationDuration={300} animationEasing="ease-out">
                            <LabelList dataKey="probability" position="top" fill="#5d76a6" fontSize={10} offset={4} fontWeight="bold" className="chart-capture-only-label" formatter={(val: number) => val > 0 ? `${val.toFixed(1)}%` : ''} />
                          </Bar>
                          {stats2 && <Bar dataKey="probability2" fill={COLOR_B} radius={[4, 4, 0, 0]} animationDuration={300} />}
                        </BarChart>
                      </ResponsiveContainer>)}
                    </div>
                    <div className="overflow-x-auto custom-scrollbar w-full">
                      <table className="w-full min-w-[280px] text-left text-xs sm:text-sm whitespace-nowrap table-auto lg:table-fixed">
                        <thead className="bg-zinc-50 dark:bg-zinc-950/50 text-zinc-500 dark:text-zinc-400 font-semibold border-y border-zinc-200 dark:border-zinc-800">
                          <tr>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4 w-16 sm:w-20">순위</th>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4">시간대</th>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-24 sm:w-28">확률</th>
                            {stats2 && <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-24 sm:w-28" style={{ color: COLOR_B }}>비교</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {stats.exactTimeStatsArray.slice(0, 5).map((stat, i) => (
                            <tr key={stat.label} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-zinc-400 font-medium">{i + 1}</td>
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 font-bold text-purple-600 dark:text-purple-300">{stat.label}</td>
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                {stat.probability.toFixed(1)}%
                              </td>
                              {stats2 && (() => { const x = (stats2.exactTimeStatsArray as any[]).find((d) => d.label === stat.label); return <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold" style={{ color: COLOR_B }}>{x ? `${x.probability.toFixed(1)}%` : '0%'}</td>; })()}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div id="detailed-duration-card" className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col relative space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">1회당 방송 진행 시간(길이) 비율</h4>
                      <WidgetShareButton targetId="detailed-duration-card" title="방송 진행 시간 분석" />
                    </div>
                    <StatInsightSummary>
                      {insights.durationSummary}
                      {cmpNote?.duration && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.duration}</span>}
                    </StatInsightSummary>
                    <div className="overflow-x-auto custom-scrollbar flex-1 w-full">
                      <table className="w-full min-w-[300px] text-left text-xs sm:text-sm whitespace-nowrap table-auto lg:table-fixed">
                        <thead className="bg-zinc-50 dark:bg-black/40 text-zinc-500 dark:text-zinc-400 font-semibold border-y border-zinc-200 dark:border-zinc-800">
                          <tr>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4">방송 진행 시간</th>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-24 sm:w-28">횟수</th>
                            <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-24 sm:w-28">비율</th>
                            {stats2 && <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-24 sm:w-28" style={{ color: COLOR_B }}>비교</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {stats.durationStatsArray.map((stat) => (
                            <tr key={stat.label} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 font-bold text-purple-600 dark:text-purple-300">{stat.label}</td>
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-semibold text-emerald-600 dark:text-emerald-400">{stat.count}회</td>
                              <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold text-emerald-600 dark:text-emerald-400">{stat.probability.toFixed(1)}%</td>
                              {stats2 && (() => { const x = stats2.durationStatsArray.find((d) => d.label === stat.label); return <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold" style={{ color: COLOR_B }}>{x ? `${x.probability.toFixed(1)}%` : '-'}</td>; })()}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSubTab === 'day' && (
              <div className="space-y-3">
                {/* 방송 히트맵 (잔디) */}
                <BroadcastHeatmap 
                  logs={logsArray} 
                  startDate={startDate} 
                  endDate={endDate} 
                  onSelectDate={onNavigateToCalendar}
                  kpis={!!range2}
                />
                {range2 && (
                  <div className="space-y-2">
                    <CompareBadge range={range2} />
                    <BroadcastHeatmap logs={logs2} startDate={range2.start} endDate={range2.end} onSelectDate={onNavigateToCalendar} kpis />
                  </div>
                )}

                {/* 요일별 방송 빈도 그래프 & 요일별 방송 확률 표 (그래프와 표 함께 캡처) */}
                <div id="detailed-weekday-combo" className="relative space-y-3">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {/* 제목·한 줄 요약·그래프를 한 카드에 (다른 카드와 같은 모양) */}
                    <div className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em]">요일별 방송</h4>
                        <WidgetShareButton targetId="detailed-weekday-combo" title="요일별 방송 분석" />
                      </div>
                      <StatInsightSummary>
                        {insights.dailySummary}
                        {cmpNote?.daily && <span className="block mt-1.5 pl-3 border-l-2" style={{ borderColor: COLOR_B }}>{cmpNote.daily}</span>}
                      </StatInsightSummary>
                      <div className="h-[300px] w-full mt-3">
                        {isActive && (<ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                          <BarChart data={dailyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" strokeOpacity={0.2} vertical={false} />
                            <XAxis dataKey="day" stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} />
                            <YAxis stroke="#a1a1aa" fontSize={14} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                            <Tooltip 
                              cursor={<DottedBarCursor />} 
                              position={{ y: 0 }}
                              wrapperStyle={{ zIndex: 1000, pointerEvents: 'none' }}
                              allowEscapeViewBox={{ x: false, y: true }}
                              content={<CustomTooltip formatter={(value: number, name: string) => [`${Number(value || 0).toFixed(1)}%`, name === 'probability2' ? '비교 기간' : '방송 확률']} />} 
                            />
                            <ReferenceLine y={stats.avgDaily} stroke="#f43f5e" strokeDasharray="3 3" label={{ position: 'top', value: `평균(${stats.avgDaily.toFixed(1)}%)`, fill: '#f43f5e', fontSize: 10 }} />
                            <Bar dataKey="probability" radius={[4, 4, 0, 0]} animationDuration={300} animationEasing="ease-out">
                              <LabelList dataKey="probability" position="top" fill="#4b5563" fontSize={11} offset={4} fontWeight="bold" className="chart-capture-only-label" formatter={(val: number) => `${val.toFixed(1)}%`} />
                              {stats.dailyStatsArray.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={entry.probability > stats.avgDaily * 1.2 ? '#7791c1' : entry.probability < stats.avgDaily * 0.8 ? '#ef4444' : '#a3b4d6'} />
                              ))}
                            </Bar>
                            {stats2 && <Bar dataKey="probability2" fill={COLOR_B} radius={[4, 4, 0, 0]} animationDuration={300} />}
                          </BarChart>
                        </ResponsiveContainer>)}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-zinc-900 rounded-[26px] px-5 sm:px-6 pt-5 pb-6 flex flex-col">
                      <h4 className="text-[length:calc(20px*var(--fs,1))] font-bold font-hanna font-pro text-zinc-900 dark:text-white tracking-[-0.01em] mb-3">요일별 방송 확률 표</h4>
                      <div className="overflow-x-auto custom-scrollbar flex-1 w-full">
                        <table className="w-full min-w-[280px] text-left text-xs sm:text-sm whitespace-nowrap table-auto lg:table-fixed">
                          <thead className="bg-zinc-50 dark:bg-zinc-950/50 text-zinc-500 dark:text-zinc-400 font-semibold border-y border-zinc-200 dark:border-zinc-800">
                            <tr>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 w-1/3">요일</th>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-1/3">방송 횟수</th>
                              <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right w-1/3">확률</th>
                              {stats2 && <th className="px-4 sm:px-7 py-3.5 sm:py-4 text-right" style={{ color: COLOR_B }}>비교</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                            {stats.dailyStatsArray.map((stat) => (
                              <tr key={stat.day} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30 transition-colors">
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 font-bold text-purple-600 dark:text-purple-300">{stat.day}요일</td>
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-semibold text-emerald-600 dark:text-emerald-400">{stat.count}회</td>
                                <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                  {stat.probability.toFixed(1)}%
                                </td>
                                {stats2 && (() => { const x = stats2.dailyStatsArray.find((d) => d.day === stat.day); return <td className="px-4 sm:px-7 py-3.5 sm:py-4 text-right font-bold" style={{ color: COLOR_B }}>{x ? `${x.probability.toFixed(1)}%` : '-'}</td>; })()}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeSubTab === 'category' && (
<div className="space-y-3">
              <CategoryStatsTab 
                logs={logsArray} 
                compareLogs={range2 ? logs2 : null}
                isActive={isActive} 
                onNavigateToCalendar={onNavigateToCalendar}
                onNavigateToRecommend={onNavigateToRecommend}
                kpis={!!range2}
              />
              </div>
            )}
          </>
        )}
      </div>

      <p className="mt-8 text-center text-[length:calc(11px*var(--fs,1))] text-zinc-400 dark:text-zinc-500 break-keep">데이터·외부 링크 안내는 <a href="app://설정/일러두기" className="underline underline-offset-2">설정 › 일러두기</a>에 있어요</p>
      
      {/* Hidden container for PDF export (Forced Light Mode & Fixed Layout) */}
      <div className="absolute left-[-9999px] top-0 opacity-0 pointer-events-none">
        <div ref={printRef} className="w-[1000px] p-10 bg-white text-zinc-900 space-y-10" style={{ backgroundColor: '#ffffff', color: '#18181b' }}>
          
          <div className="text-center pb-6 border-b border-zinc-200">
            <h2 className="text-3xl font-black text-zinc-900 mb-2">우주하마 방송 통계 리포트</h2>
            <p className="text-zinc-500 text-sm">분석 기간: {startDate} ~ {endDate}</p>
          </div>

          {/* ~2025 조회 시 (isLegacyRange): 히트맵 및 카테고리 미표시, 방송 추이와 요일별 분석을 합쳐 주간 추이, 요일별 빈도, 요일별 확률 표만 출력 */}
          {isLegacyRange ? (
            <div className="space-y-8">
              {/* 주간 방송 횟수 추이 */}
              <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                <h4 className="font-bold mb-4 text-zinc-900">주간 방송 횟수 추이</h4>
                <div className="w-full flex justify-center">
                  {isActive && (
                    <LineChart width={880} height={250} data={stats.trendStatsArray} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                      <XAxis dataKey="weekKey" tickFormatter={(k: string) => formatWeekTick(k, stats.trendStatsArray.length)} minTickGap={12} stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                      <Line type="monotone" dataKey="count" stroke="#7791c1" strokeWidth={stats.trendStatsArray.length > 26 ? 2.75 : 3.5} dot={stats.trendStatsArray.length > 26 ? false : { r: 4, fill: '#7791c1' }} isAnimationActive={false}>
                        <LabelList dataKey="count" position="top" fill="#7791c1" fontSize={12} offset={10} formatter={(val: number) => `${val}회`} />
                      </Line>
                    </LineChart>
                  )}
                </div>
              </div>

              {/* 요일별 방송 빈도 그래프 & 요일별 방송 확률 표 */}
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                  <h4 className="font-bold mb-4 text-zinc-900">요일별 방송 빈도 그래프</h4>
                  <div className="w-full flex justify-center">
                    {isActive && (
                      <BarChart width={400} height={220} data={stats.dailyStatsArray} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                        <XAxis dataKey="day" stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                        <ReferenceLine y={stats.avgDaily} stroke="#f43f5e" strokeDasharray="3 3" label={{ position: 'top', value: `평균(${stats.avgDaily.toFixed(1)}%)`, fill: '#f43f5e', fontSize: 10 }} />
                        <Bar dataKey="probability" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                          <LabelList dataKey="probability" position="top" fill="#6b7280" fontSize={11} formatter={(val: number) => `${val.toFixed(1)}%`} />
                          {stats.dailyStatsArray.map((entry, index) => (
                            <Cell key={`legacy-pdf-cell-${index}`} fill={entry.probability > stats.avgDaily * 1.2 ? '#7791c1' : entry.probability < stats.avgDaily * 0.8 ? '#ef4444' : '#a3b4d6'} />
                          ))}
                        </Bar>
                      </BarChart>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                  <h4 className="font-bold mb-4 text-zinc-900">요일별 방송 확률 표</h4>
                  <table className="w-full text-left text-sm">
                    <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200">
                      <tr>
                        <th className="px-4 py-2">요일</th>
                        <th className="px-4 py-2 text-right">방송 횟수</th>
                        <th className="px-4 py-2 text-right">확률</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {stats.dailyStatsArray.map((stat) => (
                        <tr key={stat.day}>
                          <td className="px-4 py-2 font-semibold text-zinc-900">{stat.day}요일</td>
                          <td className="px-4 py-2 text-right text-zinc-600">{stat.count}회</td>
                          <td className="px-4 py-2 text-right font-bold text-purple-600">{stat.probability.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 카테고리 분석 섹션 (과거 데이터에도 카테고리가 100% 존재하므로 포함) */}
              {showLegacyCategory && (
                <div className="space-y-6 pt-2">
                  <h3 className="text-2xl font-bold text-zinc-900 border-l-4 border-indigo-500 pl-3">카테고리 분석</h3>

                {/* 카테고리 요약 지표 */}
                <div className="grid grid-cols-4 gap-4">
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                    <div className="text-xs font-medium text-zinc-500 mb-1">1위 최다 플레이 카테고리</div>
                    <div className="text-xl font-bold text-zinc-900 truncate">
                      {pdfCategoryStats.topCategory ? pdfCategoryStats.topCategory.name : '없음'}
                    </div>
                    <div className="text-xs font-bold text-purple-600 mt-1">
                      {pdfCategoryStats.topCategory ? `${pdfCategoryStats.topCategory.count}회 (${pdfCategoryStats.topCategory.share.toFixed(1)}%)` : '-'}
                    </div>
                  </div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                    <div className="text-xs font-medium text-zinc-500 mb-1">분류된 게임 카테고리 수</div>
                    <div className="text-xl font-bold text-zinc-900">{pdfCategoryStats.categories.length}개</div>
                    <div className="text-xs text-zinc-400 mt-1">다양한 게임 장르 진행</div>
                  </div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                    <div className="text-xs font-medium text-zinc-500 mb-1">플레이한 고유 게임 수</div>
                    <div className="text-xl font-bold text-zinc-900">{pdfCategoryStats.totalGamesCount}개</div>
                    <div className="text-xs text-zinc-400 mt-1">중복 없는 고유 타이틀</div>
                  </div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                    <div className="text-xs font-medium text-zinc-500 mb-1">가장 자주 등장한 게임</div>
                    <div className="text-xl font-bold text-zinc-900 truncate">
                      {pdfCategoryStats.topIndividualGame?.name || '없음'}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">
                      {pdfCategoryStats.topIndividualGame ? `${pdfCategoryStats.topIndividualGame.count}회 방송 진행` : '-'}
                    </div>
                  </div>
                </div>

                {/* 원그래프 & 주요 비중 리스트 */}
                <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                  <h4 className="font-bold mb-4 text-zinc-900">카테고리별 비중 원그래프</h4>
                  <div className="grid grid-cols-12 gap-6 items-center">
                    <div className="col-span-6 flex justify-center">
                      {isActive && (
                        <PieChart width={380} height={230}>
                          <Pie
                            data={pdfCategoryStats.chartData}
                            cx="50%"
                            cy="50%"
                            innerRadius={60}
                            outerRadius={95}
                            paddingAngle={2}
                            dataKey="value"
                            isAnimationActive={false}
                            stroke="none"
                          >
                            {pdfCategoryStats.chartData.map((entry, index) => (
                              <Cell key={`legacy-pdf-pie-cell-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                        </PieChart>
                      )}
                    </div>

                    <div className="col-span-6 grid grid-cols-2 gap-2">
                      {pdfCategoryStats.chartData.map((item) => (
                        <div key={item.name} className="flex items-center justify-between p-2 rounded-lg border border-zinc-200 bg-zinc-50 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 pr-1">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                            <span className="font-medium text-zinc-800 truncate">{item.name}</span>
                          </div>
                          <span className="font-bold text-zinc-900 shrink-0">{item.share.toFixed(1)}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 가장 많이 플레이한 게임 카테고리 순위표 */}
                <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                  <h4 className="font-bold mb-4 text-zinc-900">가장 많이 플레이한 게임 카테고리 순위표</h4>
                  <table className="w-full text-left text-sm">
                    <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200 text-xs">
                      <tr>
                        <th className="px-4 py-2.5 w-14 text-center">순위</th>
                        <th className="px-4 py-2.5">카테고리</th>
                        <th className="px-4 py-2.5">플레이 횟수 (비중)</th>
                        <th className="px-4 py-2.5 text-right">누적 방송 횟수</th>
                        <th className="px-4 py-2.5">가장 자주 등장한 게임</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {pdfCategoryStats.categories.slice(0, 10).map((cat, index) => {
                        const rank = index + 1;
                        return (
                          <tr key={cat.name}>
                            <td className="px-4 py-2.5 text-center">
                              {rank === 1 ? (
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-500/15 text-amber-700 font-bold text-xs border border-amber-500/30">1</span>
                              ) : rank === 2 ? (
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-zinc-300 text-zinc-700 font-bold text-xs border border-zinc-400">2</span>
                              ) : rank === 3 ? (
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-700/15 text-amber-800 font-bold text-xs border border-amber-700/30">3</span>
                              ) : (
                                <span className="text-zinc-500 font-medium text-xs">{rank}</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-bold text-zinc-900">
                              <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                                {cat.name}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="font-bold text-zinc-900">{cat.count}회</span>{' '}
                              <span className="text-zinc-500 text-xs">({cat.share.toFixed(1)}%)</span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-zinc-800">
                              {cat.count}회
                            </td>
                            <td className="px-4 py-2.5 text-xs text-zinc-600">
                              {cat.games.slice(0, 3).map(g => `${g.name}(${g.count})`).join(', ')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50 text-xs text-zinc-500 leading-relaxed">
                * {firstYear}~2025년 데이터는 스프레드시트와 우주하마 공식 팬카페 자료를 참고해 정리한 것으로, 방송 시작·종료 시간 정보는 미포함이나 방송 일자, 요일 빈도{showLegacyCategory ? ' 및 게임 카테고리 분석은 ' : '는 '}정상적으로 제공됩니다.
              </div>
            </div>
          ) : (
            <>
              {/* 1. 방송 활동 히트맵 섹션 (PDF 포함) */}
              <div className="space-y-6">
                <h3 className="text-2xl font-bold text-zinc-900 border-l-4 border-purple-500 pl-3">방송 활동 히트맵</h3>
            
            {/* 4대 요약 카드 */}
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">방송 일수 (방송률)</div>
                <div className="text-xl font-bold text-zinc-900">{pdfHeatmap.totalBroadcastDays}일 <span className="text-xs font-bold text-purple-600">({pdfHeatmap.broadcastRate.toFixed(1)}%)</span></div>
                <div className="text-xs text-zinc-400 mt-1">총 {pdfHeatmap.totalAnalyzedDays}일 중</div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">총 방송 시간</div>
                <div className="text-xl font-bold text-zinc-900">{fmtHM(pdfHeatmap.totalDurationHours)}</div>
                <div className="text-xs text-zinc-400 mt-1">회당 평균 {fmtHM(pdfHeatmap.avgDuration)}</div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">최장 연속 방송</div>
                <div className="text-xl font-bold text-zinc-900">{pdfHeatmap.maxStreak}일 연속</div>
                <div className="text-xs text-zinc-400 mt-1">쉬지 않고 방송한 기록</div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">최장 연속 휴방</div>
                <div className="text-xl font-bold text-zinc-900">{pdfHeatmap.maxBreakStreak}일 연속</div>
                <div className="text-xs text-zinc-400 mt-1">최장 재정비 기간</div>
              </div>
            </div>

            {/* 히트맵 라이트 모드 캔버스 그리드 (PDF 문서 룩앤필) */}
            <div className="bg-white border border-zinc-200 rounded-[24px] p-6 text-zinc-900 shadow-xs">
              <div className="flex items-start">
                {/* 좌측 요일 라벨 - 셀과 1:1 완벽 정렬 */}
                <div className="flex flex-col gap-[3px] pr-2.5 select-none w-6 shrink-0">
                  {[
                    { label: '일', color: 'text-red-500 font-bold' },
                    { label: '월', color: 'text-zinc-400 font-medium' },
                    { label: '화', color: 'text-zinc-400 font-medium' },
                    { label: '수', color: 'text-zinc-400 font-medium' },
                    { label: '목', color: 'text-zinc-400 font-medium' },
                    { label: '금', color: 'text-zinc-400 font-medium' },
                    { label: '토', color: 'text-blue-500 font-bold' },
                  ].map((day, idx) => (
                    <div
                      key={idx}
                      style={{ height: '18px' }}
                      className={cn(
                        "flex items-center justify-center text-[length:calc(11px*var(--fs,1))] leading-none",
                        day.color
                      )}
                    >
                      {day.label}
                    </div>
                  ))}
                </div>

                {/* 주 컬럼들 */}
                <div className="flex gap-[3px] flex-1 justify-between">
                  {pdfHeatmap.weeks.map((week, wIdx) => (
                    <div key={wIdx} className="flex flex-col gap-[3px] flex-1 max-w-[20px]">
                      {week.map((cell) => {
                        const styleDef = HEATMAP_LEVEL_COLORS[cell.level] || HEATMAP_LEVEL_COLORS[0];
                        const bg = cell.isOutside ? 'transparent' : styleDef.lightBg;
                        const border = cell.isOutside ? 'transparent' : styleDef.lightBorder;
                        return (
                          <div
                            key={cell.dateStr}
                            style={{ backgroundColor: bg, borderColor: border, height: '18px' }}
                            className="w-full rounded-[2.5px] border"
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* 하단 월 라벨 */}
              <div className="flex pl-8 mt-2.5 text-[length:calc(11px*var(--fs,1))] font-medium text-zinc-500 select-none h-4">
                {pdfHeatmap.weeks.map((_, idx) => {
                  const matched = pdfHeatmap.monthLabels.find(l => l.weekIndex === idx);
                  return (
                    <div key={idx} className="flex-1 text-center max-w-[20px] mr-[3px]">
                      {matched ? (
                        <span className="whitespace-nowrap font-semibold text-zinc-500 text-[length:calc(10px*var(--fs,1))]">
                          {matched.monthName}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* 하단 범례: 20분 단위 (최대 5시간) */}
              <div className="flex items-center justify-between pt-3 border-t border-zinc-200 mt-3 text-xs text-zinc-600">
                <span className="text-zinc-500 text-xs">20분 단위 방송 시간 색상 구분 (최대 5시간)</span>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-zinc-500">휴방</span>
                  <span
                    className="w-3.5 h-3.5 rounded-[2px] border"
                    style={{ backgroundColor: HEATMAP_LEVEL_COLORS[0].lightBg, borderColor: HEATMAP_LEVEL_COLORS[0].lightBorder }}
                    title="휴방"
                  />
                  <span className="text-zinc-400 text-[length:calc(11px*var(--fs,1))] mx-1">|</span>
                  <span className="text-zinc-400 text-[length:calc(11px*var(--fs,1))]">20분 단위</span>
                  {Array.from({ length: 16 }, (_, i) => i + 1).map((lvl) => {
                    const info = HEATMAP_LEVEL_COLORS[lvl];
                    return (
                      <span
                        key={lvl}
                        className="w-2.5 h-3.5 rounded-[1.5px] border"
                        style={{ backgroundColor: info.lightBg, borderColor: info.lightBorder }}
                        title={`${info.label} (${fmtHM(lvl * 20 / 60)})`}
                      />
                    );
                  })}
                  <span className="text-purple-700 font-bold ml-1">5시간+</span>
                </div>
              </div>
            </div>
          </div>
          
          {/* Trend & Time section */}
          <div className="space-y-6">
            <h3 className="text-2xl font-bold text-zinc-900 border-l-4 border-purple-500 pl-3">방송 추이 및 시간대 분석</h3>
            
            <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
              <h4 className="font-bold mb-4 text-zinc-900">주간 방송 횟수 추이</h4>
              <div className="w-full flex justify-center">
                {isActive && (
                  <LineChart width={880} height={260} data={stats.trendStatsArray} margin={{ top: 30, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                    <XAxis dataKey="weekKey" tickFormatter={(k: string) => formatWeekTick(k, stats.trendStatsArray.length)} minTickGap={12} stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                    <Line type="monotone" dataKey="count" stroke="#7791c1" strokeWidth={stats.trendStatsArray.length > 26 ? 2.75 : 3.5} dot={stats.trendStatsArray.length > 26 ? false : { r: 4, fill: '#7791c1' }} isAnimationActive={false}>
                      <LabelList 
                        dataKey="count" 
                        content={(props: any) => (
                          <SmartTrendLabel 
                            {...props} 
                            totalPoints={stats.trendStatsArray.length} values={stats.trendStatsArray.map((d: any) => d.count)} 
                            strokeColor="#7791c1" 
                            textColor="#5d76a6"
                            className="pdf-smart-trend-label"
                          />
                        )} 
                      />
                    </Line>
                  </LineChart>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                <h4 className="font-bold mb-4 text-zinc-900">시작 시간대별 확률</h4>
                <div className="w-full flex justify-center mb-4">
                  {isActive && (
                    <BarChart width={400} height={200} data={stats.hourStatsArray} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                      <XAxis dataKey="label" stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                      <Bar dataKey="probability" radius={[4, 4, 0, 0]} fill="#7791c1" isAnimationActive={false}>
                        <LabelList dataKey="probability" position="top" fill="#6b7280" fontSize={11} formatter={(val: number) => `${val.toFixed(1)}%`} />
                      </Bar>
                    </BarChart>
                  )}
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200">
                    <tr>
                      <th className="px-4 py-2">순위</th>
                      <th className="px-4 py-2">시간대</th>
                      <th className="px-4 py-2 text-right">확률</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {stats.exactTimeStatsArray.slice(0, 5).map((stat, i) => (
                      <tr key={stat.label}>
                        <td className="px-4 py-2 text-zinc-500">{i + 1}</td>
                        <td className="px-4 py-2 font-semibold text-zinc-900">{stat.label}</td>
                        <td className="px-4 py-2 text-right font-bold text-purple-600">{stat.probability.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                <h4 className="font-bold mb-4 text-zinc-900">1회당 방송 진행 시간</h4>
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200">
                    <tr>
                      <th className="px-4 py-2">방송 시간</th>
                      <th className="px-4 py-2 text-right">횟수</th>
                      <th className="px-4 py-2 text-right">비율</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {stats.durationStatsArray.map((stat) => (
                      <tr key={stat.label}>
                        <td className="px-4 py-2 font-semibold text-zinc-900">{stat.label}</td>
                        <td className="px-4 py-2 text-right text-zinc-600">{stat.count}회</td>
                        <td className="px-4 py-2 text-right font-bold text-emerald-600">{stat.probability.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Day Section */}
          <div className="space-y-6 pt-6">
            <h3 className="text-2xl font-bold text-zinc-900 border-l-4 border-blue-500 pl-3">요일별 상세 분석</h3>
            
            <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
              <h4 className="font-bold mb-4 text-zinc-900">요일별 자주 오는 시간</h4>
              <div className="flex justify-between gap-2">
                {['월', '화', '수', '목', '금', '토', '일'].map(day => {
                  const times = stats.dailyTimeMap[day];
                  const sortedTimes = Object.keys(times).sort((a, b) => times[b] - times[a]);
                  const top1 = sortedTimes[0];
                  return (
                    <div key={day} className="flex-1 bg-zinc-50 border border-zinc-100 rounded-xl p-3 flex flex-col items-center">
                      <div className="text-zinc-500 font-semibold mb-2">{day}요일</div>
                      <div className="text-sm font-bold text-purple-600 text-center mb-1">{top1 ? top1 : '기록 없음'}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                <h4 className="font-bold mb-4 text-zinc-900">요일별 방송 확률 차트</h4>
                <div className="w-full flex justify-center">
                  {isActive && (
                    <BarChart width={400} height={200} data={stats.dailyStatsArray} margin={{ top: 20, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
                      <XAxis dataKey="day" stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#a1a1aa" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                      <ReferenceLine y={stats.avgDaily} stroke="#f43f5e" strokeDasharray="3 3" label={{ position: 'top', value: `평균(${stats.avgDaily.toFixed(1)}%)`, fill: '#f43f5e', fontSize: 10 }} />
                      <Bar dataKey="probability" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                        <LabelList dataKey="probability" position="top" fill="#6b7280" fontSize={11} formatter={(val: number) => `${val.toFixed(1)}%`} />
                        {stats.dailyStatsArray.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.probability > stats.avgDaily * 1.2 ? '#7791c1' : entry.probability < stats.avgDaily * 0.8 ? '#ef4444' : '#a3b4d6'} />
                        ))}
                      </Bar>
                    </BarChart>
                  )}
                </div>
              </div>

              <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
                <h4 className="font-bold mb-4 text-zinc-900">요일별 방송 확률 표</h4>
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200">
                    <tr>
                      <th className="px-4 py-2">요일</th>
                      <th className="px-4 py-2 text-right">방송 횟수</th>
                      <th className="px-4 py-2 text-right">확률</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {stats.dailyStatsArray.map((stat) => (
                      <tr key={stat.day}>
                        <td className="px-4 py-2 font-semibold text-zinc-900">{stat.day}요일</td>
                        <td className="px-4 py-2 text-right text-zinc-600">{stat.count}회</td>
                        <td className="px-4 py-2 text-right font-bold text-purple-600">{stat.probability.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 4. 카테고리 분석 섹션 (PDF 포함) */}
          <div className="space-y-6 pt-6">
            <h3 className="text-2xl font-bold text-zinc-900 border-l-4 border-indigo-500 pl-3">카테고리 분석</h3>

            {/* 카테고리 요약 지표 */}
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">1위 최다 플레이 카테고리</div>
                <div className="text-xl font-bold text-zinc-900 truncate">
                  {pdfCategoryStats.topCategory ? pdfCategoryStats.topCategory.name : '없음'}
                </div>
                <div className="text-xs font-bold text-purple-600 mt-1">
                  {pdfCategoryStats.topCategory ? `${pdfCategoryStats.topCategory.count}회 (${pdfCategoryStats.topCategory.share.toFixed(1)}%)` : '-'}
                </div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">분류된 게임 카테고리 수</div>
                <div className="text-xl font-bold text-zinc-900">{pdfCategoryStats.categories.length}개</div>
                <div className="text-xs text-zinc-400 mt-1">다양한 게임 장르 진행</div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">플레이한 고유 게임 수</div>
                <div className="text-xl font-bold text-zinc-900">{pdfCategoryStats.totalGamesCount}개</div>
                <div className="text-xs text-zinc-400 mt-1">중복 없는 고유 타이틀</div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 mb-1">가장 자주 등장한 게임</div>
                <div className="text-xl font-bold text-zinc-900 truncate">
                  {pdfCategoryStats.topIndividualGame?.name || '없음'}
                </div>
                <div className="text-xs text-zinc-400 mt-1">
                  {pdfCategoryStats.topIndividualGame ? `${pdfCategoryStats.topIndividualGame.count}회 방송 진행` : '-'}
                </div>
              </div>
            </div>

            {/* 원그래프 & 주요 비중 리스트 */}
            <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
              <h4 className="font-bold mb-4 text-zinc-900">카테고리별 비중 원그래프</h4>
              <div className="grid grid-cols-12 gap-6 items-center">
                <div className="col-span-6 flex justify-center">
                  {isActive && (
                    <PieChart width={380} height={230}>
                      <Pie
                        data={pdfCategoryStats.chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={95}
                        paddingAngle={2}
                        dataKey="value"
                        isAnimationActive={false}
                        stroke="none"
                      >
                        {pdfCategoryStats.chartData.map((entry, index) => (
                          <Cell key={`pdf-cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  )}
                </div>

                <div className="col-span-6 grid grid-cols-2 gap-2">
                  {pdfCategoryStats.chartData.map((item) => (
                    <div key={item.name} className="flex items-center justify-between p-2 rounded-lg border border-zinc-200 bg-zinc-50 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0 pr-1">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="font-medium text-zinc-800 truncate">{item.name}</span>
                      </div>
                      <span className="font-bold text-zinc-900 shrink-0">{item.share.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 가장 많이 플레이한 게임 카테고리 순위표 */}
            <div className="bg-white border border-zinc-200 rounded-[24px] p-6">
              <h4 className="font-bold mb-4 text-zinc-900">가장 많이 플레이한 게임 카테고리 순위표</h4>
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-zinc-500 font-semibold border-y border-zinc-200 text-xs">
                  <tr>
                    <th className="px-4 py-2.5 w-14 text-center">순위</th>
                    <th className="px-4 py-2.5">카테고리</th>
                    <th className="px-4 py-2.5">플레이 횟수 (비중)</th>
                    <th className="px-4 py-2.5 text-right">누적 방송 시간</th>
                    <th className="px-4 py-2.5">가장 자주 등장한 게임</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {pdfCategoryStats.categories.slice(0, 10).map((cat, index) => {
                    const rank = index + 1;
                    return (
                      <tr key={cat.name}>
                        <td className="px-4 py-2.5 text-center">
                          {rank === 1 ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-500/15 text-amber-700 font-bold text-xs border border-amber-500/30">1</span>
                          ) : rank === 2 ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-zinc-300 text-zinc-700 font-bold text-xs border border-zinc-400">2</span>
                          ) : rank === 3 ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-700/15 text-amber-800 font-bold text-xs border border-amber-700/30">3</span>
                          ) : (
                            <span className="text-zinc-500 font-medium text-xs">{rank}</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-zinc-900">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                            {cat.name}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-bold text-zinc-900">{cat.count}회</span>{' '}
                          <span className="text-zinc-500 text-xs">({cat.share.toFixed(1)}%)</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-zinc-800">
                          {fmtHM(cat.estimatedHours)}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-zinc-600">
                          {cat.games.slice(0, 3).map(g => `${g.name}(${g.count})`).join(', ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          </>
        )}

          <div className="pt-8 text-center text-sm font-medium text-zinc-400 mt-12">
            © {new Date().getFullYear()} 우주하마 방송 예측. All rights reserved. <br/> 본 자료는 비상업적 목적으로만 사용 가능해요.
          </div>
        </div>
      </div>

      {/* 과거(~2025) 데이터 안내 팝오버 팝업 (누른 위치 기준 플로팅) */}
      <AnimatePresence>
        {showLegacyTooltip && tooltipPos && (
          <div className="fixed inset-0 z-50 pointer-events-auto">
            {/* 투명 백드롭 오버레이 (클릭 시 닫힘) */}
            <div 
              className="fixed inset-0 bg-black/15 dark:bg-black/40 backdrop-blur-[0.5px]"
              onClick={() => setShowLegacyTooltip(false)}
            />

            {/* 팝업 카드 */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: tooltipPos.showAbove ? 6 : -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: tooltipPos.showAbove ? 6 : -6 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              style={{
                top: tooltipPos.top,
                left: tooltipPos.left,
                width: Math.min(320, typeof window !== 'undefined' ? window.innerWidth - 32 : 320),
                transform: tooltipPos.showAbove ? 'translateY(-100%)' : undefined,
              }}
              className="fixed z-50 bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200/90 dark:border-zinc-800 p-4 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed"
            >
              {/* 말풍선 핀 (누른 버튼을 가리킴) */}
              <div 
                className={cn(
                  "absolute w-3 h-3 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 transform rotate-45",
                  tooltipPos.showAbove 
                    ? "-bottom-1.5 border-t-0 border-l-0" 
                    : "-top-1.5 border-b-0 border-r-0"
                )}
                style={{ left: tooltipPos.arrowLeft - 6 }}
              />

              <div className="relative z-10">
                <div className="flex justify-between items-center mb-2 pb-1.5 border-b border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 font-bold text-zinc-900 dark:text-white">
                    <span className="w-2 h-2 rounded-full bg-purple-600 animate-pulse" />
                    <span>과거(~2025) 데이터 안내</span>
                  </div>
                  <button 
                    onClick={() => setShowLegacyTooltip(false)} 
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    aria-label="닫기"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-zinc-600 dark:text-zinc-300 mb-3">
                  {firstYear}~2025년 데이터는 방송 시작·종료 시간 및 쇼츠 정보는 미포함되어 있으나, <strong>방송 일자·요일{showLegacyCategory ? ' 및 게임 카테고리 분석은 ' : '은 '}정상적으로 제공</strong>돼요.
                </p>
                <button
                  type="button"
                  onClick={() => setShowLegacyTooltip(false)}
                  className="w-full py-1.5 px-3 rounded-lg bg-zinc-100 hover:bg-purple-50 hover:text-purple-600 dark:bg-zinc-800 dark:hover:bg-purple-950/40 dark:hover:text-purple-400 text-zinc-700 dark:text-zinc-300 font-semibold text-xs transition-colors text-center border border-zinc-200 dark:border-zinc-700 hover:border-purple-200 dark:hover:border-purple-800"
                >
                  확인
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}

