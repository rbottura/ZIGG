/** The whole view layer's dependency on a framework, in about sixty lines. */

type Child = Node | string | number | false | null | undefined;

type Props = {
  class?: string;
  text?: string;
  id?: string;
  title?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  style?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (event: never) => void>>;
};

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.id) node.id = props.id;
  if (props.title) node.title = props.title;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.type) node.setAttribute('type', props.type);
  if (props.placeholder) node.setAttribute('placeholder', props.placeholder);
  if (props.value !== undefined) (node as HTMLInputElement).value = props.value;
  if (props.disabled !== undefined) (node as HTMLButtonElement).disabled = props.disabled;

  for (const [key, value] of Object.entries(props.attrs ?? {})) {
    if (value === null || value === undefined || value === false) node.removeAttribute(key);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const [key, value] of Object.entries(props.style ?? {})) {
    node.style.setProperty(key, value);
  }
  for (const [type, handler] of Object.entries(props.on ?? {})) {
    node.addEventListener(type, handler as EventListener);
  }

  append(node, children);
  return node;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function on<T extends EventTarget, K extends string>(
  target: T,
  type: K,
  handler: (event: never) => void,
  options?: AddEventListenerOptions,
): () => void {
  target.addEventListener(type, handler as EventListener, options);
  return () => target.removeEventListener(type, handler as EventListener, options);
}

/** `<button class="btn">`, the shape used everywhere. */
export function button(
  label: Child,
  onClick: () => void,
  props: Props = {},
): HTMLButtonElement {
  return el(
    'button',
    { ...props, class: `btn ${props.class ?? ''}`.trim(), type: 'button', on: { click: onClick } },
    [label],
  );
}

/** Screen-reader-only live region text. */
export function announce(message: string): void {
  let region = document.getElementById('zigg-live');
  if (!region) {
    region = el('div', { id: 'zigg-live', class: 'sr-only', attrs: { 'aria-live': 'polite' } });
    document.body.appendChild(region);
  }
  region.textContent = message;
}

export const prefersReducedMotion = (): boolean =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
