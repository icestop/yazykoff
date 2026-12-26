// Создание элементов, иконки, меню и всплывающие сообщения. Текст вставляется только как текст, не как HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), v);
    else if (key === 'class') el.className = v;
    else if (key in el && typeof v !== 'string') el[key] = v;
    else el.setAttribute(key, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export function show(el, on) {
  el.hidden = !on;
}

const PATHS = {
  home: 'M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z',
  cards: 'M8 4h11v12H8zM5 8v12h11',
  dictation: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3.5v6H5a1 1 0 0 1-1-1zM20 14h-3.5v6H19a1 1 0 0 0 1-1z',
  grammar: 'M4 6h16M4 12h5M15 12h5M4 18h10M10.5 14.5h3',
  level: 'M5 20v-6M12 20V9M19 20V4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  gear: 'M18.4 10.0L21.1 10.6L21.1 13.4L18.4 14.0L17.9 15.1L19.4 17.4L17.4 19.4L15.1 17.9L14.0 18.4L13.4 21.1L10.6 21.1L10.0 18.4L8.9 17.9L6.6 19.4L4.6 17.4L6.1 15.1L5.6 14.0L2.9 13.4L2.9 10.6L5.6 10.0L6.1 8.9L4.6 6.6L6.6 4.6L8.9 6.1L10.0 5.6L10.6 2.9L13.4 2.9L14.0 5.6L15.1 6.1L17.4 4.6L19.4 6.6L17.9 8.9ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  star: 'm12 3.8 2.5 5.3 5.7.8-4.1 4 1 5.8L12 17l-5.1 2.7 1-5.8-4.1-4 5.7-.8z',
  sound: 'M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  slow: 'M12 7v5l3 2M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `ic ic-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

export const button = (text, props = {}, iconName) => h('button', { type: 'button', ...props }, iconName && icon(iconName), text);

let toastTimer;
export function toast(text, ms = 4000) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

/** Окно поверх экрана: на телефоне выезжает снизу. Закрывается кнопкой, Esc и нажатием мимо. */
export function sheet(title, build) {
  const dlg = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => dlg.close();
  dlg.append(h('div', { class: 'sheet-in' }, h('h2', {}, title), ...[build(close)].flat()));
  dlg.addEventListener('click', (e) => e.target === dlg && close());
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

/** Меню шестерёнки. groups: [{ title, items: [{ text, checked, pick }] }] */
export function menu(title, groups) {
  sheet(title, (close) => [
    ...groups.map((g) => h('div', { class: 'menu-group' }, g.title && h('h3', {}, g.title),
      g.items.map((it) => h('button', {
        type: 'button', class: 'menu-item', 'aria-pressed': it.checked === undefined ? null : String(it.checked),
        onclick: () => {
          close();
          it.pick();
        },
      }, h('span', {}, it.text), it.checked && icon('check'))))),
    button('Готово', { class: 'wide', onclick: close }),
  ]);
}

export const choices = (current, list, pick) => list.map(([text, value]) => ({ text, checked: value === current, pick: () => pick(value) }));

export function field(caption, input, hint) {
  return h('label', { class: 'field' }, h('span', {}, caption), input, hint && h('small', {}, hint));
}

export const accuracyKind = (a) => (a >= 0.9 ? 'ok' : a >= 0.7 ? 'warn' : 'bad');
