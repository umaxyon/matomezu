// 答えを待つ郵便の知らせ: 参加者リストのワークルームの行の名前の横に出す、点滅する封筒。そのワークルームから届き、利用者の答えを待つ郵便（awaits.ts）が無ければ何も出さない。
// 押すと小さな吹き出しを開き、待つ郵便ごとに、題（押すとその郵便を郵便箱で開く。本文は出さない）と、郵便箱の選んだ郵便の下の行と同じ物（その種類のスロット mail-actions のウィジェット。
// 無い種類は［開く］で行き先を開く）を並べる
import { useCallback, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { Bubble, belowOf } from "../utils/ChoiceBubble"
import type { BubbleAt } from "../utils/fit"
import { awaitingMailsFrom, awaitsUserReadsOf } from "./awaits"
import { useMailboxScreen, useShowMailPlaceInWindow } from "./hooks"
import styles from "./MailNotice.module.css"
import type { Mail } from "./mail"
import { shownOf } from "./shown"
import { MAIL_ACTIONS } from "./slots"
import { mailboxOf } from "./subject"

export function MailNotice({ workroom }: { workroom: string }) {
  const t = useMessages(kit)
  const mails = useAwaitingMailsFrom(workroom)
  const [at, setAt] = useState<BubbleAt | null>(null)
  const close = useCallback(() => setAt(null), [])
  if (mails.length === 0) return null
  return (
    <>
      <button
        type="button"
        className={styles.notice}
        aria-label={t("Mail waiting for your answer")}
        title={t("Mail waiting for your answer")}
        data-mail-notice
        onClick={e => setAt(at ? null : belowOf(e.currentTarget))}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M3.5 6l8.5 7 8.5-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      </button>
      {at ? (
        <Bubble at={at} onClose={close} role="dialog" label={t("Mail waiting for your answer")}>
          <ul className={styles.list}>
            {mails.map(m => (
              <AwaitingMail key={m.id} mail={m} onDone={close} />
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

// 吹き出しの 1 通: 題（郵便箱で開く）と、その種類の下の行（無い種類は［開く］）。押したら吹き出しを閉じる（onDone）
function AwaitingMail({ mail, onDone }: { mail: Mail; onDone: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const mailbox = useMailboxScreen()
  const showPlace = useShowMailPlaceInWindow()
  const kindView = useKindView(MAIL_ACTIONS, mail.mail)
  const title = shownOf(catalog, mail, t)?.title ?? t("Mail")
  const openPlace = () => {
    onDone()
    showPlace(mail)
  }
  return (
    <li className={styles.item}>
      <button
        type="button"
        className={styles.title}
        title={t("Open the mail")}
        onClick={() => {
          onDone()
          mailbox.show(mail.id)
        }}
      >
        {title}
      </button>
      <div className={styles.actions}>
        {kindView === NO_KIND_VIEW ? (
          mail.to ? (
            <ActionButton primary onClick={openPlace}>
              {t("Open")}
            </ActionButton>
          ) : null
        ) : (
          (() => {
            const Actions = kindView
            return <Actions mail={mail} showPlace={openPlace} />
          })()
        )}
      </div>
    </li>
  )
}
