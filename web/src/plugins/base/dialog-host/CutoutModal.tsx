// 指す物を抜いて重ねるモーダル: 窓の全体を幕で暗くし、指す物（target が返す窓の中の四角。要素からは boxAround で測る）の所だけ幕を抜いて枠で囲み、そばに吹き出し（children）を出す。
// 指す物と一緒に見せる物（also が返す四角。指す物のボタンが出した画面など）があれば、そこも幕を抜いて枠で囲む（吹き出しは、どれも隠さない所に出す。入る所が無ければ、指す物だけを避ける。どこに出しても指す物を隠すなら、横長で低くして窓の端に寄せる）。
// 吹き出しの中身は children が、指す物が在るかを受けて描く。指す物が無ければ（target が null）、幕を抜かずに吹き出しを窓の真ん中に、指すときより大きく出す。
// corner なら、吹き出しを窓の隅に置く（cutout-holes.tsx の BubbleCorner）。small なら、吹き出しを中身の幅で小さく出す（指す物が無くても真ん中に大きくしない）。指す物が動けば（スクロール・窓の大きさ）、抜いた所と吹き出しも付いて動く。
// 出している間、後ろの操作は止め、キーはキーの範囲 keyScope だけで引く（後ろのキーバインドには渡さない。Escape もキーバインドで受ける）。
// 開くと focus に焦点を当てる。確かめるモーダル（Confirm など）をこの上に重ねて出せる（あとから開いた物が上）
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, type WheelEvent } from "react"
import { CUTOUT_MARK } from "../utils/layer"
import { type BubbleCorner, Holes, type Settle, useHoles } from "./cutout-holes"
import type { WindowBox } from "./cutout-place"
import styles from "./Dialog.module.css"

export function CutoutModal({
  label,
  target,
  also,
  focus,
  keyScope,
  wide = false,
  above,
  settle,
  corner,
  small = false,
  onWheel,
  children,
}: {
  label: string
  target: () => WindowBox | null
  also?: () => readonly WindowBox[] // 一緒に見せる物（指す物が無いときは見せない）
  focus: RefObject<HTMLElement | null>
  keyScope: string
  wide?: boolean // 吹き出しを広く出す（中身に絵などを横に並べるとき）
  above?: string | undefined // 出している間に開くことのあるダイアログの id（替わったら、幕をその上に開き直す。あとから開いたモーダルが上に重なるため）
  settle?: Settle // 指す物を替えるたびに、画面が落ち着くまで吹き出しと枠を見せずに待つ（省けば待たない）
  corner?: BubbleCorner // 吹き出しを窓の隅に置く（省けば指す物のそば）
  small?: boolean // 吹き出しを中身の幅で小さく出す（畳んだ吹き出しなど）
  onWheel?: (e: WheelEvent<HTMLDialogElement>) => void // 幕の上で回したホイール（後ろへは渡らないので、通す物は受けた側が送る）
  children: (pointed: boolean) => ReactNode // 吹き出しの中身（pointed は、指す物が今の画面に在るか）
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const { hole, low, at, settling, started, open } = useHoles(target, also, bubble, settle, corner)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    focus.current?.focus()
    return () => d.close()
  }, [focus])
  // ダイアログが開いたあと（どの useLayoutEffect よりもあと）に、幕を閉じずに重ね直す
  const raised = useRef(above)
  useEffect(() => {
    const d = ref.current
    if (!d || raised.current === above) return
    raised.current = above
    d.close()
    d.showModal()
    focus.current?.focus()
  }, [above, focus])
  // ダイアログが開き直すと（寄せ方を替えた・React の StrictMode が作り直した）、above は替わらずに幕の上へ出るので、開いた知らせでも重ね直す
  useEffect(() => {
    const onToggle = (e: Event) => {
      const opened = e.target
      if ((e as ToggleEvent).newState !== "open" || !(opened instanceof HTMLDialogElement)) return
      if (opened === ref.current || !opened.matches("[data-dialog-frame]")) return
      ref.current?.close()
      ref.current?.showModal()
      focus.current?.focus()
    }
    document.addEventListener("toggle", onToggle, { capture: true }) // toggle は泡立たない
    return () => document.removeEventListener("toggle", onToggle, { capture: true })
  }, [focus])
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 押したのを後ろへ渡さないだけのポインタの操作で、キーはキーバインドで受ける
    <dialog
      ref={ref}
      className={styles.cutout}
      aria-label={label}
      data-key-scope={keyScope}
      data-key-stop=""
      data-settling={settling ? "" : undefined}
      data-starting={settling && !started ? "" : undefined}
      {...{ [CUTOUT_MARK]: "" }}
      onCancel={e => e.preventDefault()} // Escape でブラウザが閉じるのを止める（閉じるかはキーバインドのコマンドが決める）
      onClick={e => e.stopPropagation()}
      onWheel={onWheel}
    >
      {open.hole && open.extra.length > 0 ? (
        <Holes holes={[open.hole, ...open.extra]} />
      ) : open.hole ? (
        <div className={styles.cutoutHole} style={{ ...open.hole }} />
      ) : (
        <div className={styles.cutoutCurtain} />
      )}
      <div
        ref={bubble}
        className={styles.cutoutBubble}
        data-centered={hole || small ? undefined : ""}
        data-small={small ? "" : undefined}
        data-wide={wide ? "" : undefined}
        data-low={low ? "" : undefined}
        style={{ left: at.left, top: at.top }}
      >
        {children(hole !== null)}
      </div>
    </dialog>
  )
}
