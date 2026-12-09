// Revealable として名乗り出た要素を、文書の上でたどる（見た目を持たない所からも読む）

// 名乗り出た要素の印（物の要素から外側へたどって探すため）
export const REVEALABLE_ATTR = "data-revealable"

// 要素 el を囲む、名乗り出た要素（outer の内側だけ。内側から外側の順）
export function revealablesAround(el: Element, outer: Element): Element[] {
  const found: Element[] = []
  for (let at = nextRevealable(el); at && at !== outer && outer.contains(at); at = nextRevealable(at)) found.push(at)
  return found
}
const nextRevealable = (at: Element) => at.parentElement?.closest(`[${REVEALABLE_ATTR}]`) ?? null
