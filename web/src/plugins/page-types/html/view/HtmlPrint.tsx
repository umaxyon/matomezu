// HTML のページの印刷: 測るだけのビュー（プレゼンテーションのビューの定義の printMeasure）と、印刷区画 1 つのビュー（printSheet）。
// 測るだけのビューは、文書を紙の幅の枠に描き（HtmlFrame.tsx）、字の行と行で分けない物（画像・表の行と、CSS の break-inside: avoid の要素）の四角から
// 切ってよい所を探して、紙の中身の高さ（紙の高さ − 上下の余白）ごとに切る（print.ts の cutAtBreaks。CSS の break-before・break-after: page の所では
// 必ず切る。切ってよい所が紙に無ければ紙の高さで切る）。囲む要素の箱は見ない（文書の全体を包む div があると、どこでも切れなくなる）。
// 印刷区画 1 つのビューは、文書を同じ幅で描き、上の余白の下に、切った所だけを見せる（測る前は、1 枚目に文書の頭）。
// 測り直すのは、文書か紙の大きさが替わったときと、描いた文書の大きさが変わったとき（字や画像の読み込みで）だけ
import { memo, useCallback, useRef, useState } from "react"
import { type HtmlDocument, lineBreaks, parseHtml } from "../../../base"
import { NOT_MEASURED, type PrintMeasureProps, type PrintSheetProps, usePrintHold } from "../../../base/ui"
import { htmlOf } from "../html"
import { cutAtBreaks, type HtmlCut, SHEET_PADDING } from "../print"
import { type Drawn, HtmlFrame } from "./HtmlFrame"
import styles from "./HtmlView.module.css"

// 測るだけのビューが知らせ、印刷区画 1 つのビューが受け取るデータ: 印刷区画ごとの切った所と、文書の高さ
interface HtmlMeasured {
  cuts: readonly HtmlCut[]
  height: number
}

// 行で分けない物（中の四角でなく、箱の全体を 1 つの四角として見る。parseHtml が落とす物は無い）
const WHOLE = "img, svg, video, canvas, picture, tr, hr"

// 改ページの指定（CSS）: 前・後で紙を替える値と、中で切らない値
const PAGE_BREAKS = new Set(["page", "always", "left", "right", "recto", "verso"])
const NO_BREAK_INSIDE = new Set(["avoid", "avoid-page"])

// iframe の文書 doc の、切ってよい所を探す四角（字の行・行で分けない物・CSS で中で切らない要素。文書の上端から）と、改ページの所（上から順）
function breaksOf(doc: Document): { rects: { top: number; bottom: number }[]; forced: number[] } {
  const rects: { top: number; bottom: number }[] = []
  const forced = new Set<number>()
  const view = doc.defaultView ?? window
  const base = doc.documentElement.getBoundingClientRect().top
  const add = (r: DOMRect) => {
    if (r.height > 0) rects.push({ top: r.top - base, bottom: r.bottom - base })
  }
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    range.selectNodeContents(n)
    // 字の四角は字体の高さで、行の高さ（line-height）より高いと隣の行に重なる。行の高さまで上下を同じだけ詰める
    const parent = n.parentElement
    const line = parent ? Number.parseFloat(view.getComputedStyle(parent).lineHeight) : Number.NaN
    for (const r of range.getClientRects()) {
      const inset = line > 0 && r.height > line ? (r.height - line) / 2 : 0
      if (r.height > 0) rects.push({ top: r.top - base + inset, bottom: r.bottom - base - inset })
    }
  }
  for (const el of doc.body.querySelectorAll("*")) {
    const style = view.getComputedStyle(el)
    const box = el.getBoundingClientRect()
    if (el.matches(WHOLE) || NO_BREAK_INSIDE.has(style.breakInside)) add(box)
    if (PAGE_BREAKS.has(style.breakBefore)) forced.add(Math.floor(box.top - base))
    if (PAGE_BREAKS.has(style.breakAfter)) forced.add(Math.ceil(box.bottom - base))
  }
  return { rects, forced: [...forced].sort((a, b) => a - b) }
}

// ページを読んだ物（測るビュー・印刷区画のビュー・スクラップのビュー（HtmlScrap.tsx）で使い回す。ページの物が替われば読み直し、使われなくなったページの物は残さない）
const parsedPages = new WeakMap<object, HtmlDocument>()
export function treeOf(page: object): HtmlDocument {
  const was = parsedPages.get(page)
  if (was) return was
  const tree = parseHtml(htmlOf(page))
  parsedPages.set(page, tree)
  return tree
}

export const HtmlMeasure = memo(function HtmlMeasure({ page, paper, report }: PrintMeasureProps) {
  const tree = treeOf(page)
  const doc = useRef<Document | null>(null)
  const latest = useRef(report)
  latest.current = report
  const measure = useCallback(
    (height: number) => {
      const d = doc.current
      if (!d?.body) return
      const { rects, forced } = breaksOf(d)
      const cuts = cutAtBreaks(lineBreaks(rects, height), height, paper.h - 2 * SHEET_PADDING, forced)
      const data: HtmlMeasured = { cuts, height }
      latest.current({ rows: cuts.length, data })
    },
    [paper.h],
  )
  return (
    <article className={styles.printed} style={{ width: paper.w }}>
      <HtmlFrame
        tree={tree}
        title={page.title}
        className={styles.frame}
        // 紙の中身の高さより短く測らない（紙の高さにすると、紙 1 枚に収まる文書も中身の高さを超え、最後の字の行で 2 枚に切れる）
        minHeight={paper.h - 2 * SHEET_PADDING}
        onDrawn={(d: Drawn) => {
          doc.current = d.doc
        }}
        onHeight={measure}
      />
    </article>
  )
})

export function HtmlSheet({ page, row, paper, measured }: PrintSheetProps) {
  const tree = treeOf(page)
  // 測る前（ページ一覧のサムネイルなど）は、1 枚目に文書の頭を描く
  const data: HtmlMeasured =
    measured === NOT_MEASURED
      ? { cuts: [{ start: 0, end: paper.h - 2 * SHEET_PADDING }], height: paper.h }
      : (measured as HtmlMeasured)
  const cut = data.cuts[row]
  const [shown, setShown] = useState(false)
  usePrintHold(!cut || shown)
  if (!cut) return null
  // 印刷区画 row の所: 上の余白の下から、切った所の高さだけを見せ、その中に、文書を切った所の上端から描く
  return (
    <div
      className={styles.sheetClip}
      data-html-cut={cut.start}
      style={{ top: row * paper.h + SHEET_PADDING, width: paper.w, height: cut.end - cut.start }}
    >
      <article className={styles.printed} style={{ width: paper.w, height: data.height, top: -cut.start }}>
        <HtmlFrame
          tree={tree}
          title={page.title}
          className={styles.frame}
          minHeight={data.height}
          onDrawn={() => {}}
          onHeight={() => setShown(true)}
        />
      </article>
    </div>
  )
}
