// 答えを待つ郵便の知らせ: 参加者リストのワークルームの行の名前の横に出す、点滅する封筒。そのワークルームから届き、利用者の答えを待つ郵便（awaits.ts）と、
// 郵便が消えても答えを待つ物（awaitingWithoutMailFrom）を、答えるまで出す。どちらも無ければ何も出さない。
// 押すと小さな吹き出しを開き、待つ郵便ごとに、題（押すとその郵便を郵便箱で開く。本文は出さない）と、行き先のボタン（ブックなら［開く］、レコードならその開き方で開くボタン）と、
// 郵便箱の選んだ郵便の下の行と同じ物（その種類のスロット mail-actions のウィジェット）を並べる。吹き出しの 1 通のボタンを押したら、その郵便を見たことにする。
// 郵便の無い物は、その後ろに、題（バインダの名前。郵便箱に無いので押せない）と、そのバインダを開く［開く］を並べる
import { useCallback, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { Bubble, belowOf } from "../utils/ChoiceBubble"
import type { BubbleAt } from "../utils/fit"
import { MAIL_SEEN } from "./actions"
import { type AwaitWithoutMail, awaitingMailsFrom, awaitingWithoutMailFrom, awaitsUserReadsOf } from "./awaits"
import { useMailboxScreen, useShowBinderInWindow, useShowMailPlaceInWindow } from "./hooks"
import styles from "./MailNotice.module.css"
import { isRecordPlace, type Mail } from "./mail"
import { RecordPlaceButton } from "./RecordPlaceButton"
import { shownOf } from "./shown"
import { MAIL_ACTIONS } from "./slots"
import { mailboxOf } from "./subject"

export function MailNotice({ workroom }: { workroom: string }) {
  const t = useMessages(kit)
  const mails = useAwaitingMailsFrom(workroom)
  const withoutMail = useAwaitingWithoutMailFrom(workroom)
  const [at, setAt] = useState<BubbleAt | null>(null)
  const close = useCallback(() => setAt(null), [])
  if (mails.length === 0 && withoutMail.length === 0) return null
  return (
    <>
      <button
        type="button"
        className={styles.notice}
        aria-label={t("Waiting for your answer")}
        title={t("Waiting for your answer")}
        data-mail-notice
        onClick={e => setAt(at ? null : belowOf(e.currentTarget))}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M3.5 6l8.5 7 8.5-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      </button>
      {at ? (
        <Bubble at={at} onClose={close} role="dialog" label={t("Waiting for your answer")}>
          <ul className={styles.list}>
            {mails.map(m => (
              <AwaitingMail key={m.id} mail={m} onDone={close} />
            ))}
            {withoutMail.map(a => (
              <AwaitingWithoutMail key={a.id} awaiting={a} onDone={close} />
            ))}
          </ul>
        </Bubble>
      ) : null}
    </>
  )
}

// ワークルーム workroom から届き、利用者の答えを待つ郵便（届いた順）
function useAwaitingMailsFrom(workroom: string): readonly Mail[] {
  const catalog = useCoreCatalog()
  return useMatomezuState(
    useShallow(s =>
      awaitingMailsFrom(
        catalog,
        readerOf(catalog, sourceOf(s.records), awaitsUserReadsOf(catalog)),
        mailboxOf(s.records),
        workroom,
      ),
    ),
  )
}

// 郵便が無いのに、ワークルーム workroom のために利用者の答えを待つ物（レコードから毎回組む物なので、レコードが変わったときだけ組み直す）
function useAwaitingWithoutMailFrom(workroom: string): readonly AwaitWithoutMail[] {
  const catalog = useCoreCatalog()
  const records = useMatomezuState(s => s.records)
  return useMemo(
    () =>
      awaitingWithoutMailFrom(
        catalog,
        readerOf(catalog, sourceOf(records), awaitsUserReadsOf(catalog)),
        mailboxOf(records),
        workroom,
      ),
    [catalog, records, workroom],
  )
}

// 郵便の無い 1 つ: 題（バインダの名前）と［開く］（窓に出したそのブックのステージで、バインダを開く）。押したら吹き出しを閉じる（onDone）
function AwaitingWithoutMail({ awaiting, onDone }: { awaiting: AwaitWithoutMail; onDone: () => void }) {
  const t = useMessages(kit)
  const showBinder = useShowBinderInWindow()
  const name = useMatomezuState(s => {
    const folder = s.folders[awaiting.binder]
    return folder?.folderRole === "binder" ? folder.title : undefined
  })
  const open = () => {
    onDone()
    showBinder(awaiting.book, awaiting.binder)
  }
  return (
    <li className={styles.item}>
      <OneLineText className={styles.plainTitle} text={name ?? t("Question without mail")} />
      <div className={styles.actions}>
        <ActionButton primary onClick={open}>
          {t("Open")}
        </ActionButton>
      </div>
    </li>
  )
}

// 吹き出しの 1 通: 題（郵便箱で開く）と、その種類の下の行（無い種類は［開く］）。押したら吹き出しを閉じ（onDone）、その郵便を見たことにする
function AwaitingMail({ mail, onDone }: { mail: Mail; onDone: () => void }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const titleButton = useRef<HTMLButtonElement>(null)
  const catalog = useCoreCatalog()
  const mailbox = useMailboxScreen()
  const showPlace = useShowMailPlaceInWindow()
  const kindView = useKindView(MAIL_ACTIONS, mail.mail)
  const Actions = kindView === NO_KIND_VIEW ? undefined : kindView
  const title = shownOf(catalog, mail, t)?.title ?? t("Mail")
  const openPlace = () => {
    onDone()
    showPlace(mail)
  }
  return (
    // 種類のウィジェットのボタンも含め、どのボタンを押しても見たことにする（押せないボタンは押したことにならない。題は郵便箱を開いて見たことにする）
    // biome-ignore lint/a11y/useKeyWithClickEvents: 押すのは中のボタンで、li はそれを受けるだけ
    <li
      className={styles.item}
      onClick={e => {
        const pressed = e.target instanceof Element ? e.target.closest("button") : null
        // ポータルで開いた物のボタンは、合成イベントで届いても数えない
        if (!mail.seenAt && pressed && pressed !== titleButton.current && e.currentTarget.contains(pressed))
          perform(MAIL_SEEN.id, {}, { record: mail.id })
      }}
    >
      <button
        ref={titleButton}
        type="button"
        className={styles.title}
        title={t("Open the mail")}
        onClick={() => {
          onDone()
          mailbox.show(mail.id)
        }}
      >
        <OneLineText className={styles.titleText} text={title} />
      </button>
      <div className={styles.actions}>
        {mail.to &&
          (isRecordPlace(mail.to) ? (
            <RecordPlaceButton mail={mail} to={mail.to} primary={Actions === undefined} onOpened={onDone} />
          ) : (
            <ActionButton primary={Actions === undefined} onClick={openPlace}>
              {t("Open")}
            </ActionButton>
          ))}
        {Actions && <Actions mail={mail} />}
      </div>
    </li>
  )
}
