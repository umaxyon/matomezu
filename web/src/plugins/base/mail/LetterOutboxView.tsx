// 郵便箱の画面の「送信箱」タブの中身: 左に、利用者がペアリングしたホストの利用者へ書いたレターの行（新しい順。送り先・題・時刻と、状態「送った」「下書き」）、
// 右に、選んだレターの送り先・題・本文・画像と、下書きなら届かなかった訳と［直して送る］（書くダイアログを開く）、［消す］（確かめてから）。
// 選んでいるレターは、郵便箱の画面の選んでいる郵便と同じプラグイン状態（送信箱に無い id なら、選んでいないのと同じ）
import { useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { AvatarView } from "../settings/AvatarView"
import { refusalMessage } from "../utils/refusal"
import { shownTime } from "../utils/shown-time"
import { addresseeOf, useAddressees } from "./addressees"
import { LETTER_WRITE_DIALOG } from "./dialogs"
import { LetterImages } from "./LetterImages"
import { LETTER_REMOVE, OUTBOX_LETTER, type OutboxLetter, outboxInOrder } from "./letter-outbox"
import own from "./Mail.module.css"
import { MailBody } from "./MailBody"
import styles from "./MailboxView.module.css"
import { MAILBOX_PICKED } from "./states"

const AVATAR = 14
const READER_AVATAR = 18

// 送信箱のレター（新しい順）
const outboxOf = (records: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>) =>
  outboxInOrder(Object.values((records[OUTBOX_LETTER.id] ?? {}) as Readonly<Record<string, OutboxLetter>>))

// 届かなかった訳（届かなかった結果の reason）の短い文
const UNDELIVERED_TEXT = {
  unreachable: "Could not reach that host",
  "no-window": "Could not reach that host",
  refused: "That host refused it",
  "not-accepted": "That host refused it",
} as const
const undeliveredText = (reason: string) =>
  reason in UNDELIVERED_TEXT ? UNDELIVERED_TEXT[reason as keyof typeof UNDELIVERED_TEXT] : "It did not arrive"

export function LetterOutboxRows() {
  const t = useMessages(kit)
  const letters = useMatomezuState(useShallow(s => outboxOf(s.records)))
  const addressees = useAddressees()
  const picked = usePluginState(kit, MAILBOX_PICKED)
  const setPicked = useSetPluginState(kit, MAILBOX_PICKED)
  const now = new Date()
  if (letters.length === 0) return <p className={styles.empty}>{t("No letters")}</p>
  return (
    <ul className={styles.rows}>
      {letters.map(l => {
        const to = addresseeOf(addressees, l.addressee)
        return (
          <li key={l.id} className={styles.row} data-picked={l.id === picked} data-read>
            <button
              type="button"
              className={styles.open}
              aria-current={l.id === picked}
              onClick={() => setPicked(l.id)}
            >
              <span className={styles.line}>
                <AvatarView asset={to.avatar} size={AVATAR} />
                <span className={styles.from}>{t("To {name}", { name: to.label })}</span>
                <time className={styles.time}>{shownTime(l.writtenAt, now)}</time>
              </span>
              <span className={styles.line}>
                <span className={styles.title}>{l.title}</span>
                <span className={own.letterState} data-state={l.state}>
                  {l.state === "draft" ? t("Draft") : t("Sent")}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// 選んだレター（送信箱に無ければ何も出さない）
export function LetterOutboxReader() {
  const picked = usePluginState(kit, MAILBOX_PICKED)
  const letter = useMatomezuState(s =>
    picked === NO_STATE ? undefined : (s.records[OUTBOX_LETTER.id]?.[picked] as OutboxLetter | undefined),
  )
  return letter ? <LetterReader letter={letter} /> : null
}

function LetterReader({ letter }: { letter: OutboxLetter }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, openDialog, showToast } = useActions()
  const addressees = useAddressees()
  const to = addresseeOf(addressees, letter.addressee)
  const [asking, setAsking] = useState(false)
  const remove = () => {
    setAsking(false)
    const done = perform(LETTER_REMOVE.id, {}, { record: letter.id })
    if (!done.ok)
      showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Could not remove the letter")) })
  }
  return (
    <article className={styles.letter}>
      <p className={styles.sender}>
        <AvatarView asset={to.avatar} size={READER_AVATAR} />
        <span className={styles.senderName}>{t("To {name}", { name: to.label })}</span>
        <time className={styles.sentAt}>{new Date(letter.writtenAt).toLocaleString()}</time>
      </p>
      <h3 className={styles.subject}>{letter.title}</h3>
      {letter.body && <MailBody text={letter.body} of={letter.id} />}
      {letter.images && letter.images.length > 0 && <LetterImages images={letter.images} />}
      <div className={styles.actions}>
        {letter.state === "draft" && (
          <p className={own.gone}>{letter.undelivered ? t(undeliveredText(letter.undelivered)) : t("Not sent yet")}</p>
        )}
        <div className={own.buttons}>
          {letter.state === "draft" && (
            <ActionButton primary onClick={() => openDialog(LETTER_WRITE_DIALOG.id, { draft: letter.id })}>
              {t("Fix and send")}
            </ActionButton>
          )}
          <ActionButton danger onClick={() => setAsking(true)}>
            {t("Remove")}
          </ActionButton>
        </div>
      </div>
      {asking && (
        <Confirm
          message={t("Remove this letter?")}
          ok={t("Remove")}
          cancel={t("Cancel")}
          onOk={remove}
          onCancel={() => setAsking(false)}
        />
      )}
    </article>
  )
}
