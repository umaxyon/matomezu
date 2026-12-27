// 人へ郵便を書くダイアログ: 受け手（ペアリングしたホストの利用者。送れないホストは薄くして訳を添える）・題・本文・画像（本文のテキストエリアに貼る・落とすか、［添付＋］で選ぶ。1 通 LETTER_IMAGES_MAX 枚。ImageTextArea）。
// 画像は足したときにアセットの置き場に置き、レターはその id を持つ。［送る］で送信箱のレターを送る（下書きから開いたら、その下書きを直して送る）。
// 届かなければ、レターは送信箱で下書きに戻る（送ったときには分からないので、ここでは知らせない。送った事も送信箱の状態で見せる）。
// ［キャンセル］・Esc で閉じると、書いた物があれば送信箱に下書きで入れる。題と本文は書きかけ置き場にも預け、窓を読み直したあとに同じダイアログを開くと戻る
import { useEffect, useEffectEvent, useState } from "react"
import { SENT_TO_HOST } from "../../../store/actions"
import { useCommand } from "../../../ui/commands"
import { useMessages, useT } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { PROBE_ARG, useActions, useAllowedOn, useCoreCatalog } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, controlClass, Field, Form, NO_CHOICE, Problem, RowChoices } from "../dialog-host/FormParts"
import { useAskHosts } from "../host/hooks"
import { ImageTextArea } from "../image-attach/ImageTextArea"
import { withAdded } from "../image-attach/image-adding"
import { kit } from "../kit"
import { LIBRARY_ATTACHED_CHOOSE } from "../library"
import { AvatarView } from "../settings/AvatarView"
import { TextField } from "../text/TextField"
import { refusalMessage } from "../utils/refusal"
import { useCanSend } from "../window-io/hooks"
import { AttachmentToSend } from "./AttachmentToSend"
import { useAddressees } from "./addressees"
import { usePackAttachment } from "./hooks"
import { LETTER_BODY_MAX, LETTER_IMAGES_MAX, LETTER_TITLE_MAX } from "./mail"
import styles from "./OutboxLetterWrite.module.css"
import {
  OUTBOX_LETTER,
  OUTBOX_LETTER_KEEP,
  OUTBOX_LETTER_SEND,
  type OutboxLetter,
  sameLetterContents,
} from "./outbox-letter"
import { LETTER_WRITE_ON } from "./write-commands"

const AVATAR = 18
const FORM = "outbox-letter-write-form"

export function OutboxLetterWriteDialog({
  args,
  onClose,
}: DialogProps<{ addressee?: string; draft?: string; entry?: string }>) {
  const t = useMessages(kit)
  const text = useT()
  const catalog = useCoreCatalog()
  const { perform } = useActions()
  const addressees = useAddressees()
  const ask = useAskHosts()
  const draft = useMatomezuState(s =>
    args.draft === undefined ? undefined : (s.records[OUTBOX_LETTER.id]?.[args.draft] as OutboxLetter | undefined),
  )
  const [to, setTo] = useState<string | typeof NO_CHOICE>(draft?.addressee ?? args.addressee ?? NO_CHOICE)
  // 題と本文は書きかけ置き場にも預ける（読み直したあと、同じ郵便を書くダイアログを開くと戻る）
  const on = draft ? { record: { kind: OUTBOX_LETTER.id, id: draft.id } } : undefined
  const [title, setTitle] = useUnfinishedText(kit, { ...(on ? { on } : {}), form: "title" }, draft?.title ?? "")
  const [body, setBody] = useUnfinishedText(kit, { ...(on ? { on } : {}), form: "body" }, draft?.body ?? "")
  const [images, setImages] = useState<readonly string[]>(draft?.images ?? [])
  const [attachment, setAttachment] = useState(draft?.attachment)
  const [packing, setPacking] = useState(false) // 添える物を常駐がまとめている間（終わるまで送らない）
  const [putting, setPutting] = useState(0) // 置き場に置いている最中の画像の数（置き終えるまで送らない）
  const [problem, setProblem] = useState<string | null>(null) // 送れなかった訳

  // 開いたときに、ほかのホストの様子を確かめ直してもらう（受け手と、送れない訳を今の物にする）
  useEffect(() => {
    void ask({ kind: "check" }).catch(() => {})
  }, [ask])

  const pack = usePackAttachment()
  const attach = useEffectEvent(async (entry: string) => {
    setPacking(true)
    setProblem(null)
    const got = await pack(entry)
    setPacking(false)
    if ("problem" in got) setProblem(text(got.problem))
    else setAttachment(got.attachment)
  })
  const { entry } = args
  useEffect(() => {
    if (entry !== undefined) void attach(entry)
  }, [entry])

  const picked = to === NO_CHOICE ? undefined : addressees.find(a => a.hostId === to)
  // 送れるか（受け手と題を決める前も問えるように、空の所は PROBE_ARG で埋めて問う）
  const sendable = useAllowedOn(
    OUTBOX_LETTER_SEND.id,
    { addressee: picked?.hostId ?? PROBE_ARG, title: title.trim() || PROBE_ARG, body },
    draft ? { record: draft.id } : undefined,
  ).ok
  const canSend = useCanSend()
  const written = title.trim() !== "" || body.trim() !== "" || images.length > 0 || attachment !== undefined
  const ready = !!picked && picked.sendable && written && putting === 0 && !packing && sendable && canSend

  const send = () => {
    if (!picked) return
    const done = perform(
      OUTBOX_LETTER_SEND.id,
      {
        addressee: picked.hostId,
        title: title.trim() || attachment?.title.slice(0, LETTER_TITLE_MAX) || t("Untitled letter"),
        body,
        ...(images.length ? { images: [...images] } : {}),
        ...(attachment ? { attachment } : {}),
      },
      draft ? { record: draft.id } : undefined,
    )
    if (!done.ok) {
      setProblem(text(refusalMessage(catalog, done, kit.message("Could not send the letter"))))
      return
    }
    onClose()
  }
  // 書いた物があれば下書きに入れて、その id を返す（下書きから開いて何も変えていなければ、そのままの id。書いた物が無ければ id は無い）。入れられなければ、断り
  const keep = () => {
    const addressee = to === NO_CHOICE ? undefined : to
    const unchanged =
      draft !== undefined &&
      sameLetterContents(draft, { addressee, title: title.trim(), body, images: [...images], attachment })
    if (!written || unchanged) return { ok: true, ...(draft ? { id: draft.id } : {}) } as const
    const kept = perform(
      OUTBOX_LETTER_KEEP.id,
      {
        ...(addressee ? { addressee } : {}),
        title: title.trim(),
        body,
        ...(images.length ? { images: [...images] } : {}),
        ...(attachment ? { attachment } : {}),
      },
      draft ? { record: draft.id } : undefined,
    )
    if (!kept.ok) return kept
    // レターは画面がいつも持つので、常駐に送って待つ（SENT_TO_HOST）事は無い
    return { ok: true, ...(kept.result && kept.result !== SENT_TO_HOST ? { id: kept.result.letter } : {}) } as const
  }
  // 送らずに閉じる
  const close = () => {
    keep()
    onClose()
  }
  // 書庫の物を添える: 書いた物を下書きに入れて閉じ、書庫で選ぶ（選ぶか取消すと、その下書きでこのダイアログに戻る）
  const choosing = useCommand(LIBRARY_ATTACHED_CHOOSE.id)
  const chooseInLibrary = () => {
    const kept = keep()
    if (!kept.ok) {
      setProblem(text(refusalMessage(catalog, kept, kit.message("Could not keep the letter as a draft"))))
      return
    }
    onClose()
    choosing.run({
      command: LETTER_WRITE_ON.id,
      args: { ...(kept.id === undefined ? {} : { draft: kept.id }), ...(to === NO_CHOICE ? {} : { addressee: to }) },
    })
  }

  return (
    <Dialog
      title={draft ? t("Send the draft again") : t("Write mail")}
      width={480}
      onClose={close}
      actions={
        <>
          <ActionButton onClick={close}>{t("Cancel")}</ActionButton>
          <ActionButton form={FORM} primary disabled={!ready}>
            {t("Send")}
          </ActionButton>
        </>
      }
    >
      <Form id={FORM} ready={ready} onSubmit={send}>
        <div>
          <span className={styles.label}>{t("Send to")}</span>
          {addressees.length === 0 ? (
            <p className={styles.none}>{t("No paired host to send to")}</p>
          ) : (
            <RowChoices
              label={t("Send to")}
              clearable
              value={to}
              onChange={setTo}
              options={addressees.map(a => ({
                value: a.hostId,
                label: a.label,
                icon: <AvatarView asset={a.avatar} size={AVATAR} />,
                disabled: !a.sendable,
                ...(!a.sendable ? { aside: <span className={styles.why}>{text(a.unsendable)}</span> } : {}),
              }))}
            />
          )}
          <Field label={t("Letter title")}>
            {id => (
              <TextField
                id={id}
                className={controlClass}
                value={title}
                maxLength={LETTER_TITLE_MAX}
                onChange={e => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Body")}>
            {id => (
              <ImageTextArea
                id={id}
                className={`${controlClass} ${styles.body}`}
                value={body}
                maxLength={LETTER_BODY_MAX}
                rows={6}
                onChange={e => setBody(e.target.value)}
                images={images}
                max={LETTER_IMAGES_MAX}
                onAdded={added => setImages(now => withAdded(now, added))}
                onRemove={asset => setImages(now => now.filter(i => i !== asset))}
                onPutting={setPutting}
                onLibrary={chooseInLibrary}
                attachBusy={putting > 0 || packing}
              />
            )}
          </Field>
          {packing && <p className={styles.none}>{t("Attaching…")}</p>}
          {attachment && (
            <AttachmentToSend
              attachment={attachment}
              addressee={picked?.hostId}
              onRemove={() => setAttachment(undefined)}
            />
          )}
          {problem && <Problem>{problem}</Problem>}
        </div>
      </Form>
    </Dialog>
  )
}
