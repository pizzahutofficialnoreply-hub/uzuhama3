/**
 * 아이폰: 키보드가 올라오면 키보드(반투명) 뒤로 뒷화면이 비쳐 보임 → 열린 창(바텀시트)이 있는 동안
 * 보이는 화면 맨 아래(= 키보드 윗줄)부터 아래를 창 색으로 꽉 채움. 모든 바텀시트에 한 번에 적용.
 */
export function initKeyboardFill() {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) return;
  let el: HTMLDivElement | null = null;
  const upd = () => {
    const kb = window.innerHeight - vv.height - vv.offsetTop;
    const sheet = kb > 80 && !!document.querySelector('.sheet-fill, [role="dialog"][aria-modal="true"]');
    if (!sheet) { if (el) el.style.display = 'none'; return; }
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:fixed;left:0;right:0;height:130vh;z-index:420;pointer-events:none;background:var(--sheet-bg,#fff)';
      document.body.appendChild(el);
    }
    el.style.display = 'block';
    // 창 아래끝이 보이는 화면 아래끝보다 위면 거기서부터 채움 (창과 키보드 사이 빈틈 없이)
    const shs = Array.from(document.querySelectorAll('.sheet-fill')) as HTMLElement[];
    const sb = shs.length ? Math.max(...shs.map((x) => x.getBoundingClientRect().bottom)) : Infinity;
    el.style.top = `${Math.round(Math.min(vv.offsetTop + vv.height, sb))}px`;
  };
  vv.addEventListener('resize', upd);
  vv.addEventListener('scroll', upd);
  document.addEventListener('focusin', () => setTimeout(upd, 350));
  document.addEventListener('focusout', () => setTimeout(upd, 350));
}
