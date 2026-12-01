type Kid = Node | string | number | null | false | undefined;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, any> | null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el && k !== 'list') (el as any)[k] = v; else el.setAttribute(k, String(v));
  }
  const add = (k: Kid | Kid[]) => { if (Array.isArray(k)) k.forEach(add); else if (k !== null && k !== false && k !== undefined) el.append(k instanceof Node ? k : String(k)); };
  kids.forEach(add); return el;
}
export const clear = (el: HTMLElement) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export interface ModalHandle { close(): void; body: HTMLElement; el: HTMLElement }
export function modal(title: string, body: Node | ((m: ModalHandle) => Node), buttons: { label: string; cls?: string; onClick?: (m: ModalHandle) => void; keepOpen?: boolean }[] = [{ label: 'Close' }], opts: { narrow?: boolean; onClose?: () => void } = {}): ModalHandle {
  const bodyEl = h('div', { class: 'body' }); const overlay = h('div', { class: 'overlay' });
  const handle: ModalHandle = { close: () => { overlay.remove(); opts.onClose?.(); }, body: bodyEl, el: overlay };
  const render = () => { clear(bodyEl); bodyEl.append(typeof body === 'function' ? body(handle) : body); };
  render(); (handle as any).render = render;
  overlay.append(h('div', { class: 'modal' + (opts.narrow ? ' narrow' : '') }, h('h2', null, title), bodyEl,
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, buttons.map((b) => h('button', { class: b.cls ?? '', onclick: () => { b.onClick?.(handle); if (!b.keepOpen) handle.close(); } }, b.label)))));
  document.body.append(overlay); return handle;
}
export const rerender = (m: ModalHandle) => (m as any).render();
export function toast(msg: string, ms = 2600) { const t = h('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), ms); }
export const bar = (v: number, max: number, cls = '') => h('div', { class: 'bar ' + cls }, h('i', { style: { width: `${Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100))}%` } }));
export const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
