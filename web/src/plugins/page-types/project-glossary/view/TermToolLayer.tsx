// 用語の道具のレイヤー: 開いた所の今の道具が用語の道具の間だけ、開いた所（ステージのビューか、道具を使うスクリーン）と、その中の知らせた iframe の文書の字のうち、
// そのプロジェクトの用語集の用語に点線を引き（CSS Custom Highlight API）、点線の字を押すと、用語・分類・意味の吹き出しを出す。
// 点線を引くのは物の字で、操作の字（ボタン・メニュー・書いている入力・スタンドのレイヤーの中）には引かない。字が変われば引き直す。
// 押したのは中の物より先に（capture で）受け、中の物は押されない（ボタンなどの操作と、スタンドのレイヤーの中は、いつもどおり押せる）
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { NO_BOOK } from "../../../../plugin-api"
import { useBackyardEntry, useRecordReader } from "../../../../plugin-api/ui"
import {
  Bubble,
  type BubbleAt,
  NO_TOOL_PLACE,
  onStageIframes,
  onToolView,
  STAND_LAYER,
  screenRect,
  TOOL_VIEW,
  useHighlightRanges,
  useToolPlace,
  WhileTool,
} from "../../../base/ui"
import { NO_CATEGORY, type Term, termsOf } from "../glossary"
import { TICKET_SUBJECT } from "../proposal"
import { type TermFinder, termFinderOf } from "../term-spots"
import { projectAt, TERM_TOOL } from "../term-tool"
import { MeaningText } from "./MeaningText"
import styles from "./TermToolLayer.module.css"
import { useGlossaryOf } from "./use-glossary"

// 点線の名前（::highlight() の色は TermToolLayer.module.css）
const TERM_HIGHLIGHT = "matomezu-term"

// 点線を引かない字の所（操作の字と、吹き出しの中）
const NOT_TEXT_OF_THINGS = [
  STAND_LAYER,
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

// 押しても受けない所（操作と吹き出しの中）
const PASS_THROUGH = `${STAND_LAYER}, button, a[href], [role=toolbar], input, textarea, select, [data-term-bubble]`

// 左ボタンで押したのと、その続き
const PRESSES = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const

const READS = [TICKET_SUBJECT]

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
  const read = useRecordReader(READS)
  const project = place !== NO_TOOL_PLACE ? projectAt(() => entry, read, place) : undefined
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
    const view = marker.current?.closest(TOOL_VIEW)
    const held = styles.held
    if (!view || !held) return
    const docs = new Set<Document>()
    let frame = 0
    const scan = () => {
      frame = 0
      setSpots([...spotsIn(view, finder), ...[...docs].flatMap(doc => spotsIn(doc.body ?? doc, finder))])
    }
    const later = () => {
      if (frame === 0) frame = requestAnimationFrame(scan)
    }
    const watching = { childList: true, subtree: true, characterData: true }
    const observer = new MutationObserver(later)
    observer.observe(view, watching)
    const onPress = (e: Event) => {
      if ("button" in e && (e as MouseEvent).button !== 0) return
      const el = elementAt(e.target)
      if (el === undefined || el.closest(PASS_THROUGH)) return
      e.stopPropagation()
      if (e.type === "pointerdown" || e.type === "mousedown") e.preventDefault() // 文字を選び始めない
      if (e.type !== "click") return
      const m = e as MouseEvent
      const spot = spotsNow.current.find(
        s => s.range.startContainer.ownerDocument === el.ownerDocument && hits(s.range, m),
      )
      if (!spot) {
        setOpened(null)
        return
      }
      const box = screenRect(spot.range)
      setOpened({ at: { x: box.left, y: box.top + box.height, above: box.top }, term: spot.term })
    }
    const listen = (at: EventTarget) => {
      for (const type of PRESSES) at.addEventListener(type, onPress, true)
      return () => {
        for (const type of PRESSES) at.removeEventListener(type, onPress, true)
      }
    }
    const unlisten = onToolView(view, held, listen)
    const unlistenFrames = onStageIframes(view, doc => {
      docs.add(doc)
      observer.observe(doc, watching)
      later()
      return () => {
        docs.delete(doc)
        later()
      }
    })
    scan()
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      observer.disconnect()
      unlisten()
      unlistenFrames()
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

// 根 root の中の物の字の、用語の当たり
function spotsIn(root: Node, finder: TermFinder): Spot[] {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const spots: Spot[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ""
    if (text.trim() === "" || node.parentElement?.closest(NOT_TEXT_OF_THINGS)) continue
    for (const found of finder(text)) {
      const range = doc.createRange()
      range.setStart(node, found.start)
      range.setEnd(node, found.end)
      spots.push({ range, term: found.term })
    }
  }
  return spots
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
