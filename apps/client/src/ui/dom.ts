export function required<K extends keyof HTMLElementTagNameMap>(
  root: ParentNode,
  selector: string,
  tag: K
): HTMLElementTagNameMap[K];
export function required(root: ParentNode, selector: string): HTMLElement;
export function required(root: ParentNode, selector: string, tag?: string) {
  const node = root.querySelector(selector);
  if (!(node instanceof HTMLElement) || (tag && node.localName !== tag))
    throw new Error(`Missing ${tag ?? 'element'}: ${selector}`);
  return node;
}

export function byId(id: string, root: ParentNode = document) {
  return required(root, `#${id}`);
}

export function requiredSvg(
  root: ParentNode,
  selector: string,
  tag: keyof SVGElementTagNameMap
) {
  const node = root.querySelector(selector);
  if (!(node instanceof SVGElement) || node.localName !== tag)
    throw new Error(`Missing SVG ${tag}: ${selector}`);
  return node;
}

export function writeText(target: Element, text: string) {
  if (target.textContent !== text) target.textContent = text;
}
