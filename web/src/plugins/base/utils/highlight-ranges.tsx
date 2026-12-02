// 光らせる Range を、名前ごとに窓の表（CSS Custom Highlight API）へ足し・外すフック（検索の当たり・スパンの字の塗りなど。色は名前ごとに CSS の ::highlight() で付ける）。
// 表は窓ごとにあるので、iframe の文書の Range は、その iframe の窓の表に入れる。iframe の文書には、外の窓の ::highlight() の決まりを写して入れる（色に使う変数は、iframe の要素で読んだ値にする）
import { useEffect, useRef } from "react"
import { iframeOf } from "./iframes"

// 名前ごとの、ビューが足した Range（ビューごと）。足す・外すたびに、その名前の光らせる物を作り直す
const owned = new Map<string, Map<symbol, readonly Range[]>>()
// 名前ごとの、前に光らせた窓
const shownIn = new Map<string, Set<Window>>()

type HighlightWindow = Window & { CSS: typeof CSS; Highlight: typeof Highlight }
const canHighlight = (win: Window): win is HighlightWindow =>
  typeof (win as HighlightWindow).CSS !== "undefined" &&
  "highlights" in (win as HighlightWindow).CSS &&
  typeof (win as HighlightWindow).Highlight !== "undefined"

function redraw(name: string) {
  const byWindow = new Map<Window, Range[]>()
  for (const range of [...(owned.get(name)?.values() ?? [])].flat()) {
    const win = range.startContainer.ownerDocument?.defaultView ?? (range.startContainer as Document).defaultView
    if (!win) continue
    byWindow.set(win, [...(byWindow.get(win) ?? []), range])
  }
  const before = shownIn.get(name) ?? new Set<Window>()
  for (const win of new Set([...before, ...byWindow.keys()])) {
    if (!canHighlight(win)) continue
    const ranges = byWindow.get(win) ?? []
    if (ranges.length === 0) win.CSS.highlights.delete(name)
    else {
      if (win !== window) copyHighlightRules(win.document)
      win.CSS.highlights.set(name, new win.Highlight(...ranges))
    }
  }
  shownIn.set(name, new Set(byWindow.keys()))
}

// 写した ::highlight() の決まりを入れる style の印
const COPIED = "data-matomezu-highlights"

// iframe の文書 doc に、外の窓の ::highlight() の決まりを写す（var() は iframe の要素で読んだ値にする）。光らせ直すたびに写し直す
// （スキンやテーマを替えたあとの色にする。同じなら触らない）
function copyHighlightRules(doc: Document) {
  const frame = iframeOf(doc)
  const look = frame ? getComputedStyle(frame) : null
  const rules: string[] = []
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList
    try {
      list = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of list) if (rule.cssText.includes("::highlight(")) rules.push(rule.cssText)
  }
  const resolved = rules
    .join("\n")
    .replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (all, name: string, fallback?: string) => {
      const value = look?.getPropertyValue(name).trim()
      return value ? value : (fallback ?? all)
    })
  const was = doc.head?.querySelector(`style[${COPIED}]`)
  if (was) {
    if (was.textContent !== resolved) was.textContent = resolved
    return
  }
  const style = doc.createElement("style")
  style.setAttribute(COPIED, "")
  style.textContent = resolved
  doc.head?.append(style)
}

// ビューが光らせる Range を名前 name で足す（ranges が変わるたびに差し替え、外したら消す。分割したほかのビューの物と合わせて光らせる）
export function useHighlightRanges(name: string, ranges: readonly Range[]): void {
  const me = useRef(Symbol(name)).current
  useEffect(() => {
    const table = owned.get(name) ?? new Map<symbol, readonly Range[]>()
    owned.set(name, table)
    table.set(me, ranges)
    redraw(name)
    return () => {
      table.delete(me)
      redraw(name)
    }
  }, [name, ranges, me])
}
