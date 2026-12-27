// 郵便箱の画面の「送信箱」タブの中身: 左に、利用者がペアリングしたホストの利用者へ書いたレターの行（新しい順。受け手・題・時刻と、状態「送った」「下書き」）、
// 右に、選んだレターの受け手・題・本文・画像と、下書きなら届かなかった訳と［直して送る］（書くダイアログを開く。届いたか分からない物には、同じ中身のまま送る［もう一度送る］も）、［消す］（確かめてから）。
// 選んでいるレターは、郵便箱の画面の選んでいる郵便と同じプラグイン状態（送信箱に無い id なら、選んでいないのと同じ）
import { useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { PROBE_ARG, useActions, useAllowedOn, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton } from "../dialog-host/FormParts"
import { ImageThumbs } from "../image-attach/ImageThumbs"
import { kit } from "../kit"
import { NO_AVATAR } from "../settings"
import { AvatarView } from "../settings/AvatarView"
import { refusalToast } from "../utils/refusal"
import { dateTimeText, shownTime } from "../utils/shown-time"
import { useCanSend } from "../window-io/hooks"
import { AttachmentCard } from "./AttachmentCard"
import { type Addressee, addresseeOf, useAddressees } from "./addressees"
import { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
import own from "./Mail.module.css"
import { MailBody } from "./MailBody"
import styles from "./MailboxView.module.css"
import {
  OUTBOX_LETTER,
  OUTBOX_LETTER_KEEP,
  OUTBOX_LETTER_REMOVE,
  OUTBOX_LETTER_SEND,
  type OutboxLetter,
  outboxInOrder,
} from "./outbox-letter"
import { MAILBOX_PICKED } from "./states"

const AVATAR = 14
const READER_AVATAR = 18

// 送信箱のレター（新しい順）
const outboxOf = (records: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>) =>
  outboxInOrder(Object.values((records[OUTBOX_LETTER.id] ?? {}) as Readonly<Record<string, OutboxLetter>>))

// 届かなかった訳（届かなかった結果の reason）の短い文。「届きませんでした」の下の行に出す
const UNDELIVERED_TEXT = {
  unreachable: "Could not reach that host",
  "no-window": "Could not reach that host",
  refused: "That host refused it",
  "not-accepted": "That host refused it",
  "no-answer": "That host did not answer",
} as const
const undeliveredText = (reason: string) =>
  reason in UNDELIVERED_TEXT ? UNDELIVERED_TEXT[reason as keyof typeof UNDELIVERED_TEXT] : undefined

// レターの受け手（下書きでまだ選んでいなければ undefined）
const shownAddressee = (addressees: readonly Addressee[], hostId: string | undefined): Addressee | undefined =>
  hostId === undefined ? undefined : addresseeOf(addressees, hostId)

export function OutboxLetterRows({ onRead }: { onRead: () => void }) {
  const { lang } = useSettings()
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
        const to = shownAddressee(addressees, l.addressee)
        return (
          <li key={l.id} className={styles.row} data-picked={l.id === picked} data-read>
            <button
              type="button"
              className={styles.open}
              aria-current={l.id === picked}
              onClick={() => {
                onRead()
                setPicked(l.id)
              }}
            >
              <span className={styles.line}>
                <AvatarView asset={to?.avatar ?? NO_AVATAR} size={AVATAR} />
                <span className={styles.from}>{to ? t("To {name}", { name: to.label }) : t("No addressee yet")}</span>
                <time className={styles.time}>{shownTime(l.writtenAt, now, lang)}</time>
              </span>
              <span className={styles.line}>
                <span className={styles.title}>{l.title || t("No title")}</span>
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
export function OutboxLetterReader() {
  const picked = usePluginState(kit, MAILBOX_PICKED)
  const letter = useMatomezuState(s =>
    picked === NO_STATE ? undefined : (s.records[OUTBOX_LETTER.id]?.[picked] as OutboxLetter | undefined),
  )
  return letter ? <LetterReader letter={letter} /> : null
}

function LetterReader({ letter }: { letter: OutboxLetter }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const canSend = useCanSend()
  const catalog = useCoreCatalog()
  const { perform, openDialog, showToast } = useActions()
  const addressees = useAddressees()
  const to = shownAddressee(addressees, letter.addressee)
  const [asking, setAsking] = useState(false)
  const why = letter.undelivered ? undeliveredText(letter.undelivered) : undefined
  const removable = useAllowedOn(OUTBOX_LETTER_REMOVE.id, {}, { record: letter.id }).ok
  const fixable = useAllowedOn(OUTBOX_LETTER_KEEP.id, { title: PROBE_ARG, body: PROBE_ARG }, { record: letter.id }).ok
  // 届いたか分からない下書きを、同じ中身のまま送り直す引数（送り先が無ければ undefined）
  const again =
    letter.state === "draft" && letter.unanswered && letter.addressee
      ? {
          addressee: letter.addressee,
          title: letter.title,
          body: letter.body,
          ...(letter.images ? { images: letter.images } : {}),
          ...(letter.attachment ? { attachment: letter.attachment } : {}),
        }
      : undefined
  const sendable = useAllowedOn(
    OUTBOX_LETTER_SEND.id,
    { addressee: PROBE_ARG, title: PROBE_ARG, body: PROBE_ARG },
    { record: letter.id },
  ).ok
  const sendAgain = () => {
    if (!again) return
    const done = perform(OUTBOX_LETTER_SEND.id, again, { record: letter.id })
    if (!done.ok) showToast(refusalToast(catalog, done, kit.message("Could not send the letter")))
  }
  const remove = () => {
    setAsking(false)
    const done = perform(OUTBOX_LETTER_REMOVE.id, {}, { record: letter.id })
    if (!done.ok) showToast(refusalToast(catalog, done, kit.message("Could not remove the letter")))
  }
  return (
    <article className={styles.letter}>
      <p className={styles.sender}>
        <AvatarView asset={to?.avatar ?? NO_AVATAR} size={READER_AVATAR} />
        <span className={styles.senderName}>{to ? t("To {name}", { name: to.label }) : t("No addressee yet")}</span>
        <time className={styles.sentAt}>{dateTimeText(letter.writtenAt, lang)}</time>
      </p>
      <h3 className={styles.subject}>{letter.title || t("No title")}</h3>
      {letter.body && <MailBody text={letter.body} of={letter.id} />}
      {letter.images && letter.images.length > 0 && <ImageThumbs images={letter.images} />}
      {letter.attachment && (
        <div className={own.images}>
          <AttachmentCard attachment={letter.attachment} />
        </div>
      )}
      <div className={styles.actions}>
        {letter.state === "draft" && (
          <p className={own.gone}>
            {letter.unanswered
              ? t("It may have arrived")
              : letter.undelivered
                ? t("It did not arrive")
                : t("Not sent yet")}
            {why && (
              <>
                <br />
                {t(why)}
              </>
            )}
          </p>
        )}
        <div className={own.buttons}>
          {again && (
            <ActionButton primary disabled={!canSend || !sendable || !to?.sendable} onClick={sendAgain}>
              {t("Send again")}
            </ActionButton>
          )}
          {letter.state === "draft" && (
            <ActionButton
              primary={!again}
              disabled={!fixable}
              onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { draft: letter.id })}
            >
              {t("Fix and send")}
            </ActionButton>
          )}
          <ActionButton danger disabled={!removable} onClick={() => setAsking(true)}>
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
