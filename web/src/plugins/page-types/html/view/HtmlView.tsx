// HTML のページのビュー（プレゼンテーション html）: プレゼンテーションのビューのレイヤー（book-content）が描く。ステージに紙は無く、ステージいっぱいのスクロールする所に、
// ページの紙の幅で、紙の色の面に文書を描き、下へいくらでも伸びる（紙の高さより短ければ紙の高さ）。ステージが紙より狭いときだけ、紙の幅のまま縮めて収める。
// 文書は枠（iframe）の中に描く（frame.ts。スクリプトは動かず、外から物を読み込まない）。枠の高さは中の文書に合わせる: 測るときは枠を紙の高さにしてから中の高さを読む
// （100vh などの、枠の高さに合わせて伸びる物で、伸び続けないように）。枠は高さを決めた入れ物の上に重ね、測る間に入れ物の高さを動かさない（スクロールの位置がずれない）。
// 枠の中の字は、原文 html の字のアンカー（鳥の道具で字を選び、スタンドはその字のそばに立つ）。検索の当たり（見える字の位置）を光らせ、今の当たりが見えるようにスクロールする。
// リンクを押したら、親が扱う（base の linkTarget: http・https・mailto は新しいタブ、#… は文書の中のその所へスクロール、ほかは開かない）。
// 枠の中のキーと右クリックは、ステージへ渡す（キーバインドと、右クリックのメニュー page-context が効く）
import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { type ItemPage, NO_PAGE } from "../../../../plugin-api"
import { useContextMenu, useCoreCatalog, useShownPage } from "../../../../plugin-api/ui"
import { linkTarget, paperSize, parseHtml, shrinkTo } from "../../../base"
import {
  addStageFrame,
  forwardFrameEvents,
  NO_SPAN,
  SEARCH_CURRENT_HIGHLIGHT,
  SEARCH_HIGHLIGHT,
  useAnchorTextRef,
  useHighlightRanges,
  useResize,
  useSearchHits,
} from "../../../base/ui"
import { htmlOf, PAGE_CONTEXT } from "../html"
import {
  type DrawnText,
  drawInto,
  FRAME_SRCDOC,
  fontsHref,
  rangesOfSource,
  rangesOfVisible,
  sourceOfRange,
} from "./frame"
import styles from "./HtmlView.module.css"

export function HtmlView() {
  const page = useShownPage()
  return page !== NO_PAGE ? <HtmlPage page={page} /> : null
}

// 組んだ文書: 枠の文書と、描いた字のノードと、描いたときの原文
interface Drawn {
  doc: Document
  texts: readonly DrawnText[]
  source: string
}

function HtmlPage({ page }: { page: ItemPage }) {
  const catalog = useCoreCatalog()
  const openMenu = useContextMenu(PAGE_CONTEXT)
  const source = htmlOf(page)
  const tree = useMemo(() => parseHtml(source), [source])
  const paper = paperSize(catalog, page)
  const scroll = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [loaded, setLoaded] = useState<Document | null>(null)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const [height, setHeight] = useState(paper.h)
  // 枠の高さを中の文書に合わせる（紙の高さより短くしない）
  const measure = useRef(() => {})
  measure.current = () => {
    const f = frame.current
    const doc = f?.contentDocument
    if (!f || !doc?.documentElement) return
    f.style.height = `${paper.h}px`
    const h = Math.max(paper.h, Math.ceil(doc.documentElement.scrollHeight))
    f.style.height = `${h}px`
    setHeight(h)
  }
  useLayoutEffect(() => {
    if (!loaded) return
    setDrawn({ doc: loaded, texts: drawInto(loaded, tree, fontsHref()), source })
    measure.current()
  }, [loaded, tree, source])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 紙の大きさが替われば測り直す
  useLayoutEffect(() => measure.current(), [paper.w, paper.h])
  // 中の大きさの変化（字や画像を読み終えたなど）で測り直し、押したリンクを扱い、鳥の道具などに枠を知らせ、キーと右クリックをステージへ渡す
  useEffect(() => {
    const f = frame.current
    if (!loaded || !f) return
    const watch = new ResizeObserver(() => measure.current())
    watch.observe(loaded.documentElement)
    if (loaded.body) watch.observe(loaded.body)
    const onClick = (e: globalThis.MouseEvent) => {
      const a = (e.target as Node | null) && closestLink(e.target as Node)
      if (!a) return
      e.preventDefault()
      const target = linkTarget(a.getAttribute("href") ?? a.getAttribute("xlink:href") ?? "")
      if (target.kind === "open") window.open(target.url, "_blank", "noopener,noreferrer")
      else if (target.kind === "fragment") jumpTo(f, target.fragment, scroll.current)
    }
    loaded.addEventListener("click", onClick)
    const removeFrame = addStageFrame(f)
    const stopForward = forwardFrameEvents(f)
    return () => {
      watch.disconnect()
      loaded.removeEventListener("click", onClick)
      removeFrame()
      stopForward()
    }
  }, [loaded])
  // 描いた字を、原文 html の字のアンカーにする（鳥の道具で字を選び、スタンドはその字のそばに立つ）
  const textAnchor = useMemo(
    () => ({
      text: drawn?.source ?? source,
      stands: "always" as const,
      rangesOf: (span: { start: number; end: number }) =>
        drawn ? rangesOfSource(drawn.doc, drawn.texts, span.start, span.end) : [],
      spanOf: (range: Range) => {
        const at = drawn ? sourceOfRange(drawn.texts, range) : null
        return at ? { field: "html", ...at } : NO_SPAN
      },
    }),
    [drawn, source],
  )
  const anchorRef = useAnchorTextRef("html", textAnchor)
  // 検索の当たりを光らせ（今の当たりは濃く）、今の当たりが見えるようにスクロールする
  const search = useSearchHits(page.id)
  const lit = useMemo(() => {
    if (!drawn) return { all: [], current: [] }
    const of = (hit: { start: number; end: number }) => rangesOfVisible(drawn.doc, drawn.texts, hit.start, hit.end)
    return { all: search.hits.flatMap(of), current: search.current === "none" ? [] : of(search.current) }
  }, [drawn, search])
  useHighlightRanges(SEARCH_HIGHLIGHT, lit.all)
  useHighlightRanges(SEARCH_CURRENT_HIGHLIGHT, lit.current)
  const currentAt = search.current === "none" ? "none" : `${search.current.start}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 今の当たりが替わったときだけスクロールする（光らせ直しでは動かさない）
  useEffect(() => {
    const hit = lit.current[0]
    const f = frame.current
    if (hit && f) scrollToBox(scroll.current, outerRect(f, hit))
  }, [currentAt, lit.current.length > 0])
  const [room, setRoom] = useState(0)
  useResize(scroll, () => {
    const el = scroll.current
    if (el) setRoom(Math.floor(el.getBoundingClientRect().width - (el.offsetWidth - el.clientWidth)))
  })
  const zoom = shrinkTo(room, paper.w)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div ref={scroll} className={styles.scroll} onContextMenu={(e: MouseEvent) => openMenu(e, {})}>
      <article className={styles.paper} style={{ width: paper.w, height, zoom }}>
        <iframe
          ref={el => {
            frame.current = el
            anchorRef(el)
          }}
          className={styles.frame}
          title={page.title}
          sandbox="allow-same-origin"
          srcDoc={FRAME_SRCDOC}
          onLoad={e => setLoaded(e.currentTarget.contentDocument)}
        />
      </article>
    </div>
  )
}

// 押した所 node を囲むリンク（a の要素。無ければ null）
function closestLink(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement
  return el?.closest("a[href], a[*|href]") ?? null
}

// 枠 frame の中の物 box の、外の窓の中の位置（枠の位置と倍率で移す）
function outerRect(frame: HTMLIFrameElement, box: Element | Range): { top: number; height: number } {
  const at = frame.getBoundingClientRect()
  const inner = frame.contentWindow?.innerWidth ?? 0
  const scale = inner > 0 ? at.width / inner : 1
  const r = box.getBoundingClientRect()
  return { top: at.top + r.top * scale, height: r.height * scale }
}

// 枠 frame の文書の中のフラグメント fragment の所（id か name）を、スクロールする所 pane の上へ出す
function jumpTo(frame: HTMLIFrameElement, fragment: string, pane: HTMLElement | null) {
  const doc = frame.contentDocument
  const el = doc?.getElementById(fragment) ?? doc?.getElementsByName(fragment)[0]
  if (!el || !pane) return
  pane.scrollTop += outerRect(frame, el).top - pane.getBoundingClientRect().top
}

// 四角 box（画面の位置）が、スクロールする所 pane の中に見えるようにスクロールする（上下に少し余白を残す）
function scrollToBox(pane: HTMLElement | null, box: { top: number; height: number }) {
  if (!pane) return
  const view = pane.getBoundingClientRect()
  const margin = 32
  const bottom = box.top + box.height
  if (box.top < view.top + margin) pane.scrollTop -= view.top + margin - box.top
  else if (bottom > view.bottom - margin) pane.scrollTop += bottom - (view.bottom - margin)
}
