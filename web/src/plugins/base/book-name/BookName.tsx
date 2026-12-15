// ブックの名前のボタン（ウィジェット book-name）: ステージのブックの名前（ブックの外のページを開いていれば、そのページの名前。ブックの外のバインダを開いていれば、そのバインダの名前）を出す。
// ロック中のブック（ブックの外のページを開いていれば、ロック中のそのページ）は名前の左に鍵を出す（印だけ。外すのは基本設定のダイアログ）。
// 鍵と名前の間に、スロット book-name-head に置いたウィジェット（作業しているワークルームの鳥など）を、名前の後ろに、スロット book-name-tail に置いたウィジェット（作業のレコードへの半券）を描く。
// ブックの外のバインダはロックを持たないので、鍵を出さない（ロックしたページは、ページ一覧に鍵を出す）。
// 乗せるか押すと、下の行の真上に、行の幅いっぱいのフッタメニューが下から上がり、離れると下がる。下の行に置かれていれば、下の行のどこに乗せても出し、
// 下の行から離れると下がる（フッタメニューは下の行の中に描くので、フッタメニューに乗っている間も下の行に乗っている）。
// フッタメニューには、左に地図・分割・履歴・基本のスロットを仕切りの線で分けて並べ、残りの幅の真ん中にブックの道具のスロットを色の付いた台に載せて置き、
// 右端に footer-menu-end のスロットを置く（footer-menu.ts。何も描かないスロットは出さない。道具が無ければ真ん中は空ける）。
// 中のウィジェットは、項目を選んだらフッタメニューを下げられる（footer-menu-context.tsx）。
// ツアーが中のランドマークを指す間は、開いたままにする

import { useEffect, useRef, useState } from "react"
import { NO_PAGE } from "../../../core/stage"
import { workspaceOf } from "../../../core/window"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { Slot } from "../../../ui/Slot"
import { useStageHere } from "../../../ui/scope"
import { NO_SCREEN } from "../../../ui/screen-context"
import { useScreenHere } from "../../../ui/screen-hooks"
import { useBook, useOutsideBinder, usePage } from "../../../ui/view-hooks"
import { FOOTER_MENU_BOOK_TOOLS, FOOTER_MENU_END, FOOTER_MENU_LEFT_SLOTS } from "../footer-menu/footer-menu"
import { FooterMenuContext } from "../footer-menu/footer-menu-context"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { LockIcon } from "../lock/LockIcon"
import { useRevealable } from "../stand/revealable"
import { OneLineText } from "../text/OneLineText"
import { BOOK_NAME_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { useBottomHover } from "../workspace/bottom-hover"
import styles from "./BookName.module.css"
import { BOOK_NAME_HEAD, BOOK_NAME_TAIL } from "./head"

// 離れてからメニューが下がるまで（ボタンとメニューの間を動く間に下がらないように）
const LEAVE_MS = 250

export function BookName() {
  const landmark = useLandmarkRef<HTMLButtonElement>(BOOK_NAME_LANDMARK.id)
  const shownBook = useBook()
  const book = shownBook === NO_BOOK ? undefined : shownBook
  const shownBinder = useOutsideBinder()
  const binder = shownBinder === NO_OUTSIDE_BINDER ? undefined : shownBinder // ブックの外のバインダを開いていれば、名前はそのバインダの名前
  const shownPage = usePage()
  const page = shownPage === NO_PAGE ? undefined : shownPage // ブックの外のページを開いていれば、名前はそのページの名前
  const current = useStageHere((st, s) => st !== null && workspaceOf(s.window, st.id).current === st.id)
  const t = useMessages(kit)
  const [shownOpen, setOpen] = useState(false)
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null)
  // スクリーンが見えていない間は上げず、見えなくなったら下げる（選んだ項目でほかのスクリーンへ替わったあと、止まったポインタの下で上がり直しても、隠れたスクリーンの上に残らない）
  const screen = useScreenHere()
  const hidden = screen !== NO_SCREEN && !screen.shown
  const hiddenNow = useRef(hidden)
  hiddenNow.current = hidden
  const cancelLeave = () => {
    if (leave.current) clearTimeout(leave.current)
    leave.current = null
  }
  useEffect(
    () => () => {
      if (leave.current) clearTimeout(leave.current)
    },
    [],
  )
  const show = () => {
    cancelLeave()
    if (!hiddenNow.current) setOpen(true)
  }
  const hide = () => {
    cancelLeave()
    leave.current = setTimeout(() => setOpen(false), LEAVE_MS)
  }
  // 下の行に置かれていれば、下の行に乗ったかで出し下げする（名前のボタンだけを見ない）
  const bottom = useBottomHover()
  const toggles = useRef({ show, hide })
  toggles.current = { show, hide }
  useEffect(() => {
    if (bottom === null) return
    if (bottom > 0) toggles.current.show()
    else toggles.current.hide()
  }, [bottom])
  useEffect(() => {
    if (!hidden) return
    if (leave.current) clearTimeout(leave.current)
    leave.current = null
    setOpen(false)
  }, [hidden])
  // ツアーがメニューの中のランドマークを指している間は、開いたままにする
  const [held, setHeld] = useState(false)
  const open = (shownOpen || held) && !hidden
  const own = bottom === null ? { onMouseEnter: show, onMouseLeave: hide } : {}
  const title = (book ?? binder ?? page)?.title ?? ""
  const locked = !binder && (book ?? page)?.locked === true
  return (
    <>
      <div className={styles.name} data-current={current} data-open={open} data-book-name {...own}>
        {locked && (
          <span className={styles.lock} role="img" aria-label={t("Locked")}>
            <LockIcon />
          </span>
        )}
        <Slot name={BOOK_NAME_HEAD} props={{}} />
        <button
          ref={landmark}
          type="button"
          className={styles.trigger}
          aria-label={title || t("Book menu")}
          aria-haspopup="menu"
          aria-expanded={open}
          title={title || undefined}
          onClick={show}
        >
          <OneLineText className={styles.triggerText} text={title} />
        </button>
        <span className={styles.tail}>
          <Slot name={BOOK_NAME_TAIL} props={{}} />
        </span>
      </div>
      <FooterMenu
        open={open}
        own={own}
        onHold={setHeld}
        onPick={() => {
          cancelLeave()
          setOpen(false)
        }}
      />
    </>
  )
}

// 下から上がるフッタメニュー。閉じている間は見えず、押せず、読み上げにも出ない。own は下の行の外に置かれたときの、乗ったかを見る受け取り
function FooterMenu({
  open,
  own,
  onHold,
  onPick,
}: {
  open: boolean
  own: { onMouseEnter?: () => void; onMouseLeave?: () => void }
  onHold: (held: boolean) => void
  onPick: () => void
}) {
  // 中の物を見せたまま持つよう頼まれたら（Revealable の hold）、離されるまで開いたままにする
  const revealable = useRevealable({
    hold: () => {
      onHold(true)
      return () => onHold(false)
    },
  })
  return (
    <div ref={revealable} className={styles.footerMenu} data-open={open} aria-hidden={!open} inert={!open} {...own}>
      <FooterMenuContext.Provider value={onPick}>
        <div className={styles.row}>
          {FOOTER_MENU_LEFT_SLOTS.map(name => (
            <div key={name} className={styles.part}>
              <Slot name={name} props={{}} />
            </div>
          ))}
          <div className={styles.middle}>
            <div className={styles.tray} data-footer-tools>
              <Slot name={FOOTER_MENU_BOOK_TOOLS} props={{}} />
            </div>
          </div>
          <div className={`${styles.part} ${styles.end}`}>
            <Slot name={FOOTER_MENU_END} props={{}} />
          </div>
        </div>
      </FooterMenuContext.Provider>
    </div>
  )
}
