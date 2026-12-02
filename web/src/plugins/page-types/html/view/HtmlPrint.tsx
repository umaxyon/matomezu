// HTML のページの印刷: 測るだけのビュー（プレゼンテーションのビューの定義の printMeasure）と、印刷区画 1 つのビュー（printSheet）。
// 測るだけのビューは、文書を紙の幅の枠に描き（HtmlFrame.tsx）、字の行と行で分けない物（画像・表の行など）の四角から切ってよい所を探して、紙の高さごとに切る
// （print.ts の cutAtBreaks。切ってよい所が紙に無ければ紙の高さで切る）。囲む要素の箱は見ない（文書の全体を包む div があると、どこでも切れなくなる）。
// 印刷区画 1 つのビューは、文書を同じ幅で描き、切った所だけを見せる。紙の余白は付けない（文書の見た目は AI の CSS が決める）。
// 測り直すのは、文書か紙の大きさが替わったときと、描いた文書の大きさが変わったとき（字や画像の読み込みで）だけ
import { memo, useCallback, useMemo, useRef, useState } from "react"
import { lineBreaks, parseHtml } from "../../../base"
import { NOT_MEASURED, type PrintMeasureProps, type PrintSheetProps, usePrintHold } from "../../../base/ui"
import { htmlOf } from "../html"
import { cutAtBreaks, type HtmlCut } from "../print"
import { type Drawn, HtmlFrame } from "./HtmlFrame"
import styles from "./HtmlView.module.css"

// 測るだけのビューが知らせ、印刷区画 1 つのビューが受け取るデータ: 印刷区画ごとの切った所と、文書の高さ
interface HtmlMeasured {
  cuts: readonly HtmlCut[]
  height: number
}

// 行で分けない物（中の四角でなく、箱の全体を 1 つの四角として見る）
const WHOLE = "img, svg, video, canvas, picture, iframe, object, embed, tr, hr"

// 枠の文書 doc の、字の行と行で分けない物の四角（文書の上端から）
function linesOf(doc: Document): { top: number; bottom: number }[] {
  const rects: { top: number; bottom: number }[] = []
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
    const line = parent
      ? Number.parseFloat((doc.defaultView ?? window).getComputedStyle(parent).lineHeight)
      : Number.NaN
    for (const r of range.getClientRects()) {
      const inset = line > 0 && r.height > line ? (r.height - line) / 2 : 0
      if (r.height > 0) rects.push({ top: r.top - base + inset, bottom: r.bottom - base - inset })
    }
  }
  for (const el of doc.body.querySelectorAll(WHOLE)) add(el.getBoundingClientRect())
  return rects
}

// ページの原文を読んだ物（測るビューと印刷区画のビューで使い回す。印刷するページの分だけ覚える）
const parsedPages = new Map<string, { source: string; tree: ReturnType<typeof parseHtml> }>()
function treeOf(page: string, source: string) {
  const was = parsedPages.get(page)
  if (was?.source === source) return was.tree
  const tree = parseHtml(source)
  parsedPages.set(page, { source, tree })
  return tree
}

export const HtmlMeasure = memo(function HtmlMeasure({ page, paper, report }: PrintMeasureProps) {
  const source = htmlOf(page)
  const tree = useMemo(() => treeOf(page.id, source), [page.id, source])
  const doc = useRef<Document | null>(null)
  const latest = useRef(report)
  latest.current = report
  const measure = useCallback(
    (height: number) => {
      const d = doc.current
      if (!d?.body) return
      const cuts = cutAtBreaks(lineBreaks(linesOf(d), height), height, paper.h)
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
        minHeight={paper.h}
        onDrawn={(d: Drawn) => {
          doc.current = d.doc
        }}
        onHeight={measure}
      />
    </article>
  )
})

export function HtmlSheet({ page, row, paper, measured }: PrintSheetProps) {
  const source = htmlOf(page)
  const tree = useMemo(() => treeOf(page.id, source), [page.id, source])
  const data = measured === NOT_MEASURED ? undefined : (measured as HtmlMeasured)
  const cut = data?.cuts[row]
  const [shown, setShown] = useState(false)
  usePrintHold(!cut || shown)
  if (!data || !cut) return null
  // 印刷区画 row の所: 切った所の高さだけを見せ、その中に、文書を切った所の上端から描く
  return (
    <div
      className={styles.sheetClip}
      data-html-cut={cut.start}
      style={{ top: row * paper.h, width: paper.w, height: cut.end - cut.start }}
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
