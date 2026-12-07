// マークダウンの印刷: 測るだけのビュー（プレゼンテーションのビューの定義の printMeasure）と、印刷区画 1 つのビュー（printSheet）。
// 測るだけのビューは、文書を紙の幅で見えない所に描き、いちばん外のブロックの上端と下端を測って、紙の中身の高さ（紙の高さ − 上下の余白。
// 余白はテーマキー markdown-page-padding）ごとに切る（print.ts の cutSheets）。切った所の並びを知らせ、印刷区画 1 つのビューが受け取って、
// その所だけを描く。長い段落・リスト・表・コードは行の途中で切り、紙の幅に入らないブロックは幅に合わせて縮め、入らない画像は残りの高さまで
// 縮めるか次の紙へ送る（print.ts の cutSheets）。測り直すのは、文書か紙か段落の中の改行の設定（soft-break.ts）が替わったときと、描いた文書の大きさが変わったとき（テーマ・字体・画像の
// 読み込みで）だけ（同じ結果なら印刷プレビューは並べ直さない）
import { memo, useLayoutEffect, useMemo, useRef } from "react"
import { useUserSetting } from "../../../../plugin-api/ui"
import { lineBreaks, type MarkdownDocument, parseMarkdown, SOFT_BREAK, softBreakOf } from "../../../base"
import { MarkdownDocumentView, NOT_MEASURED, type PrintMeasureProps, type PrintSheetProps } from "../../../base/ui"
import { cutSheets, isImageBlock, type MeasuredBlock, pageText, type SheetCut } from "../print"
import styles from "./MarkdownView.module.css"

// 測るだけのビューが知らせ、印刷区画 1 つのビューが受け取るデータ: 印刷区画ごとの切った所と、上の余白（px）、
// 縮めたブロック（何番目のブロックの画像を何 px の高さまで・紙の幅に入らないブロックを何倍に）
interface MarkdownMeasured {
  cuts: readonly SheetCut[]
  top: number
  blocks: readonly (readonly [number, number])[] // 縮めたあとの、ブロックごとの上端と下端（脚注は最後に 1 つ。印刷区画のビューが掛かるブロックだけを描く）
  shrinks: readonly (readonly [number, number])[]
  zooms: readonly (readonly [number, number])[]
}

// いちばん外のブロックの要素（data-markdown-block の印の順。文書のブロックの順に当たる）
const blockElements = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>("[data-markdown-block]")]

// 描いた文書 el の縮め: 紙の幅に入らないブロックを幅に合わせて縮め（zooms）、画像を高さまで縮める（shrinks）。前の縮めは消してからかける。
// first は、el のいちばん外のブロックの 1 つ目が文書の何番目のブロックか（文書の一部だけを描いたとき）
function applyShrinks(
  el: HTMLElement,
  zooms: ReadonlyMap<number, number>,
  shrinks: ReadonlyMap<number, number>,
  first = 0,
) {
  for (const [at, b] of blockElements(el).entries()) {
    const i = first + at
    b.style.zoom = zooms.has(i) ? String(zooms.get(i)) : ""
    for (const img of b.querySelectorAll("img")) img.style.maxHeight = shrinks.has(i) ? `${shrinks.get(i)}px` : ""
  }
}

// 紙の幅に入らないブロックの縮める倍率（中身の幅に入る倍率）
// （ブロックの中のスクロールする入れ物（表など）も見て、はみ出しのいちばん大きい物で決める。縮めると中の幅が広がり直すことがあるので、かけてもう一度確かめる）
function wideZooms(el: HTMLElement): Map<number, number> {
  const zooms = new Map<number, number>()
  const over = (b: HTMLElement) =>
    Math.min(
      1,
      ...[b, ...b.querySelectorAll<HTMLElement>("*")].map(c =>
        c.scrollWidth > c.clientWidth + 1 ? c.clientWidth / c.scrollWidth : 1,
      ),
    )
  for (const [i, b] of blockElements(el).entries()) {
    const z = over(b)
    if (z >= 1) continue
    b.style.zoom = String(z)
    const again = over(b)
    zooms.set(i, z * again)
  }
  return zooms
}

// ページの原文を読んだ物: ブックとページごとに、最後に読んだ原文と一緒に 1 つだけ覚え、同じ原文なら読み直さない（測るビューと、
// ページの印刷区画の数だけある印刷区画のビューで、同じ物を使い回すため。base の useMarkdownDocument はビューごとに読む）。
// 印刷するページの分だけ覚え、消さない
const parsedPages = new Map<string, { text: string; document: MarkdownDocument }>()
function documentOf(page: string, text: string): MarkdownDocument {
  const key = page
  const was = parsedPages.get(key)
  if (was?.text === text) return was.document
  const document = parseMarkdown(text)
  parsedPages.set(key, { text, document })
  return document
}

// 文書を描いた article el の中で、ブロックを測る（いちばん外のブロックは data-markdown-block の印の順に文書のブロックに当たり、脚注は最後に 1 つ）。
// 位置は article の中身の上端（上の余白 top の下）から。行の途中で切ってよい所は、表は行の下端、ほかは字の行の下端（Range の行の四角）
// 描いた所が縮めて見せる所（サンプルの縮図など）でも、紙の上の長さで測る（見えている四角を縮めの倍率で割る）
function measureBlocks(el: HTMLElement, document: MarkdownDocument, top: number, end: number): MeasuredBlock[] {
  const scale = scaleOf(el)
  const base = el.getBoundingClientRect().top / scale + top
  const at = (b: HTMLElement) => b.getBoundingClientRect().top / scale - base
  // 字の行と中の要素の箱（表の行・セル・画像など）の四角から、どれにもまたがれていない下端（base の lineBreaks）
  const breaksOf = (b: HTMLElement, bottom: number): number[] => {
    const range = window.document.createRange()
    range.selectNodeContents(b)
    const rects = [...range.getClientRects()].map(r => ({ top: r.top / scale - base, bottom: r.bottom / scale - base }))
    return lineBreaks(rects, bottom)
  }
  const blocks: MeasuredBlock[] = blockElements(el).map((b, i) => {
    const y = at(b)
    const bottom = y + b.getBoundingClientRect().height / scale
    const block = document.blocks[i]
    const kind = block?.kind === "heading" ? "heading" : block && isImageBlock(block) ? "image" : "other"
    return {
      top: y,
      bottom,
      kind,
      breaks: kind === "other" ? breaksOf(b, bottom) : [],
      from: document.blocks[i]?.range.start ?? end,
    }
  })
  const notes = el.querySelector<HTMLElement>("[data-markdown-document] > section")
  if (notes) {
    const y = at(notes)
    const bottom = y + notes.getBoundingClientRect().height / scale
    blocks.push({ top: y, bottom, kind: "other", breaks: breaksOf(notes, bottom), from: end })
  }
  return blocks
}

// 要素 el が見えている大きさと、紙の上の大きさの比（外で縮めて見せていなければ 1）
const scaleOf = (el: HTMLElement): number => el.getBoundingClientRect().width / el.offsetWidth || 1

const SHRINK_ROUNDS = 5 // 画像を縮めて測り直す回数の上限（縮めた画像は次には入るので、たいてい 1・2 回で済む）

export const MarkdownMeasure = memo(function MarkdownMeasure({ page, paper, report }: PrintMeasureProps) {
  const text = pageText(page)
  const document = useMemo(() => documentOf(page.id, text), [page.id, text])
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  const ref = useRef<HTMLElement>(null)
  const latest = useRef(report)
  latest.current = report
  // biome-ignore lint/correctness/useExhaustiveDependencies: 段落の中の改行の設定が替わると、行の数が変わるので測り直す（設定は CSS が受け、ここでは読まない）
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const style = getComputedStyle(el)
      const top = Number.parseFloat(style.paddingTop) || 0
      const bottom = Number.parseFloat(style.paddingBottom) || 0
      // 幅に入らないブロックを縮めてから、切っては画像を縮めて測り直す
      applyShrinks(el, new Map(), new Map())
      const zooms = wideZooms(el)
      const shrinks = new Map<number, number>()
      applyShrinks(el, zooms, shrinks)
      let cut = cutSheets(measureBlocks(el, document, top, text.length), paper.h - top - bottom)
      for (let round = 0; round < SHRINK_ROUNDS && cut.shrinks.length > 0; round++) {
        // 縮めるのはブロックの高さなので、画像の高さには、ブロックと画像の高さの差（字の行の隙間）を引いて直す
        for (const s of cut.shrinks) {
          const b = blockElements(el)[s.block]
          const img = b?.querySelector("img")
          const gap =
            b && img ? (b.getBoundingClientRect().height - img.getBoundingClientRect().height) / scaleOf(el) : 0
          shrinks.set(s.block, Math.max(1, s.height - gap))
        }
        applyShrinks(el, zooms, shrinks)
        cut = cutSheets(measureBlocks(el, document, top, text.length), paper.h - top - bottom)
      }
      const placed = measureBlocks(el, document, top, text.length).map(b => [b.top, b.bottom] as const)
      const data: MarkdownMeasured = { cuts: cut.cuts, top, blocks: placed, shrinks: [...shrinks], zooms: [...zooms] }
      latest.current({ rows: cut.cuts.length, data })
    }
    measure()
    // テーマや字体の読み込みで描いた文書の大きさが変わったら、測り直す
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [document, softBreak, text.length, paper.h])
  return (
    <article ref={ref} className={`${styles.document} ${styles.printed}`} style={{ width: paper.w }}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </article>
  )
})

export function MarkdownSheet({ page, row, paper, measured }: PrintSheetProps) {
  const text = pageText(page)
  const document = useMemo(() => documentOf(page.id, text), [page.id, text])
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id)) // 測ったときと同じ設定で描く
  const data = measured === NOT_MEASURED ? undefined : (measured as MarkdownMeasured)
  const cut = data?.cuts[row]
  // この印刷区画に掛かるブロックだけ（脚注は文書の最後のブロックの次に数える）
  const shown = useMemo(() => {
    if (!data || !cut) return null
    const on = data.blocks.flatMap(([top, bottom], i) => (bottom > cut.start && top < cut.end ? [i] : []))
    const first = on[0]
    if (first === undefined) return null
    const last = on[on.length - 1] as number
    const part: MarkdownDocument = {
      blocks: document.blocks.slice(first, last + 1),
      footnotes: last >= document.blocks.length ? document.footnotes : [],
    }
    return { first, part, top: (data.blocks[first] as readonly [number, number])[0] }
  }, [data, cut, document])
  // 測ったときと同じ縮めをかける（でないと、切った所と描いた位置がずれる）
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (ref.current && data && shown) applyShrinks(ref.current, new Map(data.zooms), new Map(data.shrinks), shown.first)
  }, [data, shown])
  if (!data || !cut || !shown) return null
  // 印刷区画 row の所: 上の余白の下から、切った所の高さだけを見せ、その中に、掛かるブロックを測った位置（切った所の上端から）に描く
  return (
    <div
      className={styles.sheetClip}
      data-markdown-from={cut.from}
      style={{ top: row * paper.h + data.top, width: paper.w, height: cut.end - cut.start }}
    >
      <article
        ref={ref}
        className={`${styles.document} ${styles.printed} ${styles.part}`}
        style={{ width: paper.w, top: shown.top - cut.start }}
      >
        <MarkdownDocumentView document={shown.part} softBreak={softBreak} />
      </article>
    </div>
  )
}
