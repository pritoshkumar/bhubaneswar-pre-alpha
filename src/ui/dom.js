// The few DOM helpers the interface needs. Text goes in as text, never as HTML, and styles only through the style object.

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]';

/** el('button.main', { type: 'button', on: { click } , 'aria-label': 'Close' }, 'text', node, ...) */
export function createDom(doc) {
  function el(spec, props = {}, ...children) {
    const [tag, ...classes] = spec.split('.');
    const node = doc.createElement(tag);
    if (classes.length) node.className = classes.join(' ');
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'on') for (const [type, fn] of Object.entries(value)) node.addEventListener(type, fn);
      else if (key === 'style') for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
      else if (key === 'value' || key === 'checked' || key === 'disabled') node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  return {
    el,
    button: (text, click, props = {}) => el(`button${props.main ? '.main' : ''}${props.quiet ? '.quiet' : ''}`, { type: 'button', ...props, main: null, quiet: null, on: { click } }, text),
    /** An English name and, where one is verified, the Odia name after it. */
    name: (en, or) => [el('span.en', {}, en), or ? el('span.or', { lang: 'or' }, or) : null],
  };
}

/** Writes only what changed: a HUD that is rewritten 60 times a second would keep the browser busy for nothing. */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function toggle(node, name, on) {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

export const focusables = (box) => [...box.querySelectorAll(FOCUSABLE)].filter((n) => !n.closest?.('[hidden]'));

/** Keeps Tab inside an open sheet. Returns true when it moved the focus itself. */
export function trapTab(box, event) {
  const list = focusables(box);
  if (!list.length) return false;
  const at = list.indexOf(box.ownerDocument.activeElement);
  const last = list.length - 1;
  if (event.shiftKey ? at > 0 : at >= 0 && at < last) return false;
  list[event.shiftKey ? last : 0].focus();
  return true;
}

/** Offers text as a file. */
export function download(doc, win, name, text) {
  const url = win.URL.createObjectURL(new win.Blob([text], { type: 'application/json' }));
  const link = doc.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 10_000);
}
