// 郵便箱の画面の左の、受信トレイの一覧: 行は 2 行（未読の印・送り手の鳥・送り手・時刻と、題・種類の印〈スロット mail-mark〉）。行を押すと選んで見たことにする。
// 行の左のチェックボックスでチェックした郵便は、消すボタン（ゴミ箱の絵）から確かめてまとめて消す（同じアクションバルク）。消すボタンの左の全選択は、今の範囲の消せる郵便を全部チェックする（全部チェックしていれば全部外す）。
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useActions, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { TRASH } from "../library/icons"
import { BirdFaceView } from "../participant/BirdFaceView"
import { AvatarView } from "../settings/AvatarView"
import { useAnchorRef, useAnchorsScroll } from "../stand/anchor-context"
import { OneLineText } from "../text/OneLineText"
import { clampChars } from "../text/text"
import { IconButton } from "../utils/IconButton"
import { refusalToast } from "../utils/refusal"
import { shownTime } from "../utils/shown-time"
import { Tip } from "../utils/Tip"
import { MAIL_REMOVE } from "./actions"
import { usePersonSender } from "./addressees"
import type { MailSenderBird } from "./bookmark-display"
import { checkAllState, checkAllToggled } from "./inbox"
import own from "./Mail.module.css"
import styles from "./MailboxView.module.css"
import { MatomezuMark } from "./MatomezuMark"
import type { Mail } from "./mail"
import { shownOf } from "./shown"
import { MAIL_MARK } from "./slots"
import { MAIL } from "./subject"
import { MAIL_CHECK_ALL_LANDMARK, MAIL_REMOVE_CHECKED_LANDMARK } from "./tour"
import { useMailRowTour } from "./tour-refs"

const TITLE_CHARS = 60 // 行に出す題の字数
const ROW_BIRD = 14 // 行の送り手の鳥の大きさ

export function Row(p: {
  mail: Mail
  bird: MailSenderBird | null // 送り手の鳥と配色（mailSenderBird）
  now: Date
  picked: boolean
  removable: boolean // 消せなければ（認可ステップが止めたなど）、チェックできない
  checked: boolean
  onPick: () => void
  onCheck: () => void
}) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const m = p.mail
  const shown = shownOf(catalog, m, t)
  const title = clampChars(shown?.title ?? t("Mail"), TITLE_CHARS)
  // 種類が置いた行の印のウィジェット（無ければ印は無い）
  const markView = useKindView(MAIL_MARK, m.mail)
  const Mark = markView === NO_KIND_VIEW ? undefined : markView
  const person = usePersonSender(m)
  const tour = useMailRowTour(m.id, p.picked)
  const anchor = useAnchorRef() // 行にアンカーを付ける（鳥ツールで押すと、伝言はその手紙に付く）
  return (
    <li
      ref={anchor(m.id, { subject: MAIL.id, id: m.id })}
      className={styles.row}
      data-picked={p.picked}
      data-read={!!m.seenAt}
    >
      <input
        ref={tour.check}
        type="checkbox"
        className={styles.check}
        checked={p.checked}
        disabled={!p.removable}
        aria-label={t("Check {title}", { title })}
        onChange={p.onCheck}
      />
      <button ref={tour.row} type="button" className={styles.open} aria-current={p.picked} onClick={p.onPick}>
        <span className={styles.line}>
          <span className={own.unread} data-unread={!m.seenAt} />
          {p.bird && <BirdFaceView bird={p.bird.bird} palette={p.bird.palette} size={ROW_BIRD} />}
          {person && <AvatarView asset={person.avatar} size={ROW_BIRD} />}
          {m.senderKind === "matomezu" && <MatomezuMark size={ROW_BIRD} />}
          <OneLineText className={styles.from} text={person?.label ?? m.from} />
          <time className={styles.time}>{shownTime(m.sentAt, p.now, lang)}</time>
        </span>
        <span className={styles.line}>
          <OneLineText className={styles.title} text={title} />
          {Mark && <Mark mail={m} />}
        </span>
      </button>
    </li>
  )
}

// 全選択（消すボタンの左）: 今の範囲の消せる郵便 ids を全部チェックしていればチェック、一部なら「−」。押すと、全部チェックしていれば全部外し、ほかは全部チェックする。消せる郵便が無ければ押せない
export function CheckAll(p: {
  ids: readonly string[]
  checked: ReadonlySet<string>
  onChange: (next: ReadonlySet<string>) => void
}) {
  const t = useMessages(kit)
  const state = checkAllState(p.ids, p.checked)
  const landmark = useLandmarkRef<HTMLInputElement>(MAIL_CHECK_ALL_LANDMARK.id)
  const box = useRef<HTMLInputElement | null>(null)
  const ref = useCallback(
    (el: HTMLInputElement | null) => {
      box.current = el
      landmark(el)
    },
    [landmark],
  )
  useLayoutEffect(() => {
    if (box.current) box.current.indeterminate = state === "some"
  }, [state])
  return (
    <Tip text={t("Check all mail on this page")}>
      <input
        type="checkbox"
        className={styles.checkAll}
        checked={state === "all"}
        ref={ref}
        disabled={p.ids.length === 0}
        aria-label={t("Check all mail on this page")}
        onChange={() => p.onChange(checkAllToggled(p.ids, p.checked))}
      />
    </Tip>
  )
}

// 消すボタン（ゴミ箱の絵）: チェックした郵便があるときだけ押せ、確かめてからまとめて消す（同じ同期の処理で続けて行うので、1 つのアクションバルク。どれかが断られれば、どれも消えない）
export function RemoveChecked({ mails, onRemoved }: { mails: readonly Mail[]; onRemoved: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, showToast } = useActions()
  const [asking, setAsking] = useState(false)
  // 確かめている間に、チェックした郵便が 1 通も無くなった（新しい郵便に押されて見えなくなったなど）ら、確かめを閉じる
  if (asking && mails.length === 0) setAsking(false)
  const landmark = useLandmarkRef<HTMLButtonElement>(MAIL_REMOVE_CHECKED_LANDMARK.id)
  const remove = () => {
    setAsking(false)
    const refused = mails.map(m => perform(MAIL_REMOVE.id, {}, { record: m.id })).find(done => !done.ok)
    if (refused && !refused.ok) {
      showToast(refusalToast(catalog, refused, kit.message("Could not remove the mail")))
      return
    }
    onRemoved()
  }
  return (
    <>
      <Tip text={t("Remove the checked mail")}>
        <IconButton
          ref={landmark}
          label={t("Remove the checked mail")}
          title={undefined}
          disabled={mails.length === 0}
          onClick={() => setAsking(true)}
        >
          {TRASH}
        </IconButton>
      </Tip>
      {asking && (
        <Confirm
          message={t("Remove {count} mail?", { count: mails.length })}
          ok={t("Remove")}
          cancel={t("Cancel")}
          onOk={remove}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}

// 手紙の行の並び（行のアンカーの物を、並びのスクロールで見せる）
export function RowsList({ children }: { children: ReactNode }) {
  return (
    <ul ref={useAnchorsScroll(kit.name("mailbox-rows"))} className={styles.rows}>
      {children}
    </ul>
  )
}
