// 新しく書く伝言のスタンド。上にタブ（管理者経由・個別指示）を出す。
// 管理者経由は、宛先の管理者の 1 行と、ワンタッチ操作の管理者への伝言のボタン（押すとその文言に本文と画像を添えて管理者へ伝える）。
// 個別指示は、書きかけがあれば操作と一緒に選んだ送り先へ伝言を付ける。レコードへのワンタッチ操作のボタン、送り先（ワークルームの鳥と名前の縦の並び。空室・管理者・ワンタッチ操作の印を添える。3 行半より多ければ並びの中で送り、
// 選んだ行が見えるように開く）、選んだ送り先へのワンタッチ操作のボタン（QuickTabs.tsx）。
// その下に、どちらのタブでも、文のテキストForm、「読んだら消す」（開いたときはオン。文を書くと押せる）、「示す」（文が空か、四角で囲んだ字の引用のままの間だけ押せ、マークを付ける）と「伝言」（文を書くと押せ、伝言を付ける。Mod+Enter と同じコマンド note-send）を並べる。
// 送り先が空室か、管理者経由で管理者がいなければ、理由を出し、示すも伝言も押せない。
// 書いている間は、付ける先（スパンならそのページ。レコードの伝言なら掛けない）に編集ロックを掛ける
import { useEffect, useRef, useState } from "react"
import { type Anchors, isIdAnchor } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { ItemPage } from "../../../core/placed"
import type { NO_PAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useResetPluginState, useSetPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { type RowChoice, RowChoices } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { MARK_ADD } from "../mark"
import { BirdFaceView } from "../participant/BirdFaceView"
import { NO_OCCUPANT } from "../participant/rows"
import { TourAISchema } from "../participant/tour-ai"
import { useSettleAnchors } from "../stand/anchor-context"
import { AnchorFocus, AnchorFrame } from "../stand/anchors"
import { EmojiText } from "../text/EmojiText"
import { useLastMade } from "../usage-tour/last-made"
import { BIRD_TOLD_LANDMARK, TELL_STAND_LANDMARK } from "../usage-tour/page-tour-landmarks"
import {
  NOTE_HAND_DIRECT_LANDMARK,
  NOTE_PRACTICE_RECIPIENT_LANDMARK,
  NOTE_SEND_BUTTON_LANDMARK,
} from "../usage-tour/press-landmarks"
import { NOT_MADE } from "../usage-tour/usage-tour"
import { lastAnchor } from "../utils/anchors"
import { useAnnotationAllowed, useReadToldIds } from "../utils/annotation-hooks"
import { refusalToast } from "../utils/refusal"
import { TextAround } from "../utils/TextAround"
import { useAnnotationEditLock } from "../utils/useEditLock"
import { useCanSend } from "../window-io/hooks"
import { CannotSend, GrowingText, NoteOver, RemoveOnRead } from "./NoteForm"
import form from "./NoteForm.module.css"
import { NoteRequestChoices, NoteRequestTitle } from "./NoteRequestView"
import styles from "./NoteStand.module.css"
import { NoteStandBox } from "./NoteStandBox"
import { useNewNoteRecipient } from "./new-note-recipient"
import { imageRemoved, imagesAdded } from "./note"
import { isRecordOn, noteToOf } from "./note-on"
import { isNewNote, type NewNoteState, NO_RECIPIENT, NOTE_STAND, withImageBatch } from "./note-stand"
import { useHoldNote } from "./note-unfinished"
import { AdminNoteButtons, NoteTabs, QuickPerformButtons, useQuickActions } from "./QuickTabs"
import { RECIPIENT_FACE } from "./Recipient"
import { RecipientBird } from "./RecipientBird"
import { useRunOnNote, useScreenRecord } from "./screen-note"
import { NOTE_SEND, noteSendOf, quickNoteOf } from "./send"

// 新しく書く伝言: 送り先・文・示す・伝言。付ける先の今の物 anchors（newNoteAnchors。最後の物のそばに出す）に付ける（レコードの伝言なら page は NO_PAGE）
export function NewNote({
  stand,
  page,
  anchors,
}: {
  stand: NewNoteState
  page: ItemPage | typeof NO_PAGE
  anchors: Anchors
}) {
  const t = useMessages(kit)
  const canSend = useCanSend()
  const set = useSetPluginState(kit, NOTE_STAND)
  const update = useUpdatePluginState(kit, NOTE_STAND)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const send = useCommand(NOTE_SEND.id)
  const told = useLandmarkRef<HTMLDivElement>(BIRD_TOLD_LANDMARK.id)
  const standLandmark = useLandmarkRef<HTMLDivElement>(TELL_STAND_LANDMARK.id)
  const screenRecord = useScreenRecord(stand.on)
  const run = useRunOnNote(stand.on, screenRecord, kit.message("The mark was refused"))
  const quick = useQuickActions(stand.on)
  const { tab, recipient, vacant, vacancy, rows, admin, chooseTab, chooseRecipient, rememberRecipient } =
    useNewNoteRecipient(stand) // 書きかけを戻す useHoldNote より前に呼ぶ（後だと、戻した文を消す）
  // 個別指示のワンタッチ操作を行えたら、鳥が飛び去ってからスタンドを閉じる（鳥がいなければすぐ閉じる）
  const [leaving, setLeaving] = useState(false)
  // 画面レコードがまだ無い画面では、利用者がいつも付けられる（作るのと 1 つのアクションバルクで行う）
  const to = noteToOf(stand.on, screenRecord)
  useSettleAnchors(stand.anchors, useReadToldIds(to))
  const allowed = useAnnotationAllowed(MARK_ADD.id, { workroom: recipient, anchors: [...anchors] }, to).ok
  const markable = to === undefined || allowed
  // スパンに書いている間は、そのページに掛ける（字が消えて付ける所が無くならない）。レコードとブックの伝言は、付ける物がページの物でないので掛けない
  useAnnotationEditLock(
    to,
    to === undefined || typeof to === "object" ? [] : [...new Set(anchors.map(a => (isIdAnchor(a) ? a : to)))],
  )
  // 文は書きかけ置き場にも預ける（読み直したあと、同じ所で新しい伝言を書き始めると戻る）
  const text = stand.text
  // 今の状態に文だけを足す（書きかけを戻すとき、同じ描画のあとに useNewNoteRecipient が書いた送り先を、描いたときの物へ戻さない）
  const setText = (text: string) => update(now => (now !== NO_STATE && isNewNote(now) ? { ...now, text } : now))
  useHoldNote(stand, "", text, setText)
  const images = stand.images ?? []
  const latest = useRef(stand)
  latest.current = stand
  const putting = stand.putting !== undefined
  const written = text.trim() !== "" || images.length > 0 || putting
  const pointable = !written || (images.length === 0 && !putting && text === stand.quote) // 文が空か、囲んだ字の引用のまま
  const ready = noteSendOf(stand, undefined, page) !== null
  const point = () => {
    if (!run(MARK_ADD.id, { workroom: recipient, anchors: [...anchors] })) return
    rememberRecipient()
    reset()
  }
  // ボタンの文言を先頭に置き、本文と画像も通常の伝言と同じように送る
  const catalog = useCoreCatalog()
  const { performConfirmed, showToast } = useActions()
  const [sending, setSending] = useState(false)
  const sendQuick = async (note: NonNullable<ReturnType<typeof quickNoteOf>>) => {
    setSending(true)
    const done = await performConfirmed(note.action, note.args, note.on)
    setSending(false)
    if (!done.ok) {
      showToast(refusalToast(catalog, done, kit.message("The note was refused")))
      return
    }
    // 呼び出しの結果を待つ間に書き足した文や別のスタンドは閉じない
    if (tab === "direct" && bird && latest.current === stand) setLeaving(true)
    else update(current => (current === stand ? NO_STATE : current))
  }
  // 使い方のツアーが押させる所: 送るボタンと、練習用の AI の行・その AI に作業を渡すボタン
  const tourAI = useLastMade(TourAISchema)
  const practice = tourAI === NOT_MADE ? undefined : tourAI.workroom
  const sendButton = useLandmarkRef<HTMLButtonElement>(NOTE_SEND_BUTTON_LANDMARK.id)
  const toPractice = useLandmarkRef<HTMLLabelElement>(NOTE_PRACTICE_RECIPIENT_LANDMARK.id)
  const handDirect = useLandmarkRef<HTMLButtonElement>(NOTE_HAND_DIRECT_LANDMARK.id)
  const room = rows.find(r => r.room.id === recipient)?.room
  // 送り先の行の名前: 空室・管理者・ワンタッチ操作が添える役（チケットの担当など）を括弧で添える
  const nameOf = (r: (typeof rows)[number]) => {
    const role = quick.role(r.room.id)
    const name = role ? t("{name} ({role})", { name: r.room.name, role: { message: role } }) : r.room.name
    return r.participant === NO_OCCUPANT
      ? t("{name} (vacant)", { name })
      : r.room.id === admin
        ? t("{name} (administrator)", { name })
        : name
  }
  const adminRow = rows.find(r => r.room.id === admin)
  const bird = room && !vacant && !stand.noBird ? room : undefined
  // 空室でもチケットの操作は行える。伝言を送れないときは書きかけを残す
  const directNote =
    written && !vacant ? (label: string) => (sending ? null : quickNoteOf(stand, recipient, label)) : undefined
  const done = (note: ReturnType<typeof quickNoteOf> | undefined) => {
    if (note) return sendQuick(note)
    if (written) return
    if (bird) setLeaving(true)
    else reset()
  }
  return (
    <>
      {bird && (
        <RecipientBird
          key={bird.id}
          anchor={lastAnchor(anchors)}
          room={bird}
          landed={stand.landed === bird.id}
          leaving={leaving}
          onGone={reset}
        />
      )}
      {!leaving && <AnchorFocus anchors={anchors} />}
      {!leaving && (
        <AnchorFrame anchor={lastAnchor(anchors)} className={styles.told}>
          <div ref={told} className={styles.toldWithBird} />
        </AnchorFrame>
      )}
      {!leaving && (
        <NoteStandBox anchor={lastAnchor(anchors)} written={written} label={t("Tell AI")} landmark={standLandmark}>
          {stand.request && <NoteRequestTitle request={stand.request} />}
          <NoteTabs tab={tab} onChange={chooseTab} />
          {tab === "admin" ? (
            <>
              {adminRow && (
                <p className={styles.line}>
                  <BirdFaceView bird={adminRow.room.bird} palette={adminRow.room.palette} size={RECIPIENT_FACE} />
                  <TextAround text={t("To: {name}")} part="name">
                    <span>
                      <EmojiText text={nameOf(adminRow)} />
                    </span>
                  </TextAround>
                </p>
              )}
              <AdminNoteButtons
                notes={quick.admin}
                text={text}
                noteFor={label =>
                  sending || vacancy !== undefined || admin === undefined ? null : quickNoteOf(stand, admin, label)
                }
                onNote={sendQuick}
              />
            </>
          ) : (
            <>
              {isRecordOn(stand.on) && (
                <QuickPerformButtons
                  buttons={quick.record}
                  record={stand.on.record}
                  text={text}
                  noteFor={directNote}
                  onDone={done}
                />
              )}
              {rows.length === 0 ? (
                <p className={styles.none} role="status">
                  {t("There is no workroom")}
                </p>
              ) : (
                <Recipients
                  value={recipient}
                  onChange={chooseRecipient}
                  options={rows.map(r => ({
                    value: r.room.id,
                    ref: r.room.id === practice && recipient !== practice ? toPractice : undefined,
                    label: nameOf(r),
                    icon: <BirdFaceView bird={r.room.bird} palette={r.room.palette} size={RECIPIENT_FACE} />,
                  }))}
                />
              )}
              {isRecordOn(stand.on) && recipient !== NO_RECIPIENT && (
                <QuickPerformButtons
                  key={recipient}
                  buttons={quick.workroom(recipient)}
                  handRef={recipient === practice ? handDirect : undefined}
                  record={stand.on.record}
                  text={text}
                  noteFor={directNote}
                  onDone={done}
                />
              )}
            </>
          )}
          {stand.request && (
            <NoteRequestChoices
              on={stand.on}
              request={stand.request}
              onChange={request => set({ ...latest.current, request })}
            />
          )}
          {vacancy && <CannotSend reason={vacancy} />}
          <GrowingText
            value={text}
            onChange={setText}
            images={images}
            // 置き終えたときの状態に足す（置く間に書いた文を消さない）。閉じたか、ほかの物に書き始めていれば足さない
            onImagesAdded={(added, batch) =>
              update(now =>
                now !== NO_STATE && now.putting?.includes(batch)
                  ? { ...now, images: imagesAdded(now.images, added) }
                  : now,
              )
            }
            onImageBatch={(batch, running) =>
              update(now => (now === NO_STATE ? now : withImageBatch(now, batch, running)))
            }
            batches={stand.putting}
            onImageRemove={asset => set({ ...latest.current, images: imageRemoved(latest.current.images, asset) })}
            placeholder={t("Note… (screenshots can be pasted)")}
            label={t("Note")}
            autoFocus
          />
          <NoteOver text={text} />
          <div className={styles.foot}>
            <RemoveOnRead
              checked={stand.removeOnRead}
              disabled={!written}
              onChange={removeOnRead => set({ ...stand, removeOnRead })}
            />
            <div className={form.buttons}>
              <button
                type="button"
                className={form.primary}
                disabled={!pointable || !markable || vacancy !== undefined}
                onClick={point}
              >
                {t("Point out")}
              </button>
              <button
                ref={sendButton}
                type="button"
                className={form.primary}
                disabled={!canSend || sending || !ready || !send.enabled}
                onClick={() => send.run()}
              >
                {t("Send note")}
              </button>
            </div>
          </div>
        </NoteStandBox>
      )}
    </>
  )
}

// 送り先の縦の並び: 開いたときに、選んでいる行が見えるように並びの中を送る
function Recipients({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: readonly RowChoice<string>[]
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  // 開いたときに一度だけ
  useEffect(() => {
    ref.current?.querySelector("input:checked")?.closest("label")?.scrollIntoView({ block: "nearest" })
  }, [])
  return (
    <div ref={ref} className={styles.recipients}>
      <RowChoices label={t("Send to")} options={options} value={value} onChange={onChange} />
    </div>
  )
}
