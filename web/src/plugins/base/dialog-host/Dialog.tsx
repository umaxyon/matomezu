// ダイアログ: 描いている間、画面の上に出し、ほかの操作を止める。Esc か外側を押すと閉じる（onClose）。
// headless なら見出しの行を描かない（title は読み上げの名前にだけ使う）。aside は見出しのすぐ右に置く物、actions は見出しの行の右に並べる物（ボタンなど。何を置くかは使う側が決める）。開くと、中身の最初の入力Form（選択肢のボタンは除く）に焦点を当てる。
// 開いたときの上辺の位置を保ち、中身が増えたり減ったりしても下へ伸び縮みする（画面の下に入らなければ、入るだけ上へずらす）。
// height を渡すと、ダイアログの高さをその高さ（画面に収まらなければ画面の高さ）に決め、中身が増えても大きさを変えない（入らない分は中身だけスクロール。見出しの行は動かない）。
// large なら、幅も高さも窓の 90% に決める（大きな絵の上で操作するダイアログ。width・height より先）。
// store の holdDialog で受け持つ物がある間は、Esc でも外側でも閉じない。
// 決める・閉じるキー（既定は Enter・Escape）はキーバインドが受け、決めるように頼まれたら（store の dialog.submitted）中身の form を送る。
// docked なら、窓の右の端に寄せて後ろを暗くせず、ほかの操作を止めない（ダイアログを見ながら図を動かせるように）。
// ダイアログに結んだビュー（dialogViews）の中だけで描く（外で描くと E137。スクリーンやコンテンツエリアの中に重ねるのは AreaModal）
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef } from "react"
import { NO_CONTENT } from "../../../core/annotation"
import { fail } from "../../../core/errors"
import { NO_STAGE } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import { dialogToolAt } from "../../../store/picker"
import { useInDialogView } from "../../../ui/dialog-view-scope"
import { Slot } from "../../../ui/Slot"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { AnchorsProvider, useScreenRootRegionRef } from "../stand/anchor-context"
import { EmojiText } from "../text/EmojiText"
import { checkedShown, stageShownOf } from "../utils/shown"
import styles from "./Dialog.module.css"
import { DIALOG_LAYERS } from "./slots"

// ダイアログの幅。広げてよい幅 max があれば、中身に合わせて width から max までにする（--dialog-width は、中身が広げる前の幅を知るための値）
function widthStyle(width = 360, max?: number): CSSProperties {
  const fit = (px: number) => `min(${px}px, calc(100vw - 32px))`
  if (max === undefined) return { width: fit(width) }
  return {
    "--dialog-width": fit(width),
    width: "max-content",
    minWidth: fit(width),
    maxWidth: fit(max),
  } as CSSProperties
}

// large の大きさ（LargeModal も使う）
export const LARGE_SIZE: CSSProperties = { width: "90vw", height: "90vh" }

// 上辺をずらすときに残す、画面の上下の端との間
const EDGE = 16

export function Dialog({
  title,
  aside,
  actions,
  height,
  width,
  maxWidth,
  large = false,
  docked = false,
  headless = false,
  onClose,
  children,
}: {
  title: string
  aside?: ReactNode
  actions?: ReactNode
  height?: number // ダイアログの高さ（px）
  large?: boolean // 幅も高さも窓の 90% にする
  docked?: boolean // 窓の右の端に寄せ、ほかの操作を止めない
  headless?: boolean // 見出しの行を描かない
  width?: number // ダイアログの幅（px。無ければ 360。画面に収まらなければ画面の幅）
  maxWidth?: number // 渡すと、width より広い中身に合わせて、この幅まで広げる（px。左にタブを並べるダイアログ。SideTabs）
  onClose: () => void
  children: ReactNode
}) {
  if (!useInDialogView()) fail("E137", { title })
  const ref = useRef<HTMLDialogElement>(null)
  const unmounting = useRef(false) // 描くのをやめるときに自分で閉じている間
  const submitted = useMatomezuState(s => s.dialog?.submitted ?? 0)
  const held = useMatomezuState(s => (s.dialog?.held.length ?? 0) > 0)
  // ダイアログの中で道具を問う所（開いた所か、代わりのスクリーン。中のアンカーの表とレイヤーは、その所の道具で動く。無ければ null）
  const catalog = useCatalog().core
  const toolAt = useMatomezuState(s => (s.dialog ? dialogToolAt(catalog, s, s.dialog) : null))
  const stage = useMatomezuState(s => (toolAt !== null && stageIn(s.window, toolAt) ? toolAt : NO_STAGE))
  const screen = useMatomezuState(s => (stage === NO_STAGE ? (toolAt ?? "") : (s.dialog?.screen ?? "")))
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (submitted > 0) ref.current?.querySelector("form")?.requestSubmit()
  }, [submitted])
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    unmounting.current = false
    if (!d.open) {
      d.showModal()
      d.querySelector<HTMLElement>(
        `.${styles.content} :is(input:not([type="radio"]), textarea, select, [contenteditable])`,
      )?.focus()
    }
    const top = d.getBoundingClientRect().top // 真ん中に開いたときの上辺
    // 右の端に寄せている間は、上辺を保たない（寄せた所に置く）
    const keep = () => {
      if (d.dataset.docked === "true") return
      d.style.marginTop = `${Math.max(EDGE, Math.min(top, window.innerHeight - d.offsetHeight - EDGE))}px`
    }
    keep()
    const sizes = new ResizeObserver(keep)
    sizes.observe(d)
    return () => {
      sizes.disconnect()
      unmounting.current = true
      d.close()
    }
  }, [])
  // 外側を押して閉じるのは、押し始めも外側のときだけ（中の字をドラッグで選んで外で離したときは閉じない）
  const pressedOutside = useRef(false)
  // 寄せるときは、ほかの操作を止めない開き方に、戻すときは止める開き方に開き直す（開き直す間の閉じた知らせは、閉じたことにしない）
  const wasDocked = useRef(docked)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d || wasDocked.current === docked) return
    wasDocked.current = docked
    unmounting.current = true
    d.close()
    d.style.marginTop = ""
    if (docked) d.show()
    else d.showModal()
    unmounting.current = false
  }, [docked])
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 外側を押して閉じるのはポインタの操作で、閉じるキーはキーバインド（dialog-close）が受ける
    <dialog
      ref={ref}
      className={styles.dialog}
      data-docked={docked}
      data-dialog-frame
      aria-label={title}
      // 自分で閉じたときの知らせは、閉じたことにしない。知らせはすぐ届くことも後から届くこともあり、
      // 後から届いたときにもう開き直していれば（StrictMode が描き直したときなど）それも閉じたことにしない
      onClose={e => {
        if (unmounting.current || e.currentTarget.open) return
        // ブラウザは、Esc を続けて押すと止めても閉じる。閉じさせない間は開き直す
        if (held) e.currentTarget.showModal()
        else onClose()
      }}
      onPointerDown={e => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={e => {
        if (e.target === e.currentTarget && pressedOutside.current) onClose()
      }}
      // 閉じるのはキーバインド（dialog-close）が受ける。ブラウザ自身の閉じ方（cancel）は止める
      onCancel={e => e.preventDefault()}
    >
      <div
        ref={bodyRef}
        className={styles.body}
        data-dialog-body
        data-fixed={large || height !== undefined}
        style={
          large
            ? LARGE_SIZE
            : {
                ...(height === undefined ? {} : { height: `min(${height}px, calc(100vh - 32px))` }),
                ...(width === undefined && maxWidth === undefined ? {} : widthStyle(width, maxWidth)),
              }
        }
      >
        {headless ? null : (
          <div className={styles.head}>
            <h2 className={styles.title}>
              <EmojiText text={title} />
            </h2>
            {aside}
            {actions && <div className={styles.headActions}>{actions}</div>}
          </div>
        )}
        <AnchorsProvider place={{ stage, screen }} frame={bodyRef}>
          <DialogContent>{children}</DialogContent>
          {toolAt !== null && (
            <div className={styles.layers}>
              <Slot name={DIALOG_LAYERS} props={{}} />
            </div>
          )}
        </AnchorsProvider>
      </div>
    </dialog>
  )
}

// ダイアログの中身: 開いているダイアログの定義の画面を名乗る一番外の画面区画（囲んだ所を鳥レンジで持つ）
function DialogContent({ children }: { children: ReactNode }) {
  const id = useMatomezuState(s => s.dialog?.id ?? "")
  const args = useMatomezuState(s => s.dialog?.args)
  const def = useCatalog().store.dialogs.get(id)
  const folders = useMatomezuState(s => s.folders)
  const stage = useMatomezuState(s => stageIn(s.window, s.dialog?.stage ?? NO_STAGE))
  const content = def?.content
    ? checkedShown("dialog", id, def.content(args, { folders, stage: stageShownOf(stage) }))
    : NO_CONTENT
  const screenRef = useScreenRootRegionRef({ kind: "dialog", id }, { content })
  return (
    <div className={styles.content} ref={id === "" ? undefined : screenRef}>
      {children}
    </div>
  )
}
