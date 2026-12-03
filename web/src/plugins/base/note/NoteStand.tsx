// AI に伝えるスタンド: ステージのプラグイン状態 NOTE_STAND を、付けた物の最後の 1 つのそばに出す（開いたページを出している間だけ。ほかのページでは隠し、書きかけは残す）。
// 新しく書く伝言は、上に送り先（空室でないワークルームの鳥と名前の縦の並び。SHOWN_ROWS 行より多ければ並びの中で送り、選んだ行が見えるように開く）、
// 文のテキストForm、「示す」（文が空の間だけ押せ、マークを付ける）と「伝言」（文を書くと押せ、伝言を付ける。Mod+Enter と同じコマンド note-send）を並べる。
// 空室でないワークルームが無ければ、送り先の代わりに知らせを出し、どちらも押せない。
// 選んでいる送り先の鳥が、付ける先の最後の 1 つへ飛んできて上の辺を歩く（選び直すと前の鳥は消えて新しい鳥が飛んでくる。降りた送り先は landed に覚え、ほかのページから戻っても飛ばない）。
// 「示す」で付けたマークは、その鳥が降りた所から歩く。「伝言」で付けたときと閉じたときは消える。
// 付けた伝言は、送り先を読むだけの 1 行（替えるなら消して付け直す）、文のテキストForm、消えるまでの見込み、「再送」（文を変えたら押せる）・「隠す」か「表示」（読まれていない間）・「消す」を並べる。
// Esc で書きかけを捨てて閉じる。スタンドの外を押すと、書きかけが無ければ閉じ、あれば閉じない。
// 書いている間は、新しく書く伝言なら付ける先（スパンならそのページ）に、付けた伝言なら文を変えてからその伝言に、編集ロックを掛ける。付けた伝言が無くなったら黙って閉じる
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { type Anchor, type Annotation, isIdAnchor } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { ItemPage } from "../../../core/placed"
import { NO_PAGE } from "../../../core/stage"
import { GONE } from "../../../core/text-span"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import {
  usePluginState,
  useResetPluginState,
  useSetPluginState,
  useUpdatePluginState,
} from "../../../ui/plugin-state-hooks"
import { useHoldUnfinished } from "../../../ui/unfinished-hooks"
import { useAllowed, usePage, useUserSetting } from "../../../ui/view-hooks"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { type RowChoice, RowChoices } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import { MARK_ADD } from "../mark"
import type { Workroom } from "../participant"
import { BirdFaceView } from "../participant/BirdFaceView"
import { useWorkroomRows } from "../participant/hooks"
import { NO_OCCUPANT } from "../participant/rows"
import { AnchorFocus, Stand, StandAt } from "../stand/anchors"
import { inTextAssist } from "../text/text-target"
import { lastAnchor } from "../utils/anchors"
import { useAnnotationsOf, usePerformOrToast } from "../utils/annotation-hooks"
import { useEditLock } from "../utils/useEditLock"
import { useNow } from "../utils/useNow"
import {
  isNewNote,
  NOTE,
  NOTE_LAST_RECIPIENT,
  NOTE_REMOVE,
  NOTE_SEND,
  NOTE_STAND,
  NOTE_UPDATE,
  type NoteProps,
  type NoteStandState,
  newNoteAnchors,
  noteSendOf,
  shownRecipient,
} from "."
import { expiryOutlook, hoursAndMinutes, NOTE_EXPIRY } from "./expiry"
import { GrowingText } from "./NoteForm"
import form from "./NoteForm.module.css"
import styles from "./NoteStand.module.css"
import { RecipientLine } from "./Recipient"

const FACE = 20 // 送り先の行の鳥の顔の大きさ

export function NoteStand() {
  const stand = usePluginState(kit, NOTE_STAND)
  const page = usePage()
  const notes = useAnnotationsOf(NOTE.id)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const note = stand === NO_STATE ? undefined : notes.find(n => n.id === stand.note)
  const here = stand !== NO_STATE && page !== NO_PAGE && page.id === stand.page
  const gone = here && !isNewNote(stand) && !note
  useEffect(() => {
    if (gone) reset()
  }, [gone, reset])
  if (stand === NO_STATE || !here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={page} />
  return note ? <NoteEditor stand={stand} note={note} page={page} /> : null
}

// スタンドの箱: Esc で書きかけを捨てて閉じ、外を押すと、書きかけが無ければ（written が偽）閉じる
function StandBox({
  anchor,
  written,
  label,
  children,
}: {
  anchor: Anchor
  written: boolean
  label: string
  children: React.ReactNode
}) {
  const reset = useResetPluginState(kit, NOTE_STAND)
  const ref = useRef<HTMLDivElement>(null)
  const writtenRef = useRef(written)
  writtenRef.current = written
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const at = e.target as Node
      if (at instanceof Element && inTextAssist(at)) return
      if (!writtenRef.current && ref.current && !ref.current.contains(at)) reset()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => document.removeEventListener("pointerdown", onPointerDown, true)
  }, [reset])
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    e.stopPropagation()
    reset()
  }
  return (
    <Stand anchor={anchor} side="right" label={label}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Esc で閉じるだけ（書くのと押すのは中のテキストFormとボタン） */}
      <div ref={ref} className={styles.stand} onKeyDown={onKeyDown}>
        {children}
      </div>
    </Stand>
  )
}

type NewNoteState = Extract<NoteStandState, { workroom: string }>

// 新しく書く伝言: 送り先・文・示す・伝言。開いたページ page の字が選んだときから変わっていれば、スパンは今の字の位置に出し、
// 選んだ字が無くなっていれば、選んだときの位置に出して、示すも伝言も押せない
function NewNote({ stand, page }: { stand: NewNoteState; page: ItemPage }) {
  const t = useMessages(kit)
  const set = useSetPluginState(kit, NOTE_STAND)
  const setLast = useSetPluginState(kit, NOTE_LAST_RECIPIENT)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const send = useCommand(NOTE_SEND.id)
  const run = usePerformOrToast(kit.message("The mark was refused"))
  const rows = useWorkroomRows().filter(r => r.participant !== NO_OCCUPANT)
  const occupied = rows.map(r => r.room.id)
  const recipient = shownRecipient(stand.workroom, occupied)
  const markable = useAllowed(MARK_ADD.id).ok
  // 選んでいるものとして出す送り先を、送るコマンドが読む値に書いておく
  useEffect(() => {
    if (recipient !== stand.workroom) set({ ...stand, workroom: recipient })
  }, [recipient, stand, set])
  // スパンに書いている間は、そのページに掛ける（字が消えて付ける所が無くならない）
  useEditLock(stand.page, [...new Set(stand.anchors.map(a => (isIdAnchor(a) ? a : stand.page)))])
  // 文は書きかけ置き場にも預ける（読み直したあと、同じページで新しい伝言を書き始めると戻る）
  const text = stand.text
  const setText = (text: string) => set({ ...stand, text })
  useHoldUnfinished(kit, { on: { page: stand.page }, form: "new-note" }, "", text, setText)
  const written = text.trim() !== ""
  const ready = noteSendOf(stand, undefined, page) !== null
  const now = newNoteAnchors(stand, page)
  const anchors = now === GONE ? stand.anchors : now
  const point = () => {
    if (now === GONE || !run(MARK_ADD.id, { workroom: recipient, anchors: [...now] })) return
    setLast(recipient)
    reset()
  }
  const room = rows.find(r => r.room.id === recipient)?.room
  return (
    <>
      {room && (
        <RecipientBird key={room.id} anchor={lastAnchor(anchors)} room={room} landed={stand.landed === room.id} />
      )}
      <AnchorFocus anchors={anchors} />
      <StandBox anchor={lastAnchor(anchors)} written={written} label={t("Tell AI")}>
        {rows.length === 0 ? (
          <p className={styles.none} role="status">
            {t("No AI has joined")}
          </p>
        ) : (
          <Recipients
            value={recipient}
            onChange={workroom => {
              set({ ...stand, workroom })
              setLast(workroom)
            }}
            options={rows.map(r => ({
              value: r.room.id,
              label: r.room.name,
              icon: <BirdFaceView bird={r.room.bird} palette={r.room.palette} size={FACE} />,
            }))}
          />
        )}
        <GrowingText value={text} onChange={setText} placeholder={t("Note…")} label={t("Note")} autoFocus />
        <div className={form.buttons}>
          <button
            type="button"
            className={form.primary}
            disabled={written || !markable || rows.length === 0 || now === GONE}
            onClick={point}
          >
            {t("Point out")}
          </button>
          <button type="button" className={form.primary} disabled={!ready || !send.enabled} onClick={() => send.run()}>
            {t("Send note")}
          </button>
        </div>
      </StandBox>
    </>
  )
}

// 選んでいる送り先 room の鳥: 付ける先 anchor の上の辺へ飛んできて歩く（landed なら飛ばずに降りた所から）。降りたら、新しく書く伝言の landed に覚える
function RecipientBird({ anchor, room, landed }: { anchor: Anchor; room: Workroom; landed: boolean }) {
  const t = useMessages(kit)
  const update = useUpdatePluginState(kit, NOTE_STAND)
  const [arrival] = useState(landed ? ("none" as const) : ("fly" as const))
  useEffect(() => {
    update(now => (now !== NO_STATE && isNewNote(now) && now.landed !== room.id ? { ...now, landed: room.id } : now))
  }, [update, room.id])
  return (
    <StandAt anchor={anchor} side="edge" span edgePinned label={t("Note for {name}", { name: room.name })} through>
      <BirdWalk
        bird={room.bird}
        palette={room.palette}
        arrival={arrival}
        awayLabel={t("Show {name}", { name: useAnchorName(anchor) })}
      >
        {style => <span className={birdClass} style={style} data-recipient-bird />}
      </BirdWalk>
    </StandAt>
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

// 付けた伝言: 文を直して再送する。隠す・表示と消すは押したときに変える。文を変えてから閉じるまで、伝言に編集ロックを掛ける
function NoteEditor({ stand, note, page }: { stand: NoteStandState; note: Annotation; page: ItemPage }) {
  const { id, anchors } = note
  const props = note.props as NoteProps
  const t = useMessages(kit)
  const set = useSetPluginState(kit, NOTE_STAND)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const run = usePerformOrToast(kit.message("The note was refused"))
  const send = useCommand(NOTE_SEND.id)
  const update = useAllowed(NOTE_UPDATE.id)
  const updatable = update.ok
  const removable = useAllowed(NOTE_REMOVE.id).ok
  // ビジターの窓では、文だけを見せる（書く所・消える見込み・ボタンは出さない）
  const viewOnly = !update.ok && update.hidden
  // 直している文は書きかけ置き場にも預ける（読み直したあと、同じ伝言を開くと戻る）
  const text = stand.text ?? props.text
  const setText = (v: string) => set({ ...stand, text: v })
  useHoldUnfinished(kit, { on: { page: stand.page }, form: `note:${id}` }, props.text, text, setText)
  const edited = stand.text !== undefined
  useEditLock(stand.page, edited ? [id] : [])
  const changed = updatable && send.enabled && noteSendOf(stand, note, page) !== null
  const remove = () => {
    if (run(NOTE_REMOVE.id, { note: id })) reset()
  }
  return (
    <>
      <AnchorFocus anchors={anchors} />
      <StandBox anchor={lastAnchor(anchors)} written={edited && text !== props.text} label={t("Note")}>
        <RecipientLine workroom={props.workroom} size={FACE} />
        {viewOnly ? (
          <p className={styles.viewOnly}>{props.text}</p>
        ) : (
          <>
            <GrowingText
              value={text}
              onChange={setText}
              placeholder={t("Note…")}
              label={t("Note")}
              readOnly={!updatable}
            />
            <ExpiryNote props={props} />
            <div className={form.buttons}>
              <button type="button" className={form.primary} disabled={!changed} onClick={() => send.run()}>
                {t("Resend")}
              </button>
              {props.readAt === undefined && (
                <button
                  type="button"
                  className={form.button}
                  disabled={!updatable}
                  onClick={() => run(NOTE_UPDATE.id, { note: id, bubble: !props.bubble })}
                >
                  {t(props.bubble ? "Hide" : "Show")}
                </button>
              )}
              <button type="button" className={form.danger} disabled={!removable} onClick={remove}>
                {t("Remove")}
              </button>
            </div>
          </>
        )}
      </StandBox>
    </>
  )
}

// 読まれた伝言が消えるまでの見込み（まだ利用者トリガートークが無ければ、利用者トリガートークからの時間。数え始めたら残りで、30 秒ごとに見直す。消さない設定なら出さない）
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
