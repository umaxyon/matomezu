// 用語の道具のレイヤー: 開いた所の今の道具が用語の道具の間だけ、開いた所（ステージのビューか、道具を使うスクリーン）と、その中の知らせた iframe の文書の字のうち、
// そのプロジェクトの用語集の用語に点線を引き（CSS Custom Highlight API）、点線の字を押すと、用語・分類・意味の吹き出しを出す。
// 点線を引くのは物の字で、操作の字（ボタン・メニュー・書いている入力・スタンドのレイヤーの中）には引かない。字が変われば引き直す。
// 点線の字の上で押したのは中の物より先に（capture で）受け、中の物は押されない。ほかの所を押したのは受けず、中の物がいつもどおり受ける
// （ページのビューは、ずらさず置かない道具の間は選ぶので、選択の道具と同じに動く）
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { NO_BOOK } from "../../../../plugin-api"
import { useBackyardEntry, useCoreCatalog, useRecordReader } from "../../../../plugin-api/ui"
import {
  Bubble,
  type BubbleAt,
  inStandLayer,
  NO_TOOL_PLACE,
  onToolView,
  pressesControl,
  screenRect,
  useHighlightRanges,
  useToolPlace,
  WhileTool,
} from "../../../base/ui"
import { NO_CATEGORY, type Term, termsOf } from "../glossary"
import { type TermFinder, termFinderOf } from "../term-spots"
import { projectAt, TERM_TOOL, TERM_TOOL_READS } from "../term-tool"
import { MeaningText } from "./MeaningText"
import styles from "./TermToolLayer.module.css"
import { useGlossaryOf } from "./use-glossary"

// 点線の名前（::highlight() の色は TermToolLayer.module.css）
const TERM_HIGHLIGHT = "matomezu-term"

// 点線を引かない字の所（スタンドのレイヤーの中と、操作の字と、吹き出しの中）
const NOT_TEXT_OF_THINGS = [
  "button",
  "[role=button]",
  "[role=menu]",
  "[role=menuitem]",
  "[role=toolbar]",
  "input",
  "textarea",
  "select",
  "[contenteditable]:not([contenteditable=false])",
  "script",
  "style",
  "[data-term-bubble]",
].join(", ")

// 点線の字の上でも受けない所（スタンドのレイヤーの中と、操作と、入力と、吹き出しの中）
const passesThrough = (el: Element): boolean =>
  inStandLayer(el) || pressesControl(el) || el.closest("input, textarea, select, [data-term-bubble]") !== null

// 左ボタンで押したのと、その続き
const PRESSES = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const

export function TermToolLayer() {
  return (
    <WhileTool tool={TERM_TOOL.id}>
      <ProjectOfPlace />
    </WhileTool>
  )
}

// 開いた所のプロジェクトを引く（分からなければ何もしない。道具は使えないので、ふつうは来ない）
function ProjectOfPlace() {
  const place = useToolPlace()
  const book = place !== NO_TOOL_PLACE && place.in === "stage" && place.book !== NO_BOOK ? { id: place.book } : NO_BOOK
  const entry = useBackyardEntry(book)
  const read = useRecordReader(TERM_TOOL_READS)
  const catalog = useCoreCatalog()
  const project = place !== NO_TOOL_PLACE ? projectAt(catalog, () => entry, read, place) : undefined
  return project === undefined ? null : <TermSpots project={project} />
}

// 当たり 1 つ: 字の Range と用語
interface Spot {
  range: Range
  term: Term
}

// 用語の吹き出し: 出す所と用語
interface Opened {
  at: BubbleAt
  term: Term
}

function TermSpots({ project }: { project: string }) {
  const glossary = useGlossaryOf(project)
  const finder = useMemo(() => termFinderOf(glossary ? termsOf(glossary) : []), [glossary])
  const marker = useRef<HTMLSpanElement>(null)
  const [spots, setSpots] = useState<readonly Spot[]>([])
  const spotsNow = useRef(spots)
  spotsNow.current = spots
  const [opened, setOpened] = useState<Opened | null>(null)
  useHighlightRanges(
    TERM_HIGHLIGHT,
    useMemo(() => spots.map(s => s.range), [spots]),
  )
  useEffect(() => {
    const inside = marker.current
    const held = styles.held
    if (!inside || !held) return
    // 字を見る所（ビューと、その中の iframe の文書。onToolView が listen に渡す）
    const roots = new Set<Element | Document>()
    let frame = 0
    const scan = () => {
      frame = 0
      // iframe の文書は body の中だけ（head の title などは見えない字）
      setSpots(
        [...roots].flatMap(root =>
          spotsIn(root.nodeType === Node.DOCUMENT_NODE ? ((root as Document).body ?? root) : root, finder),
        ),
      )
    }
    const later = () => {
      if (frame === 0) frame = requestAnimationFrame(scan)
    }
    const watching = { childList: true, subtree: true, characterData: true }
    const observer = new MutationObserver(later)
    // 点線の字の上で押し始めた当たり（次に押し始めるまで。その押しの続きとダブルクリックも受ける）
    let pressed: Spot | null = null
    const onPress = (e: Event) => {
      if ("button" in e && (e as MouseEvent).button !== 0) return
      const el = elementAt(e.target)
      if (el === undefined || passesThrough(el)) return
      if (e.type === "pointerdown") {
        const m = e as MouseEvent
        pressed =
          spotsNow.current.find(s => s.range.startContainer.ownerDocument === el.ownerDocument && hits(s.range, m)) ??
          null
        if (!pressed) setOpened(null)
      }
      if (!pressed) return
      e.stopPropagation()
      if (e.type === "pointerdown" || e.type === "mousedown") e.preventDefault() // 文字を選び始めない
      if (e.type !== "click") return
      const box = screenRect(pressed.range)
      setOpened({ at: { x: box.left, y: box.top + box.height, above: box.top }, term: pressed.term })
    }
    const listen = (at: Element | Document) => {
      for (const type of PRESSES) at.addEventListener(type, onPress, true)
      roots.add(at)
      observer.observe(at, watching)
      later()
      return () => {
        for (const type of PRESSES) at.removeEventListener(type, onPress, true)
        roots.delete(at)
        later()
      }
    }
    const unlisten = onToolView(inside, held, listen)
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      observer.disconnect()
      unlisten()
    }
  }, [finder])
  const close = useCallback(() => setOpened(null), [])
  return (
    <>
      <span ref={marker} hidden />
      {opened && (
        <div data-term-bubble="">
          <Bubble at={opened.at} onClose={close} role="dialog" label={opened.term.term}>
            <div className={styles.card}>
              <div className={styles.term}>{opened.term.term}</div>
              {opened.term.category !== NO_CATEGORY && <div className={styles.category}>{opened.term.category}</div>}
              <div className={styles.meaning}>
                <MeaningText text={opened.term.meaning} />
              </div>
            </div>
          </Bubble>
        </div>
      )}
    </>
  )
}

// 字をつないで当てる、文の中の要素（太字・リンクなど。ほかの要素の境目では切る）
const INLINE = new Set([
  "A",
  "ABBR",
  "B",
  "BDI",
  "BDO",
  "CITE",
  "CODE",
  "DATA",
  "DEL",
  "DFN",
  "EM",
  "FONT",
  "I",
  "INS",
  "KBD",
  "MARK",
  "Q",
  "RUBY",
  "RB",
  "S",
  "SAMP",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "U",
  "VAR",
])

// 字のノード node を含む、文のまとまり（文の中の要素でない、いちばん近い祖先）
function blockOf(node: Node): Node | null {
  let at = node.parentElement
  while (at && INLINE.has(at.tagName)) at = at.parentElement
  return at
}

// 根 root（ビューか iframe の文書の body）の中の物の字の、用語の当たり。
// 同じ文のまとまりの中で続く字のノードは、つないで当てる（「**用語**集」のように太字やリンクで分かれた語にも引く）
function spotsIn(root: Element | Document, finder: TermFinder): Spot[] {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: node =>
      node.nodeType === Node.ELEMENT_NODE &&
      (inStandLayer(node as Element) || (node as Element).matches(NOT_TEXT_OF_THINGS))
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  const spots: Spot[] = []
  // つないでいる字のノードと、つないだ字の中の初めの位置
  let run: { node: Text; from: number }[] = []
  let text = ""
  let block: Node | null = null
  const flush = () => {
    if (text.trim() !== "")
      for (const found of finder(text)) {
        const range = doc.createRange()
        const [start, startAt] = placeOf(run, found.start, false)
        const [end, endAt] = placeOf(run, found.end, true)
        range.setStart(start, startAt)
        range.setEnd(end, endAt)
        spots.push({ range, term: found.term })
      }
    run = []
    text = ""
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      // 文の中の要素のほか（段落・表のマス・改行など）は境目
      if (!INLINE.has((node as Element).tagName)) flush()
      continue
    }
    const here = blockOf(node)
    if (here !== block) {
      flush()
      block = here
    }
    run.push({ node: node as Text, from: text.length })
    text += node.nodeValue ?? ""
  }
  flush()
  return spots
}

// つないだ字の位置 at の、字のノードとその中の位置（end なら、ノードの終わりに当たる位置は次のノードの初めでなく前のノードの終わり）
function placeOf(run: readonly { node: Text; from: number }[], at: number, end: boolean): [Text, number] {
  let k = run.length - 1
  while (k > 0 && (end ? (run[k]?.from ?? 0) >= at : (run[k]?.from ?? 0) > at)) k--
  const piece = run[k] as { node: Text; from: number }
  return [piece.node, at - piece.from]
}

// イベントの target を含む要素（字のノードなら親。iframe の中の物は別の窓の物なので、instanceof では見分けない）
function elementAt(target: EventTarget | null): Element | undefined {
  const node = target as Node | null
  if (node?.nodeType === Node.ELEMENT_NODE) return node as Element
  return node?.parentElement ?? undefined
}

// 押した点 e（その文書の窓の位置）が、Range の字の上か
const hits = (range: Range, e: MouseEvent): boolean =>
  [...range.getClientRects()].some(
    r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom,
  )
