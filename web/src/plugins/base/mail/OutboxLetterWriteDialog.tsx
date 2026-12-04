// 人へ郵便を書くダイアログ: 受け手（ペアリングしたホストの利用者。送れないホストは薄くして訳を添える）・題・本文・画像（貼り付ける・落とす・ファイルから選ぶ。1 通 LETTER_IMAGES_MAX 枚）。
// 画像は足したときにアセットの置き場に置き、レターはその id を持つ。［送る］で送信箱のレターを送る（下書きから開いたら、その下書きを直して送る）。
// 届かなければ、レターは送信箱で下書きに戻る（送ったときには分からないので、ここでは知らせない。送った事も送信箱の状態で見せる）。
// ［キャンセル］・Esc で閉じると、書いた物があれば送信箱に下書きで入れる。題と本文は書きかけ置き場にも預け、窓を読み直したあとに同じダイアログを開くと戻る
import { type ClipboardEvent, type DragEvent, useEffect, useRef, useState } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { useActions, useAllowedOn, useCoreCatalog } from "../../../ui/view-hooks"
import { useImportAsset } from "../assets/hooks"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, controlClass, Field, Form, NO_CHOICE, Problem, RowChoices } from "../dialog-host/FormParts"
import { useAskHosts } from "../host/ui"
import { kit } from "../kit"
import { AvatarView } from "../settings/AvatarView"
import { TextArea, TextField } from "../text/TextField"
import { refusalMessage } from "../utils/refusal"
import { useAddressees } from "./addressees"
import { ImageThumbs } from "./ImageThumbs"
import { LETTER_BODY_MAX, LETTER_IMAGES_MAX, LETTER_TITLE_MAX } from "./mail"
import styles from "./OutboxLetterWrite.module.css"
import { OUTBOX_LETTER, OUTBOX_LETTER_KEEP, OUTBOX_LETTER_SEND, type OutboxLetter } from "./outbox-letter"

const AVATAR = 18
const FORM = "outbox-letter-write-form"

const isImage = (f: File) => (ASSET_MIME_TYPES as readonly string[]).includes(f.type)

export function OutboxLetterWriteDialog({ args, onClose }: DialogProps<{ addressee?: string; draft?: string }>) {
  const t = useMessages(kit)
  const text = useT()
  const catalog = useCoreCatalog()
  const { perform } = useActions()
  const put = useImportAsset()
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
  const [putting, setPutting] = useState(0) // 置き場に置いている最中の画像の数
  const [problem, setProblem] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const choose = useRef<HTMLInputElement>(null)

  // 開いたときに、ほかのホストの様子を確かめ直してもらう（受け手と、送れない訳を今の物にする）
  useEffect(() => {
    void ask({ kind: "check" }).catch(() => {})
  }, [ask])

  const picked = to === NO_CHOICE ? undefined : addressees.find(a => a.hostId === to)
  // 送れるか（受け手と題を決める前も問えるように、空の所は「-」で埋めて問う）
  const sendable = useAllowedOn(
    OUTBOX_LETTER_SEND.id,
    { addressee: picked?.hostId ?? "-", title: title.trim() || "-", body },
    draft ? { record: draft.id } : undefined,
  ).ok
  const written = title.trim() !== "" || body.trim() !== "" || images.length > 0
  const ready = !!picked && !picked.unsendable && written && putting === 0 && sendable

  // ファイルを画像として足す（画像でない物・入りきらない分は足さず、訳を出す）
  const add = async (files: readonly File[]) => {
    setProblem(null)
    const room = LETTER_IMAGES_MAX - images.length - putting
    const taken = files.filter(isImage)
    if (taken.length < files.length) setProblem(t("Only images can be added (PNG, JPEG, GIF, WebP, SVG)"))
    if (taken.length > room) setProblem(t("Up to {count} images", { count: LETTER_IMAGES_MAX }))
    const adding = taken.slice(0, Math.max(0, room))
    setPutting(n => n + adding.length)
    for (const file of adding) {
      const done = await put(file).catch(() => null)
      setPutting(n => n - 1)
      if (!done?.ok) {
        setProblem(
          done?.reason === "too-large"
            ? t("{name} is larger than 25MB", { name: file.name || t("The image") })
            : t("{name} could not be added", { name: file.name || t("The image") }),
        )
        continue
      }
      setImages(now => (now.includes(done.asset) ? now : [...now, done.asset]))
    }
  }
  const pasted = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files]
    if (files.length === 0) return
    e.preventDefault()
    void add(files)
  }
  const dropped = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return
    e.preventDefault()
    setOver(false)
    void add([...e.dataTransfer.files])
  }
  const send = () => {
    if (!picked) return
    const done = perform(
      OUTBOX_LETTER_SEND.id,
      {
        addressee: picked.hostId,
        title: title.trim() || t("Untitled letter"),
        body,
        ...(images.length ? { images: [...images] } : {}),
      },
      draft ? { record: draft.id } : undefined,
    )
    if (!done.ok) {
      setProblem(text(refusalMessage(catalog, done, kit.message("Could not send the letter"))))
      return
    }
    onClose()
  }
  // 送らずに閉じる: 書いた物があれば下書きに入れる（下書きから開いて何も変えていなければ、そのまま）
  const close = () => {
    const addressee = to === NO_CHOICE ? undefined : to
    const unchanged =
      draft !== undefined &&
      draft.addressee === addressee &&
      draft.title === title.trim() &&
      draft.body === body &&
      (draft.images ?? []).join() === images.join()
    if (written && !unchanged)
      perform(
        OUTBOX_LETTER_KEEP.id,
        {
          ...(addressee ? { addressee } : {}),
          title: title.trim(),
          body,
          ...(images.length ? { images: [...images] } : {}),
        },
        draft ? { record: draft.id } : undefined,
      )
    onClose()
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
        <div onPaste={pasted}>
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
                disabled: !!a.unsendable,
                ...(a.unsendable ? { aside: <span className={styles.why}>{text(a.unsendable)}</span> } : {}),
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
              <TextArea
                id={id}
                className={`${controlClass} ${styles.body}`}
                value={body}
                maxLength={LETTER_BODY_MAX}
                rows={6}
                onChange={e => setBody(e.target.value)}
              />
            )}
          </Field>
          <section
            className={styles.images}
            aria-label={t("Images")}
            data-over={over || undefined}
            onDragOver={e => {
              if (!e.dataTransfer.types.includes("Files")) return
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={dropped}
          >
            <span className={styles.imagesTitle}>{t("Images (paste, drop or choose a file)")}</span>
            <div className={styles.imagesRow}>
              <ImageThumbs images={images} onRemove={id => setImages(now => now.filter(i => i !== id))} />
              {images.length + putting < LETTER_IMAGES_MAX && (
                <button type="button" className={styles.add} onClick={() => choose.current?.click()}>
                  {putting > 0 ? t("Adding…") : t("+ Add an image")}
                </button>
              )}
            </div>
            <input
              ref={choose}
              type="file"
              accept={ASSET_MIME_TYPES.join(",")}
              multiple
              hidden
              onChange={e => {
                void add([...(e.target.files ?? [])])
                e.target.value = ""
              }}
            />
          </section>
          {problem && <Problem>{problem}</Problem>}
        </div>
      </Form>
    </Dialog>
  )
}
