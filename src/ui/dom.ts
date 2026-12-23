/** Changes an element's text, but only if it is different. Writing it every frame makes the browser lay the page out again. */
export const write = (node: Node, text: string): void => {
  if (node.textContent !== text) node.textContent = text;
};

export type Child = Node | string | null;
/** Builds an element with its properties and contents. */
export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null));
  return node;
};

/** The same for drawings, which take attributes rather than properties. */
export const s = <K extends keyof SVGElementTagNameMap>(
  tag: K, attributes: Record<string, string | number> = {}, ...children: Child[]
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children.filter((c) => c !== null));
  return node;
};
