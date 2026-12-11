// スクリーンアレンジメント「1 枚ずつ」（index.ts の ONE_SCREEN）と「上下に分ける」（split.ts の SPLIT_ROWS）のビュー。2 つのスロットに同じウィジェットを置くので、
// 見せ方を替えても描き直さない（中のスクリーンの状態は残る）。開いているスクリーンを全部重ねて描き、見えているスクリーンを出す。
// ブックスクリーン（ステージを並べるスクリーン）は動かさず、いちばん最近カレントにした 1 枚を下に敷く（閉じたときは、右へ滑り出て、後ろの物を出す）。ステージを並べないスクリーンは、その上に右から滑り込み、
// ブックスクリーンへ戻すときは右へ滑り出る（SLIDE_MS。動きを減らす設定では動かさない）。後ろに退いた物は消さずに隠し（中のステージ・倍率・選択などは残る）、操作も読み上げも受けない（inert）。
// ステージを並べないスクリーンどうしは、カレントにした順に重ねる（あとからカレントにした物が上）。あとから開いたスクリーンは右から滑り込み、閉じると右へ滑り出る（滑り出る間は描き続ける）。
// 上下に分けている間は、分けた並びのスクリーンを上から等分の高さで並べる。分け始めは、上の物が縮んでから、新しい物が下に滑り込む。押したスクリーンをカレントスクリーンにする。
// 窓が低く（SPLIT_MIN_HEIGHT 未満）なったら、カレントスクリーンだけを残して 1 枚ずつに戻す（ほかの並びの物は閉じる。利用者の操作でないので、ブラウザの履歴に積まない）。
// ブックスクリーンを入れた並び（「画面を分割」で下に書庫のスクリーンを出した物）は畳まず、低い間はカレントスクリーンだけを窓いっぱいに見せる。
// 並びに入れたブックスクリーンは上の行に描き、押せばカレントスクリーンにする。その間、並びに入っていないステージを並べないスクリーンは見せない。
// ステージを並べないスクリーンが出ている間の下の行は、スロット screen-footer に置いたウィジェットを並べる（置いた物が無ければ、下の行を描かない）

import { useEffect, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { bookScreenCurrent, type OpenedScreen, recentBookScreen } from "../../../core/window"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { Slot } from "../../../ui/Slot"
import { useLayout, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import footerRow from "../utils/FooterRow.module.css"
import { reducedMotion } from "../utils/reduced-motion"
import { BookScreenView } from "./BookScreenView"
import { PlainScreenView } from "./PlainScreenView"
import { recentPlainScreen } from "./recent-plain"
import styles from "./ScreensView.module.css"
import { SLIDE_MS } from "./slide"
import { SCREEN_FOOTER } from "./slots"
import { fitsOf, SCREEN_FLASH, SPLIT_ROWS, type SplitRow, withFits } from "./split"
import { splitIn, useTallEnough, wideIn } from "./useScreenSplit"

const NO_ROWS: readonly string[] = []

export function ScreensView() {
  // カレントスクリーンがブックスクリーンか（CSS が data-current で、どちらを見せるかを決める）
  const currentKind = useMatomezuState(s => bookScreenCurrent(s.window)) ? "book-screen" : "plain-screen"
  // 見せるブックスクリーン（いちばん最近カレントにした 1 枚）と、見せるステージを並べないスクリーン（同じく。無ければ none）
  const recentBook = useMatomezuState(s => recentBookScreen(s.window)?.id)
  const top = useMatomezuState(s => recentPlainScreen(s.window))
  const current = useMatomezuState(s => s.window.order[s.window.order.length - 1])
  const stageScreens = useMatomezuState(useShallow(s => s.window.screens.filter(x => x.stages).map(x => x.id)))
  // ステージを並べないスクリーン（描く順は開いた順のまま動かさない。押した物をカレントにして要素を動かすと、その押しが届かなくなる）と、
  // カレントにした順（重なり。あとからカレントにした物が上）
  const plainScreens = useMatomezuState(useShallow(s => s.window.screens.filter(x => !x.stages).map(x => x.id)))
  const layers = useMatomezuState(useShallow(s => s.window.order.filter(id => plainScreens.includes(id))))
  // 上下に分けた並び（分けていなければ空）。カレントスクリーンが並びに無い間は、分けて見せない
  const arranged = useMatomezuState(useShallow(s => splitIn(s.window)))
  // 並びに入れたブックスクリーン（ステージを分けて、下に書庫のスクリーンを出しているときなど）。居れば、それを上の行に描き、コントロールセンターの側は並びの行だけを出す。
  // 窓が低い間は、どの並びも畳まずに（下の行から開く先が、置かれた所で決まるように）、カレントスクリーンだけを窓いっぱいに見せる
  const tall = useTallEnough()
  const low = !tall && arranged.length > 0
  const split = low ? NO_ROWS : arranged
  const splitting = split.length > 0
  const splitBook = split.find(id => stageScreens.includes(id))
  const mixed = splitBook !== undefined
  const book = splitBook ?? recentBook
  const rowOf = (id: string): SplitRow | null =>
    splitting && split.includes(id) ? { index: split.indexOf(id), of: split.length } : null
  // 分け始めか（前に描いたときは分けていなかった。新しく入る物は、上の物が縮むのを待ってから滑り込む）
  const wasSplitting = useRef(splitting)
  const starting = splitting && !wasSplitting.current
  useEffect(() => {
    wasSplitting.current = splitting
  })
  useMarkFits(arranged.length > 0, low)
  const { makeScreenCurrent } = useStoreActions()
  // 下の行に置いたウィジェットがあるか（無ければ、下の行を描かない）
  const footer = (useLayout().slots[SCREEN_FOOTER]?.length ?? 0) > 0
  // 枠を一瞬光らせる頼み（useScreenSplit の showOf）
  const flash = usePluginState(kit, SCREEN_FLASH)
  // 最初に描いたときから開いていたスクリーンは、滑り込ませない
  const first = useRef<readonly string[] | null>(null)
  if (first.current === null) first.current = [...plainScreens, ...stageScreens]
  // ブックスクリーンを閉じたら、その間はコントロールセンターの側を滑らせずに出す（閉じた物が、上から右へ出ていく）
  const lastBooks = useRef(stageScreens)
  const [instant, setInstant] = useState(false)
  const bookClosed = lastBooks.current.some(id => !stageScreens.includes(id))
  if (bookClosed && !instant) setInstant(true)
  // 新しく開いたブックスクリーン（並びのブックスクリーンを閉じて、別のブックを窓いっぱいに開いたときも、閉じた物の上を滑り込む）
  const newBooks = stageScreens.filter(id => !lastBooks.current.includes(id))
  lastBooks.current = stageScreens
  useEffect(() => {
    if (!instant) return
    const timer = setTimeout(() => setInstant(false), reducedMotion() ? 0 : SLIDE_MS)
    return () => clearTimeout(timer)
  }, [instant])
  // 閉じられたスクリーンは、滑り出る間だけ、閉じたときの位置で描き続ける
  // （見えていなかった物は写さない。窓の上限で、見えていない物が閉じる）
  const last = useRef<{
    screens: readonly OpenedScreen[]
    rows: ReadonlyMap<string, SplitRow | null>
    shown: ReadonlySet<string>
  }>({
    screens: [],
    rows: new Map(),
    shown: new Set(),
  })
  const opened = useMatomezuState(useShallow(s => s.window.screens.filter(x => !x.stages)))
  const [leaving, setLeaving] = useState<readonly { screen: OpenedScreen; row: SplitRow | null }[]>([])
  const gone = last.current.screens.filter(
    s =>
      !s.stages &&
      last.current.shown.has(s.id) &&
      !opened.some(x => x.id === s.id) &&
      !leaving.some(l => l.screen.id === s.id),
  )
  if (gone.length > 0)
    setLeaving([...leaving, ...gone.map(screen => ({ screen, row: last.current.rows.get(screen.id) ?? null }))])
  last.current = {
    screens: opened,
    rows: new Map(plainScreens.map(id => [id, rowOf(id)])),
    shown: new Set(plainScreens.filter(id => rowOf(id) !== null || (!splitting && id === top?.id))),
  }
  // ブックスクリーンと並べていたステージを並べないスクリーンを閉じて、ブックスクリーンが窓いっぱいに戻るとき（unmixing）は、閉じた物が右へ出ていき終えるまで、
  // コントロールセンターの側を並べていたときの見せ方のまま残し（後ろのコントロールセンターを見せない）、ブックスクリーンも並びの行の位置と高さのまま残す。
  // 閉じた物がみな出ていき終えたら（leaving が空になったら）、ブックスクリーンが伸びる（出ていく物の動きの終わりを合図にし、重くてコマが遅れても順が崩れない）
  const lastMixed = useRef<string | undefined>(splitBook)
  const lastBookRows = useRef<ReadonlyMap<string, SplitRow | null>>(new Map())
  const [unmixing, setUnmixing] = useState<{ book: string; row: SplitRow | null } | undefined>(undefined)
  const wasMixed = lastMixed.current
  if (
    wasMixed !== undefined &&
    !mixed &&
    currentKind === "book-screen" &&
    recentBook === wasMixed &&
    gone.length > 0 &&
    unmixing?.book !== wasMixed
  )
    setUnmixing({ book: wasMixed, row: lastBookRows.current.get(wasMixed) ?? null })
  if (unmixing !== undefined && (mixed || recentBook !== unmixing.book)) setUnmixing(undefined)
  // みな出ていき終えたら、同じ描き直しで伸ばす（出ていき終えた物が消えたコマと、伸び始めるコマをそろえる）
  else if (unmixing !== undefined && leaving.length === 0) {
    setUnmixing(undefined)
    setInstant(true)
  }
  lastMixed.current = splitBook
  lastBookRows.current = new Map(stageScreens.map(id => [id, rowOf(id)]))
  const looksMixed = mixed || unmixing !== undefined
  // 窓いっぱいに見せるブックスクリーンが替わったら、新しく見せる物を、ほかのスクリーンの上に出す（over。その間、コントロールセンターの側は動かさずに残す）。
  // 並びの外から来た物は右から滑り込み、並びの中にいた物（下の行の □ で広げた）はその場から伸びる。閉じたスクリーンの後ろから出てきたときは、動かさない
  // （閉じたのと一緒に新しく開いた物は、閉じた物の上を滑り込む）。
  // 窓いっぱいだった物が並びに戻るとき（もう一度 □）と、もう開いていた物と上下に分かれたとき（最初から窓いっぱいの物の □）も、ほかの物の上で、その場から縮む
  const wholeBook = !mixed && currentKind === "book-screen" ? book : undefined
  const lastWhole = useRef(wholeBook)
  const lastSplit = useRef(split)
  // 並びのうち、窓いっぱいに広げている物（下の行の □）。戻すのは、前に描いたときに広げていた物だけ（「画面を分割」で並びに入った物は戻すのでない）
  const wide = useMatomezuState(s => wideIn(s.window))
  const lastWide = useRef(wide)
  // 前に描いたときのステージを並べないスクリーン（窓いっぱいだった物が、もう開いていた物と上下に分かれたら、その場から縮む）
  const lastPlain = useRef(plainScreens)
  const [over, setOver] = useState<{ id: string; slides: boolean } | undefined>(undefined)
  if (wholeBook !== lastWhole.current) {
    const was = lastWhole.current
    lastWhole.current = wholeBook
    if (
      wholeBook !== undefined &&
      (!bookClosed || newBooks.includes(wholeBook)) &&
      gone.length === 0 &&
      over?.id !== wholeBook
    )
      setOver({ id: wholeBook, slides: !lastSplit.current.includes(wholeBook) })
    else if (
      wholeBook === undefined &&
      was !== undefined &&
      (was === lastWide.current ||
        (!lastSplit.current.includes(was) && split.every(id => id === was || lastPlain.current.includes(id)))) &&
      split.includes(was) &&
      over?.id !== was
    ) {
      setOver({ id: was, slides: false })
      setInstant(true)
    }
  }
  lastSplit.current = split
  lastWide.current = wide
  lastPlain.current = plainScreens
  useEffect(() => {
    if (over === undefined) return
    // 滑り込み終えたら、残したコントロールセンターの側を、動かさずに消す
    const timer = setTimeout(
      () => {
        setOver(undefined)
        setInstant(true)
      },
      reducedMotion() ? 0 : SLIDE_MS,
    )
    return () => clearTimeout(timer)
  }, [over])
  // 閉じた物は、右へ出ていき終えたら描くのをやめる
  const left = (id: string) => setLeaving(now => now.filter(l => l.screen.id !== id))
  return (
    <>
      {stageScreens.map(id => {
        const row = unmixing?.book === id ? unmixing.row : rowOf(id)
        return (
          <BookScreenView
            key={id}
            screen={id}
            current={looksMixed ? "book-screen" : currentKind}
            shown={id === book || (mixed && row !== null)}
            row={row}
            footer={footer}
            currentInRow={row !== null && id === current}
            fresh={!first.current?.includes(id)}
            closing={instant && over === undefined}
            over={over?.id === id}
            slidesOver={over?.id === id && over.slides}
            inert={mixed ? row === null : currentKind !== "book-screen" || id !== book}
            onPress={() => {
              if (row !== null && id !== current) makeScreenCurrent(id)
            }}
          />
        )
      })}
      <section
        className={styles.center}
        data-current={looksMixed ? "plain-screen" : currentKind}
        data-mixed={looksMixed}
        data-instant={instant}
        data-held={over !== undefined}
        inert={!looksMixed && currentKind !== "plain-screen"}
      >
        <div className={styles.body}>
          {plainScreens.map(id => {
            const row = rowOf(id)
            const shown = row !== null || (!splitting && id === top?.id)
            return (
              <PlainScreenView
                key={id}
                screen={id}
                top={id === top?.id}
                shown={shown}
                row={row}
                slides={!first.current?.includes(id)}
                layer={layers.indexOf(id) + (row === null ? 0 : layers.length)}
                flash={flash !== NO_STATE && flash.screen === id ? flash.n : 0}
                late={starting && row !== null && id === current}
                onPress={() => {
                  if (row !== null && id !== current) makeScreenCurrent(id)
                }}
              />
            )
          })}
          {leaving.map(l => (
            <PlainScreenView
              key={l.screen.id}
              screen={l.screen.id}
              closed={l.screen}
              top={false}
              shown={false}
              row={l.row}
              layer={layers.length * 2}
              flash={0}
              slides
              late={false}
              onLeft={() => left(l.screen.id)}
            />
          ))}
        </div>
        {footer && (
          <footer className={`${footerRow.row} ${styles.footer}`}>
            <Slot name={SCREEN_FOOTER} props={{}} />
          </footer>
        )}
      </section>
    </>
  )
}

// 上下に分けた並びの値に、低くてカレントスクリーンだけを見せているか（fits）を書く（スクリーンアレンジメントが答える見えているスクリーンを、描いている物に合わせる。
// 利用者の操作でないので、ブラウザの履歴に積まない）
function useMarkFits(split: boolean, low: boolean) {
  const actions = useStoreActions()
  const read = useReadState()
  useEffect(() => {
    if (!split) return
    const win = read().window
    const fits = low ? "current" : "split"
    if (fitsOf(win.arrangementValue) === fits) return
    actions.replaceHistory()
    actions.setScreenArrangement(SPLIT_ROWS.id, withFits(win.arrangementValue, fits))
  }, [split, low, actions, read])
}
