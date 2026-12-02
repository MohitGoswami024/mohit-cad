/** Tiny helpers so the panels can be built without a framework. */

export function el<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[T] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function field(labelText: string, input: HTMLElement): HTMLLabelElement {
  const label = el('label', 'field');
  label.append(el('span', 'field-label', labelText), input);
  return label;
}

export function numberInput(value: number, step = 0.1): HTMLInputElement {
  const input = el('input');
  input.type = 'number';
  input.step = String(step);
  input.value = String(Math.round(value * 1000) / 1000);
  return input;
}
