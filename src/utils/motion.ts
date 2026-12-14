/** 모든 창·카드 움직임이 같은 부드러운 곡선을 쓰도록 한 곳에서 관리 */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const; // 빠르게 나와서 천천히 멈춤
export const EASE_IN = [0.4, 0, 0.2, 1] as const;
/** 아래에서 올라오는 창: 스프링 대신 곡선 (튕김·떨림 없이, 도중에 다른 일이 겹쳐도 같은 길을 감) */
export const SHEET_T = { type: 'tween', duration: 0.46, ease: EASE_OUT } as const;
export const SHEET_EXIT = { y: '100%', transition: { duration: 0.3, ease: EASE_IN } } as const;
