/** Puts an element with a given on-screen rectangle into the document, for tests. */
interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function placeElement(attributes: Record<string, string>, rect: Rect): HTMLElement {
  const element = document.createElement('div');
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
  element.getBoundingClientRect = () => DOMRect.fromRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  document.body.appendChild(element);
  return element;
}

/** A card element showing card @p id in @p zone of player @p owner's seat. */
export function placeCard(id: string, zone: string, owner: string, rect: Rect): HTMLElement {
  return placeElement({ 'data-card-id': id, 'data-card-zone': zone, 'data-card-owner': owner }, rect);
}
