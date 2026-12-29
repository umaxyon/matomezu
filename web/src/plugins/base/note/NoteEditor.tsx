// 付けた伝言のスタンド: 送り先を読むだけの 1 行（替えるなら消して付け直す）、送り先が空室ならその理由、文のテキストForm、消えるまでの見込み、「読んだら消す」（押すとすぐ変える）、
// 「再送」（文を変えたら押せる。空室なら押せない）・「隠す」か「表示」（読まれていない間）・「消す」を並べる
import { useRef } from "react"
import type { Annotation } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { ItemPage } from "../../../core/placed"
import type { NO_PAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useResetPluginState, useSetPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useHoldUnfinished } from "../../../ui/unfinished-hooks"
import { useUserSetting } from "../../../ui/view-hooks"
import { ImageThumbs } from "../image-attach/ImageThumbs"
import { kit } from "../kit"
import { useWorkroomRows } from "../participant/hooks"
import { NO_OCCUPANT } from "../participant/rows"
import { AnchorFocus } from "../stand/anchors"
import { EmojiText } from "../text/EmojiText"
import { lastAnchor } from "../utils/anchors"
import { useAnnotationAllowed, usePerformOrToast } from "../utils/annotation-hooks"
import { useAnnotationEditLock } from "../utils/useEditLock"
import { useNow } from "../utils/useNow"
import { NOTE_REMOVE, NOTE_UPDATE } from "./actions"
import { expiryOutlook, hoursAndMinutes, NOTE_EXPIRY } from "./expiry"
import { CannotSend, GrowingText, NoteOver, RemoveOnRead } from "./NoteForm"
import form from "./NoteForm.module.css"
import { NoteRequestChosen, NoteRequestTitle } from "./NoteRequestView"
import styles from "./NoteStand.module.css"
import { NoteStandBox } from "./NoteStandBox"
import { imageRemoved, imagesAdded, type NoteProps } from "./note"
import { noteToOf, unfinishedOnOf } from "./note-on"
import { NOTE_STAND, type NoteStandState, withImageBatch } from "./note-stand"
import { RecipientLine } from "./Recipient"
import { NOTE_SEND, noteEdit, noteSendOf } from "./send"

// 付けた伝言: 文を直して再送する。隠す・表示と消すは押したときに変える。文を変えてから閉じるまで、伝言に編集ロックを掛ける
export function NoteEditor({
  stand,
  note,
  page,
}: {
  stand: NoteStandState
  note: Annotation
  page: ItemPage | typeof NO_PAGE
}) {
  const { id, anchors } = note
  const props = note.props as NoteProps
  const t = useMessages(kit)
  const set = useSetPluginState(kit, NOTE_STAND)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const run = usePerformOrToast(kit.message("The note was refused"))
  const send = useCommand(NOTE_SEND.id)
  const to = noteToOf(stand.on)
  const update = useAnnotationAllowed(NOTE_UPDATE.id, { note: id }, to)
  const updatable = update.ok
  const removable = useAnnotationAllowed(NOTE_REMOVE.id, { note: id }, to).ok
  // ビジターの窓では、文だけを見せる（書く所・消える見込み・ボタンは出さない）
  const viewOnly = !update.ok && update.hidden
  // 直している文は書きかけ置き場にも預ける（読み直したあと、同じ伝言を開くと戻る）
  const { text, images, changed: edits } = noteEdit(stand, props)
  const written = edits || stand.putting !== undefined
  const setText = (v: string) => set({ ...stand, text: v })
  useHoldUnfinished(kit, { on: unfinishedOnOf(stand.on), form: `note:${id}` }, props.text, text, setText)
  const change = useUpdatePluginState(kit, NOTE_STAND)
  const latest = useRef(stand)
  latest.current = stand
  const imagesNow = () => latest.current.images ?? props.images
  const edited = stand.text !== undefined || stand.images !== undefined || stand.putting !== undefined
  useAnnotationEditLock(to, edited ? [id] : [])
  const changed = updatable && send.enabled && noteSendOf(stand, note, page) !== null
  // 送り先が空室なら、送り直せない（理由を出す）
  const vacant = !useWorkroomRows().some(r => r.room.id === props.workroom && r.participant !== NO_OCCUPANT)
  const toggleBubble = () => {
    const bubble = !props.bubble
    if (run(NOTE_UPDATE.id, { note: id, bubble }, to) && !bubble) reset()
  }
  const remove = () => {
    if (run(NOTE_REMOVE.id, { note: id }, to)) reset()
  }
  return (
    <>
      <AnchorFocus anchors={anchors} />
      <NoteStandBox anchor={lastAnchor(anchors)} written={written} label={t("Note")}>
        {props.request && <NoteRequestTitle request={props.request} />}
        <RecipientLine workroom={props.workroom} />
        {props.request && <NoteRequestChosen on={stand.on} request={props.request} />}
        {viewOnly ? (
          <>
            <p className={styles.viewOnly}>
              <EmojiText text={props.text} />
            </p>
            {props.images && <ImageThumbs images={props.images} />}
          </>
        ) : (
          <>
            {vacant && <CannotSend reason={t("Vacant room")} />}
            <GrowingText
              value={text}
              onChange={setText}
              images={images}
              // 置き終えたときの状態に足す（置く間に書いた文を消さない）。閉じたか、ほかの伝言を開いていれば足さない
              onImagesAdded={(added, batch) =>
                change(now =>
                  now !== NO_STATE && now.putting?.includes(batch)
                    ? { ...now, images: imagesAdded(now.images ?? props.images, added) }
                    : now,
                )
              }
              onImageBatch={(batch, running) =>
                change(now => (now === NO_STATE ? now : withImageBatch(now, batch, running)))
              }
              onImageRemove={asset => set({ ...latest.current, images: imageRemoved(imagesNow(), asset) })}
              placeholder={t(updatable ? "Note… (screenshots can be pasted)" : "Note…")}
              label={t("Note")}
              readOnly={!updatable}
            />
            <NoteOver text={text} />
            <ExpiryNote props={props} />
            <div className={styles.foot}>
              <RemoveOnRead
                checked={props.removeOnRead}
                disabled={!updatable}
                onChange={removeOnRead => run(NOTE_UPDATE.id, { note: id, removeOnRead }, to)}
              />
              <div className={form.buttons}>
                <button type="button" className={form.primary} disabled={!changed} onClick={() => send.run()}>
                  {t("Resend")}
                </button>
                {props.readAt === undefined && (
                  <button type="button" className={form.button} disabled={!updatable} onClick={toggleBubble}>
                    {t(props.bubble ? "Hide" : "Show")}
                  </button>
                )}
                <button type="button" className={form.danger} disabled={!removable} onClick={remove}>
                  {t("Remove")}
                </button>
              </div>
            </div>
          </>
        )}
      </NoteStandBox>
    </>
  )
}

// 読まれた伝言が消えるまでの見込み（読んだら消す伝言なら、まもなく消える。ほかは、まだ利用者トリガートークが無ければ利用者トリガートークからの時間。数え始めたら残りで、30 秒ごとに見直す。消さない設定なら出さない）
function ExpiryNote({ props }: { props: NoteProps }) {
  const t = useMessages(kit)
  const choice = useUserSetting(NOTE_EXPIRY.id)
  const now = new Date(useNow(30_000))
  const outlook = expiryOutlook(props, choice, now)
  if (!outlook) return null
  const time = (minutes: number) => {
    const { h, m } = hoursAndMinutes(minutes)
    if (h === 0) return t("{n} min", { n: m })
    return m === 0 ? t("{h} h", { h }) : t("{h} h {m} min", { h, m })
  }
  const text =
    outlook.kind === "after-talk"
      ? outlook.minutes === 0
        ? t("Removed as soon as you talk to AI")
        : t("Removed {time} after you talk to AI", { time: time(outlook.minutes) })
      : outlook.minutes === 0
        ? t("Read by AI. Removed soon")
        : t("Read by AI. Removed in {time}", { time: time(outlook.minutes) })
  return (
    <p className={styles.expiry} data-note-expiry>
      {text}
    </p>
  )
}
