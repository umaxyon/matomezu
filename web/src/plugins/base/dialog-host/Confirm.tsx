// 確かめるモーダルと知らせるモーダル: ダイアログかスクリーンの上に重ねて出し、文（message。detail が在れば、その下に訳などの行）を見せる
// （store のダイアログは 1 つだけなので、使う側のビューの中に置く）。Confirm は、する・やめるのボタンで答えを受ける（行の下に、するときの選び方などの中身も置ける）。Notice は、閉じるのボタンだけ。Blocking は閉じず、ボタン 1 つだけ。
// Waiting は、回る輪を出して閉じさせずに待たせる（長引いたら閉じるボタンを出す）。
// ModalForm は、文の代わりに題名と入力Formなどの中身を持ち、決める・やめるのボタンで答えを受ける。LargeModal は、大きな絵などをダイアログの上に重ねて見せる。
// 開くと「やめる」（Notice は「閉じる」）に焦点を当てる。Escape と外側を押すとやめる（閉じる）、Enter は焦点のあるボタン。出している間、どのキーも下のダイアログとスクリーンのキーバインドには渡さない
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react"
import { EmojiText } from "../text/EmojiText"
import { FLOATING_WINDOW } from "../utils/floating"
import { Spinner } from "../utils/Spinner"
import { LARGE_SIZE } from "./Dialog"
import styles from "./Dialog.module.css"

// 確かめに並べる所（ブック・フォルダ・ページなど）の行の数の上限。超えた分は、more（数を受けて「ほか N か所」の文を返す）の 1 行にまとめる
const SHOWN_PLACES = 5
export const shownPlaces = (lines: readonly string[], more: (count: number) => string): string[] =>
  lines.length > SHOWN_PLACES ? [...lines.slice(0, SHOWN_PLACES), more(lines.length - SHOWN_PLACES)] : [...lines]

// する・やめるのほかの選び方 1 つ（danger は取り消せない操作、disabled は選べない）
export interface ConfirmChoice {
  label: string
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}

export function Confirm({
  message,
  detail,
  ok,
  cancel,
  others,
  content,
  width,
  danger = false,
  onOk,
  onCancel,
}: {
  message: string
  detail?: readonly string[] // 文の下に、1 つずつ行にして出す
  ok: string // する（ボタンの名前）
  danger?: boolean // するのが、気を付けて選ぶ操作（するボタンを危ない色にする）
  cancel: string // やめる（ボタンの名前）
  others?: readonly ConfirmChoice[] // する・やめるのほかの選び方（やめるとするの間に並べる）
  content?: ReactNode // 行の下、ボタンの上に置く中身（するときの選び方のチェックボックスなど）
  width?: number // 枠の幅の下限（無ければ小さな枠の幅。ボタンの行が長ければ、枠はそれに合わせて広がる）
  onOk: () => void
  onCancel: () => void
}) {
  return (
    <Modal message={message} detail={detail} content={content} close={cancel} onClose={onCancel} width={width}>
      {others?.map(o => (
        <button
          key={o.label}
          type="button"
          className={styles.plain}
          data-danger={o.danger ? "" : undefined}
          disabled={o.disabled}
          onClick={o.onClick}
        >
          {o.label}
        </button>
      ))}
      <button
        type="button"
        className={styles.submit}
        data-danger={danger || undefined}
        onClick={e => {
          // 確かめを開いたボタンの二度押しの 2 回目では、しない
          if (e.detail <= 1) onOk()
        }}
      >
        {ok}
      </button>
    </Modal>
  )
}

export function Notice({
  message,
  detail,
  close,
  onClose,
}: {
  message: string
  detail?: readonly string[] // 文の下に、1 つずつ行にして出す
  close: string // 閉じる（ボタンの名前）
  onClose: () => void
}) {
  return <Modal message={message} detail={detail} close={close} onClose={onClose} />
}

// 文と行と中身 content と、焦点を当てる閉じる（やめる）のボタン close と、その後ろに並べるボタン children のモーダル
function Modal({
  message,
  detail,
  content,
  close,
  onClose,
  width,
  children,
}: {
  message: string
  detail: readonly string[] | undefined
  content?: ReactNode
  close: string
  onClose: () => void
  width?: number
  children?: ReactNode
}) {
  const keep = useRef<HTMLButtonElement>(null)
  // 外側を押して閉じるのは、押し始めも外側のときだけ
  const pressedOutside = useRef(false)
  return (
    <ModalFrame
      message={message}
      detail={detail}
      content={content}
      focus={keep}
      width={width}
      onEscape={onClose}
      onPointerDown={e => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={e => {
        if (e.target === e.currentTarget && pressedOutside.current) onClose()
      }}
    >
      <button ref={keep} type="button" className={styles.plain} onClick={onClose}>
        {close}
      </button>
      {children}
    </ModalFrame>
  )
}

// 中身を持つモーダル: 題名 title の下に中身 children と、やめる・決める（ok が無ければ出さない。ready でなければ押せない）のボタン。Escape と外側を押すとやめる。
// 開くと、中身の最初の入力Formに焦点を当てる（無ければ、やめる）。Enter で決めるかは中身が決める（入力Formの Enter で onOk を呼ぶなど）
export function ModalForm({
  title,
  ok,
  cancel,
  cancelReady = true,
  ready,
  danger = false,
  onOk,
  onCancel,
  width,
  children,
}: {
  title: string
  ok?: string // 決める（ボタンの名前）。無ければ決めるボタンを出さない（中身のボタンで進める）
  cancel: string // やめる（ボタンの名前）
  cancelReady?: boolean // やめられるか（false の間は、Escape と外側を押すのも効かない）
  ready?: boolean
  danger?: boolean // 決めるのが、消すなど取り消せない操作（決めるボタンを危ない色にする）
  onOk?: () => void
  onCancel: () => void
  width?: number // 枠の幅の下限（無ければ小さな枠の幅。画面より広ければ画面に収める）
  children: ReactNode
}) {
  const keep = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const pressedOutside = useRef(false)
  // 枠がやめるに当てた焦点を、中身の最初の入力Formに移す（枠の焦点より後に動く）
  useLayoutEffect(() => {
    body.current?.querySelector<HTMLElement>("input, textarea, select")?.focus()
  }, [])
  const stop = () => {
    if (cancelReady) onCancel()
  }
  return (
    <ModalFrame
      message={title}
      detail={undefined}
      content={
        <div ref={body} className={styles.modalContent}>
          {children}
        </div>
      }
      role="dialog"
      width={width}
      focus={keep}
      onEscape={stop}
      onPointerDown={e => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={e => {
        if (e.target === e.currentTarget && pressedOutside.current) stop()
      }}
    >
      <button ref={keep} type="button" className={styles.plain} disabled={!cancelReady} onClick={onCancel}>
        {cancel}
      </button>
      {ok !== undefined && (
        <button
          type="button"
          className={styles.submit}
          data-danger={danger || undefined}
          disabled={!ready}
          onClick={onOk}
        >
          {ok}
        </button>
      )}
    </ModalFrame>
  )
}

// 大きなモーダル: large の Dialog と同じ大きさと見た目で、ダイアログやスタンドの上に重ねる（題名 title の行の右にボタン actions、下に中身 children）。Escape と外側を押すと閉じ、下の物は開いたまま残る
export function LargeModal({
  title,
  actions,
  onClose,
  children,
}: {
  title: string
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOutside = useRef(false)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    d.focus()
    return () => d.close()
  }, [])
  // 焦点のあるボタンが押せなくなったか（最後の画像まで送ったなど）、消えたら（窓を広げて画像が収まったなど。焦点は body に落ちる）、焦点を枠に戻す（焦点が外れると、Escape が下のダイアログに渡る）
  useLayoutEffect(() => {
    const at = document.activeElement
    const lost = !at || at === document.body || (at.matches(":disabled") && ref.current?.contains(at))
    if (lost) ref.current?.focus()
  })
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      {...FLOATING_WINDOW}
      tabIndex={-1}
      aria-label={title}
      onKeyDown={keysStopped(onClose)}
      onCancel={e => e.preventDefault()}
      onPointerDown={e => {
        pressedOutside.current = e.target === e.currentTarget
      }}
      onClick={e => {
        e.stopPropagation()
        if (e.target === e.currentTarget && pressedOutside.current) onClose()
      }}
    >
      <div className={styles.body} data-fixed style={LARGE_SIZE}>
        <div className={styles.head}>
          <h2 className={styles.title}>
            <EmojiText text={title} />
          </h2>
          {actions && <div className={styles.headActions}>{actions}</div>}
        </div>
        <div className={styles.content}>{children}</div>
      </div>
    </dialog>
  )
}

// 閉じないモーダル: 文と行と、ボタン 1 つ（action。焦点を当てる）。Escape でも外側を押しても閉じない。押したら onAction
export function Blocking({
  message,
  detail,
  action,
  onAction,
}: {
  message: string
  detail?: readonly string[] // 文の下に、1 つずつ行にして出す
  action: string // ボタンの名前
  onAction: () => void
}) {
  const keep = useRef<HTMLButtonElement>(null)
  return (
    <ModalFrame message={message} detail={detail} focus={keep}>
      <button ref={keep} type="button" className={styles.submit} onClick={onAction}>
        {action}
      </button>
    </ModalFrame>
  )
}

// 待つモーダル: 文 message と行 detail の上に回る輪を出し、閉じさせずに待たせる（Escape も外側も効かない）。
// 待ちが長引いたら（late を渡したら）、その行 lines と、閉じるボタン 1 つを出す（終わらなかったときに戻れるように）
export function Waiting({
  message,
  detail,
  late,
}: {
  message: string
  detail?: readonly string[]
  late?: { lines: readonly string[]; action: string; onAction: () => void }
}) {
  const keep = useRef<HTMLButtonElement>(null)
  return (
    <ModalFrame
      message={message}
      detail={late ? [...(detail ?? []), ...late.lines] : detail}
      content={
        <div className={styles.waiting}>
          <Spinner label={message} />
        </div>
      }
      focus={keep}
    >
      {late ? (
        <button ref={keep} type="button" className={styles.submit} onClick={late.onAction}>
          {late.action}
        </button>
      ) : null}
    </ModalFrame>
  )
}

// モーダルの枠: 開くと focus に焦点を当て、文 message と行 detail と中身 content と、ボタンの並び children を描く（役は role）。出している間、どのキーも後ろのスクリーンのキーバインドには渡さない。
// Escape は onEscape（無ければ何もしない）、押した所の知らせは onPointerDown・onClick に渡す
function ModalFrame({
  message,
  detail,
  content,
  role = "alertdialog",
  width,
  focus,
  onEscape,
  onPointerDown,
  onClick,
  children,
}: {
  message: string
  detail: readonly string[] | undefined
  content?: ReactNode
  role?: "alertdialog" | "dialog" // 入力Formを持つモーダルは dialog
  width?: number
  focus: RefObject<HTMLButtonElement | null>
  onEscape?: () => void
  onPointerDown?: (e: PointerEvent<HTMLDialogElement>) => void
  onClick?: (e: MouseEvent<HTMLDialogElement>) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    focus.current?.focus()
    return () => d.close()
  }, [focus])
  return (
    <dialog
      ref={ref}
      className={`${styles.dialog} ${styles.confirm}`}
      {...FLOATING_WINDOW}
      role={role}
      aria-label={message}
      onKeyDown={keysStopped(onEscape)}
      onCancel={e => e.preventDefault()}
      onPointerDown={onPointerDown}
      onClick={e => {
        e.stopPropagation()
        onClick?.(e)
      }}
    >
      <ModalCard message={message} detail={detail} content={content} width={width}>
        {children}
      </ModalCard>
    </dialog>
  )
}

// モーダルの枠のクラス（top layer に出さない AreaModal が、同じ見た目の枠に使う）
export const modalFrameClass = styles.dialog

// モーダルの中身（ModalFrame と AreaModal）: 文 message・行 detail・中身 content と、ボタンの並び children
export function ModalCard({
  message,
  detail,
  content,
  width,
  children,
}: {
  message: string
  detail: readonly string[] | undefined
  content?: ReactNode
  width?: number // 枠の幅の下限（無ければ小さな枠の幅）
  children: ReactNode
}) {
  return (
    <div
      className={styles.confirmBody}
      style={width ? ({ "--modal-width": `${width}px` } as CSSProperties) : undefined}
    >
      <p className={styles.confirmText}>
        <EmojiText text={message} />
      </p>
      {detail?.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 行は並びが変わらない
        <p key={i} className={styles.confirmDetail}>
          <EmojiText text={line} />
        </p>
      ))}
      {content}
      <div className={styles.headActions}>{children}</div>
    </div>
  )
}

// モーダルの中のキー（ModalFrame と AreaModal）: 後ろのキーバインドには、どのキーも渡さない。Escape は onEscape（無ければ何もしない）
export const keysStopped =
  (onEscape: (() => void) | undefined) =>
  (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key === "Escape") {
      e.preventDefault()
      onEscape?.()
    }
  }
