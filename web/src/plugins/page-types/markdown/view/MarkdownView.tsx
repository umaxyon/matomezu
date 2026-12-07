// マークダウンのビュー（プレゼンテーション markdown）: プレゼンテーションのビューのレイヤー（book-content）が描く。ステージに紙は無く、ステージいっぱいにペインを並べ、ペインの中をふつうにスクロールする。
// 並べ方はステージごとの画面の状態（panes.ts。画面の場所に入れ、読み直しても戻す）: 左右か上下に 2 つ並べるか、1 つだけ見せる。いつも出る上の行の左端に、並べ方の 4 つのボタン（ソースだけ・左右・上下・
// プレビューだけ。コマンド）を並べ（選んでいなければ、ページを開いたとき本文があればプレビューだけ、空なら左右）、並べている間は、ペインごとに上辺にペインの名前の見出し（ページタブのような見た目）を出す。
// 見出しを掴んでもう片方のペインの上で離すと、2 つのペインを入れ替える（usePaneSwap）。境目は掴んで動かせ、ダブルクリックで真ん中に戻る（base の SplitHandle）。
// 入れ替えても要素の並びは変えず、CSS の order で見せる順を変える（ソースのペインのテキストFormのフォーカス・入力の途中・スクロールの位置を保つ）。
// 上の行・見出し・プレビューのペインの右クリックで、メニュー（pane-context。並べ方の 4 つのコマンドと、ページの設定・ブックの設定など）を開く。ソースのペインでは、文字の右クリックのままにする。
// ソースのペインでは原文を書ける（SourcePane.tsx）。描いた文書は、ページの原文を読んで（base の parseMarkdown）、段落の中の改行 1 つを利用者の設定の項目のとおりに見せ（soft-break.ts）、ページの紙の幅で、枠を付けずに紙の色の面に描き、下へいくらでも伸びる。
// 原文を読み直すのは、書くのを待たせないよう、画面とは別の処理の流れで読む（base の useMarkdownDocument）。両方のペインを並べている間は、ソースのペインをスクロールすると、描いた文書のペインがブロックごとに付いて行く（scroll-sync.ts。逆へは付いて行かない）。
// 描いた文書のペインは、スクロールする所（base の useScrollSurface）を知らせ、文書をその倍率で描く（ペインが紙より狭いときに縮めて収めた見え方を倍率 1 とする）。
// ミニマップと拡大縮小は、描いた文書のペインを見せている間だけ出て、描いた文書にだけ効く（ソースのペインには倍率を当てない）。ミニマップの絵は、描いた文書のブロックを測って置く（base の useDrawnMinimap）
import {
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { type ItemPage, NO_PAGE, NO_STAGE, NOTHING_OPENED } from "../../../../plugin-api"
import {
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useMessages,
  usePluginState,
  useSetPluginState,
  useShownPage,
  useStage,
  useUiCatalog,
  useUserSetting,
} from "../../../../plugin-api/ui"
import { type MarkdownDocument, type MinimapMark, paperSize, SOFT_BREAK, softBreakOf } from "../../../base"
import {
  blockMinimapMarks,
  DragGhost,
  MarkdownDocumentView,
  NO_SPAN,
  renderedRanges,
  renderedSpan,
  SEARCH_CURRENT_HIGHLIGHT,
  SEARCH_HIGHLIGHT,
  SplitHandle,
  useAnchorTextRef,
  useDrawnMinimap,
  useHighlightRanges,
  useMarkdownRead,
  useScrollSurface,
  useSearchHits,
} from "../../../base/ui"
import { PANE_LAYOUT_COMMANDS } from "../commands"
import { kit } from "../kit"
import { MARKDOWN_DRAWN, PANE_CONTEXT } from "../markdown"
import {
  chosenWith,
  EVEN_PANE_SHARE,
  openingFor,
  PANE_LAYOUT_STATE,
  PANE_OPENING_STATE,
  PANES,
  type Pane,
  type PaneLayout,
  paneInputOf,
  paneLayoutOf,
  shareAt,
  shownPanes,
  splitOf,
  swapPanes,
} from "../panes"
import { type PageScroll, positionOf, remember, SCROLL_STATE, type Scrolls } from "../scroll-memory"
import { followScroll, type PaneMarks } from "../scroll-sync"
import styles from "./MarkdownView.module.css"
import { SourcePane } from "./SourcePane"
import { scrollToRange } from "./search-ranges"
import { usePaneSwap } from "./usePaneSwap"

const TITLES = { source: "Source", rendered: "Preview" } as const

// 描いているページがあるときだけ描く（outermost は、ステージで開いているステージエントリの id。ブックか、ブックの外のページ）
export function MarkdownView() {
  const page = useShownPage()
  const stage = useStage()
  const opened = stage === NO_STAGE ? NOTHING_OPENED : stage.opened
  return page !== NO_PAGE && opened !== NOTHING_OPENED ? (
    <MarkdownPage page={page} outermost={opened.outermost.id} />
  ) : null
}

function MarkdownPage({ page, outermost }: { page: ItemPage; outermost: string }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const shownPage = paneInputOf(page)
  const chosen = usePluginState(kit, PANE_LAYOUT_STATE)
  const opening = usePluginState(kit, PANE_OPENING_STATE)
  const layout = paneLayoutOf(chosen, opening, shownPage)
  const setChosen = useSetPluginState(kit, PANE_LAYOUT_STATE)
  const setOpening = useSetPluginState(kit, PANE_OPENING_STATE)
  // 入れ替えるときだけ first を書き、境目を動かすだけなら入れ替えていないまま
  const setLayout = (patch: Partial<PaneLayout>) => setChosen(chosenWith(chosen, layout, patch))
  const swap = usePaneSwap(() => setLayout({ first: swapPanes(layout).first }))
  const openMenu = useContextMenu(PANE_CONTEXT)
  const panes = useRef<HTMLDivElement>(null)
  const source = useRef<HTMLDivElement>(null)
  const rendered = useRef<HTMLDivElement>(null)
  const text = "text" in page && typeof page.text === "string" ? page.text : ""
  const read = useMarkdownRead(text, page.id)
  const document = read.document
  // ページを開いたとき（替えたとき）に決めた並べ方を書く（本文を打っても決め直さない）
  const openedId = shownPage.id
  const openedText = shownPage.text
  // biome-ignore lint/correctness/useExhaustiveDependencies: 本文は開いたとき（ページが替わったとき）だけ読む
  useEffect(() => {
    const next = openingFor(opening, { id: openedId, text: openedText })
    if (next) setOpening(next)
  }, [openedId])
  const scrolls = usePluginState(kit, SCROLL_STATE)
  const setScrolls = useSetPluginState(kit, SCROLL_STATE)
  const width = paperSize(catalog, page).w
  // 描いた文書のペインの今の倍率（そのペインのスクロールする所が測る。base の useScrollSurface の zoomNow）
  const renderedZoom = useRef<() => number>(() => 1)
  const memory = useScrollMemory(
    page.id,
    scrolls,
    next => setScrolls(next),
    source,
    rendered,
    () => renderedZoom.current(),
  )
  // ソースのペインのスクロールに、描いた文書のペインを付いて行かせる（片方だけ見せている間は、描いた文書のペインが無い）
  const follow = () => {
    const [from, to] = [source.current, rendered.current]
    memory.moved("source")
    if (!from || !to || memory.restoring()) return
    // ソースの目印は原文の中の始まりの位置を持ち、描いた文書の目印は並びの順に文書のブロックに当たる
    const written = marksOf(from, mark => Number(mark.getAttribute("data-markdown-block")))
    const drawn = marksOf(to, (_, i) => document.blocks[i]?.range.start ?? -1)
    to.scrollTop = followScroll(written, drawn, from.scrollTop)
  }
  const split = splitOf(layout.mode)
  const shown = shownPanes(layout)
  const menu = (e: MouseEvent) => openMenu(e, {})
  const drag = swap.drag
  return (
    <div className={styles.markdown} data-split={split}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける */}
      <div className={styles.bar} onContextMenu={menu}>
        <LayoutButtons />
      </div>
      <div ref={panes} className={styles.panes}>
        {PANES.filter(pane => shown.includes(pane)).map(pane => {
          const at = shown.indexOf(pane)
          const grow = split === "none" ? 1 : at === 0 ? layout.share : 1 - layout.share
          return (
            <section
              key={pane}
              ref={swap.section(pane)}
              className={styles.pane}
              data-pane={pane}
              data-drop={drag !== null && drag.pane !== pane && drag.over}
              aria-label={t(TITLES[pane])}
              style={{ order: at * 2, flexGrow: grow }}
            >
              {split !== "none" && (
                // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
                <div className={styles.heading} onContextMenu={menu}>
                  <span className={styles.tab} data-carried={drag?.pane === pane} {...swap.handlers(pane)}>
                    {t(TITLES[pane])}
                  </span>
                </div>
              )}
              {pane === "source" ? (
                <SourcePane
                  key={page.id}
                  outermost={outermost}
                  page={page.id}
                  text={text}
                  document={document}
                  scrollRef={source}
                  onScroll={follow}
                />
              ) : (
                <Rendered
                  page={page.id}
                  document={document}
                  drawn={read.text}
                  width={width}
                  scrollRef={rendered}
                  zoomNow={renderedZoom}
                  onScroll={() => memory.moved("rendered")}
                  followHit={!shown.includes("source")}
                  onContextMenu={menu}
                />
              )}
            </section>
          )
        })}
        {split !== "none" && (
          <SplitHandle
            direction={split}
            frame={panes}
            onMove={(at, length) => setLayout({ share: shareAt(at, length, layout.share) })}
            onReset={() => setLayout({ share: EVEN_PANE_SHARE })}
            className={styles.splitter}
            data-pane-splitter
          />
        )}
      </div>
      {drag && (
        <DragGhost x={drag.x} y={drag.y} grab={drag.grab.x}>
          {t(TITLES[drag.pane])}
        </DragGhost>
      )}
    </div>
  )
}

// 描いた文書のペインの中身: 紙の幅で、スクロールする所の倍率で描く。
// 縮めても紙の色がペインの下まで届くよう、縮める前の高さを倍率で割って伸ばす。スクロールする所に知らせる中身の高さは、伸ばす前の文書の高さ
// 検索の当たりを光らせる（今の当たりは濃く）。ソースのペインを見せていなければ、今の当たりが見えるようにスクロールする（見せていれば、ソースのペインに付いて行く）
function Rendered({
  page,
  document,
  drawn,
  width,
  scrollRef: ref,
  zoomNow,
  onScroll,
  followHit,
  onContextMenu,
}: {
  page: string
  document: MarkdownDocument
  drawn: string
  width: number
  scrollRef: RefObject<HTMLDivElement | null>
  zoomNow: RefObject<() => number>
  onScroll: () => void
  followHit: boolean
  onContextMenu: (e: MouseEvent) => void
}) {
  const search = useSearchHits(page)
  const [lit, setLit] = useState<{ all: Range[]; current: Range[] }>({ all: [], current: [] })
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return setLit({ all: [], current: [] })
    const current = search.current === "none" ? [] : renderedRanges(root, document.blocks, [search.current])
    setLit({ all: renderedRanges(root, document.blocks, search.hits), current })
  }, [search, document, ref])
  // 描いた文書の字を、原文の text の字のアンカーにする（鳥の道具で字を選び、スタンドはその字のそばに立つ。drawn は描いた文書を読んだ原文）
  const textAnchor = useMemo(
    () => ({
      text: drawn,
      stands: "always" as const,
      rangesOf: (span: { start: number; end: number }) =>
        ref.current ? renderedRanges(ref.current, document.blocks, [span]) : [],
      spanOf: (range: Range) => {
        const at = ref.current ? renderedSpan(ref.current, document.blocks, range) : "none"
        return at === "none" ? NO_SPAN : { field: "text", ...at }
      },
    }),
    [document, drawn, ref],
  )
  const anchorRef = useAnchorTextRef("text", textAnchor)
  useHighlightRanges(SEARCH_HIGHLIGHT, lit.all)
  useHighlightRanges(SEARCH_CURRENT_HIGHLIGHT, lit.current)
  const currentAt = search.current === "none" ? "none" : `${search.current.start}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 今の当たりが替わったときだけスクロールする（光らせ直しでは動かさない）
  useEffect(() => {
    if (followHit) scrollToRange(ref.current, lit.current[0])
  }, [currentAt, lit.current.length > 0, followHit])
  const [height, setHeight] = useState(0)
  const surface = useScrollSurface({ w: width, h: height })
  zoomNow.current = surface.zoomNow
  const toScroll = surface.scroll
  const scrollRef = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el
      anchorRef(el)
      toScroll(el)
    },
    [ref, anchorRef, toScroll],
  )
  // 描いた文書の高さを測り、ミニマップの絵（描いた文書のブロック。倍率を当てる前の中身の座標）を置く
  const article = useRef<HTMLElement | null>(null)
  const toContent = surface.content
  const contentRef = useCallback(
    (el: HTMLElement | null) => {
      article.current = el
      toContent(el)
    },
    [toContent],
  )
  const [marks, setMarks] = useState<readonly MinimapMark[]>([])
  const zoom = surface.zoom
  // biome-ignore lint/correctness/useExhaustiveDependencies: 文書・紙の幅・倍率が変わったら測り直す（文書の中の大きさの変わりは ResizeObserver が知らせる）
  useLayoutEffect(() => {
    const el = article.current
    const body = el?.firstElementChild
    if (!el || !body) return
    const measure = () => {
      const box = el.getBoundingClientRect()
      const scale = box.width > 0 ? box.width / width : 1
      const pad = Number.parseFloat(getComputedStyle(el).paddingBottom) || 0
      setHeight(Math.ceil((body.getBoundingClientRect().bottom - box.top) / scale + pad))
      setMarks(blockMinimapMarks(el, el, scale))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(body)
    return () => watch.disconnect()
  }, [document, width, zoom])
  useDrawnMinimap(MARKDOWN_DRAWN, page, marks)
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div
      ref={scrollRef}
      className={`${styles.scroll} ${styles.rendered}`}
      onScroll={onScroll}
      onContextMenu={onContextMenu}
    >
      <article ref={contentRef} className={styles.document} style={{ width, zoom, minHeight: `${100 / zoom}%` }}>
        <MarkdownDocumentView document={document} softBreak={softBreak} />
      </article>
    </div>
  )
}

// ページごとのスクロール位置の記憶（scroll-memory.ts）: ページを開いたとき（替えたとき）に覚えた位置へ戻し（覚えていなければ先頭）、スクロールしたら止まってから覚える。
// 描いた文書のペインの位置は、倍率を当てる前の中身の座標で覚える（renderedZoom はそのペインの今の倍率。倍率を変えてページを替えても、戻ったときにずれない）。
// 戻したことで起きるソースのスクロールには、描いた文書のペインを付いて行かせない（restoring。別々に覚えた位置を戻すため）。ページを替えるときは、前のページの位置を先に覚える
const SAVE_AFTER_MS = 300
function useScrollMemory(
  page: string,
  scrolls: Scrolls | undefined,
  save: (next: Scrolls) => void,
  source: RefObject<HTMLDivElement | null>,
  rendered: RefObject<HTMLDivElement | null>,
  renderedZoom: () => number,
) {
  const latest = useRef({ scrolls, save, renderedZoom })
  latest.current = { scrolls, save, renderedZoom }
  const pane = { source, rendered }
  const zoomOf = (name: Pane) => (name === "rendered" ? latest.current.renderedZoom() : 1)
  const moving = useRef<{ page: string; tops: PageScroll } | null>(null) // まだ覚えていない動き
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restoredByScroll = useRef(false) // 戻したことで起きるスクロールの知らせを待っている
  const flush = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const m = moving.current
    moving.current = null
    if (m) latest.current.save(remember(latest.current.scrolls, m.page, m.tops))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: ページが替わったときだけ戻す（フックの中身は ref で読む）
  useLayoutEffect(() => {
    for (const name of PANES) {
      const el = pane[name].current
      if (!el) continue
      const to = positionOf(latest.current.scrolls, page, name) * zoomOf(name)
      const before = el.scrollTop
      el.scrollTop = to
      if (name === "source" && el.scrollTop !== before) restoredByScroll.current = true
    }
    return flush
  }, [page])
  return {
    moved(name: Pane) {
      const el = pane[name].current
      if (!el) return
      moving.current = {
        page,
        tops: {
          ...(moving.current?.page === page ? moving.current.tops : {}),
          [name]: el.scrollTop / zoomOf(name),
        },
      }
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_AFTER_MS)
    },
    // 戻したことで起きたソースのスクロールか（1 回だけ true）
    restoring() {
      const was = restoredByScroll.current
      restoredByScroll.current = false
      return was
    },
  }
}

// スクロールするペイン el の、ブロックの目印（data-markdown-block）ごとの上端と、いちばん下までのスクロールの量（縮めた倍率も含めて、見えている位置で測る）。
// startOf は、目印（並びの i 番目）が当たるブロックの、原文の中の始まりの位置
function marksOf(el: HTMLElement, startOf: (mark: Element, i: number) => number): PaneMarks {
  const top = el.getBoundingClientRect().top - el.scrollTop
  const blocks = new Map<number, number>()
  for (const [i, mark] of [...el.querySelectorAll("[data-markdown-block]")].entries())
    blocks.set(startOf(mark, i), mark.getBoundingClientRect().top - top)
  return { blocks, end: el.scrollHeight - el.clientHeight }
}

// 上の行の右端の、並べ方の 4 つのボタン（今の並べ方のボタンは押した見た目）
function LayoutButtons() {
  const t = useMessages(kit)
  return (
    <div className={styles.layouts} role="toolbar" aria-label={t("Panes")}>
      {PANE_LAYOUT_COMMANDS.map(c => (
        <LayoutButton key={c.id} id={c.id} />
      ))}
    </div>
  )
}

function LayoutButton({ id }: { id: (typeof PANE_LAYOUT_COMMANDS)[number]["id"] }) {
  const t = useMessages(kit)
  const command = useCommand(id)
  const icon = useUiCatalog().commandIcons.get(id)
  const title = t(command.title)
  return (
    <button
      type="button"
      className={styles.layout}
      aria-label={title}
      title={title}
      aria-pressed={command.active}
      onClick={() => command.run()}
    >
      {icon ?? title}
    </button>
  )
}
