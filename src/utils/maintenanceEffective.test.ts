import { describe, it, expect } from 'vitest';
import { effectiveMaintenanceSystem, checkMaintenanceStatus } from './maintenanceUtils';

// 실제로 있었던 설정: 11/21 직접 일정 + '점검 중' 스위치가 켜진 채 남음 + 매주 토 00~06 정기 점검
const sys: any = {
  maintenance: true, maintenanceStart: '2026-11-21T00:00', maintenanceEnd: '2026-11-21T06:00',
  recurringMaintenance: { enabled: true, autoApply: true, dayOfWeek: 6, startTime: '00:00', endTime: '06:00', intervalWeeks: 1, anchorDate: '2026-11-07' },
};
const at = (s: string) => Date.parse(s);

describe('정기 점검: 지난 직접 일정에 멈추지 않음', () => {
  it('다음 토요일(11/28) 점검 시간에는 점검 중', () => {
    const now = at('2026-11-28T02:00:00+09:00');
    const eff: any = effectiveMaintenanceSystem(sys, now);
    expect(eff.maintenanceStart).toBe('2026-11-28T00:00:00+09:00');
    expect(checkMaintenanceStatus(eff, now).isInProgress).toBe(true);
  });
  it('점검이 끝난 뒤(11/28 낮)에는 점검 중 아님', () => {
    const now = at('2026-11-28T13:00:00+09:00');
    expect(checkMaintenanceStatus(effectiveMaintenanceSystem(sys, now), now).isInProgress).toBe(false);
  });
  it('직접 넣은 일정이 아직 안 끝났으면 그 일정 그대로', () => {
    const now = Date.parse('2026-11-21T03:00'); // 저장된 직접 일정과 같은 방식(시간대 없이)으로
    const eff: any = effectiveMaintenanceSystem(sys, now);
    expect(eff.maintenanceStart).toBe('2026-11-21T00:00');
    expect(checkMaintenanceStatus(eff, now).isInProgress).toBe(true);
  });
  it('끝 시간 없이 켠 점검 중 스위치는 계속 존중', () => {
    const s2 = { ...sys, maintenanceStart: '', maintenanceEnd: '' };
    const now = at('2026-11-29T13:00:00+09:00');
    expect(checkMaintenanceStatus(effectiveMaintenanceSystem(s2, now), now).isInProgress).toBe(true);
  });
});
