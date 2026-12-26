// AI に伝えるスタンド: スクリーンのプラグイン状態 NOTE_STAND を、付けた物の最後の 1 つのそばに出す（ページから消えていれば、見えている所の右上に理由を添えて出す）。
// ページの伝言は、そのページを出しているカレントのステージにだけ出す（ほかのページでは隠し、書きかけは残す）。
// レコードの伝言は、そのレコードを名指したアンカーのある所（道具を使うスクリーンか、カレントのステージ）に出す。
// 新しく書く伝言は、上にスタンドのタブ（管理者経由・個別指示。開いたときは、初めの送り先が決まっていれば個別指示、管理者がいれば管理者経由）を出す。
// 管理者経由は、宛先の管理者の 1 行と、ワンタッチ操作の管理者への伝言のボタン（押すとその文言に本文と画像を添えて管理者へ伝える）。
// 個別指示は、書きかけがあれば操作と一緒に選んだ送り先へ伝言を付ける。レコードへのワンタッチ操作のボタン、送り先（ワークルームの鳥と名前の縦の並び。空室・管理者・ワンタッチ操作の印を添える。SHOWN_ROWS 行より多ければ並びの中で送り、
// 選んだ行が見えるように開く）、選んだ送り先へのワンタッチ操作のボタン（QuickTabs.tsx）。
// その下に、どちらのタブでも、文のテキストForm、「読んだら消す」（開いたときはオン。文を書くと押せる）、「示す」（文が空か、四角で囲んだ字の引用のままの間だけ押せ、マークを付ける）と「伝言」（文を書くと押せ、伝言を付ける。Mod+Enter と同じコマンド note-send）を並べる。
// 送り先が空室か、管理者経由で管理者がいなければ、理由を出し、示すも伝言も押せない。
// 文が伝言の上限を超えている間は、文のテキストForm の下に字の数と超えた数を出し、伝言も再送も押せない。
// 選んでいる送り先の鳥が、付ける先の最後の 1 つへ飛んできて上の辺を歩く（選び直すと前の鳥は消えて新しい鳥が飛んでくる。降りた送り先は landed に覚え、ほかのページから戻っても飛ばない）。
// 「示す」で付けたマークは、その鳥が降りた所から歩く。「伝言」で付けたときと閉じたときは消える。
// 付けた伝言は、送り先を読むだけの 1 行（替えるなら消して付け直す）、送り先が空室ならその理由、文のテキストForm、消えるまでの見込み、「読んだら消す」（押すとすぐ変える）、「再送」（文を変えたら押せる。空室なら押せない）・「隠す」か「表示」（読まれていない間）・「消す」を並べる。
// Esc で書きかけを捨てて閉じる。スタンドの外（ツアーの幕と、入力補助パネルの中は数えない）を押すと、書きかけが無ければ閉じ、あれば閉じない。
// 書いている間は、新しく書く伝言なら付ける先（スパンならそのページ。レコードの伝言と、付ける先が消えている間は掛けない）に、付けた伝言なら文を変えてからその伝言に、編集ロックを掛ける。付けた伝言が無くなったら黙って閉じる
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react"
import { type Anchor, type Anchors, type Annotation, isIdAnchor, isSpanAnchor } from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { ItemPage } from "../../../core/placed"
import type { RecordOn } from "../../../core/record-annotation"
import { NO_PAGE } from "../../../core/stage"
import { GONE } from "../../../core/text-span"
import { currentStageOf } from "../../../core/window"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import {
  usePluginState,
  useResetPluginState,
  useSetPluginState,
  useUpdatePluginState,
} from "../../../ui/plugin-state-hooks"
import { useStageHere } from "../../../ui/scope"
import { useHoldUnfinished } from "../../../ui/unfinished-hooks"
import { useActions, useCoreCatalog, usePage, useSettings, useUserSetting } from "../../../ui/view-hooks"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { type RowChoice, RowChoices } from "../dialog-host/FormParts"
import { ImageThumbs } from "../image-attach/ImageThumbs"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import { useLandmarkRef } from "../landmark/landmarks"
import { MARK_ADD } from "../mark"
import type { Workroom } from "../participant"
import { BirdFaceView } from "../participant/BirdFaceView"
import { useAdminRoom, useWorkroomRows } from "../participant/hooks"
import { NO_OCCUPANT } from "../participant/rows"
import { TourAISchema } from "../participant/tour-ai"
import { aboutKey } from "../screen-record"
import { useAnchoredBooks, useHeldRegions } from "../stand/anchor-context"
import { STAND_LAYER, type StandOn } from "../stand/anchor-find"
import { AnchorFocus, AnchorFrame, Stand, StandAt } from "../stand/anchors"
import { useRecordsHere } from "../stand/annotated-records"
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
import {
  useAnnotationAllowed,
  useAnnotationsOf,
  useBookAnnotationsOf,
  usePerformOrToast,
  useRecordAnnotationsOf,
} from "../utils/annotation-hooks"
import { onPressAnywhere } from "../utils/iframes"
import { CUTOUT_MARK } from "../utils/layer"
import { refusalToast } from "../utils/refusal"
import { numberText } from "../utils/shown-time"
import { TextAround } from "../utils/TextAround"
import { inTextAssist } from "../utils/text-assist-area"
import { useAnnotationEditLock } from "../utils/useEditLock"
import { useNow } from "../utils/useNow"
import {
  imageRemoved,
  imagesAdded,
  isBookOn,
  isNewNote,
  isRecordOn,
  isScreenOn,
  NO_RECIPIENT,
  NOTE,
  NOTE_LAST_RECIPIENT,
  NOTE_REMOVE,
  NOTE_SEND,
  NOTE_STAND,
  NOTE_UPDATE,
  type NoteProps,
  type NoteStandState,
  newNoteAnchors,
  noteEdit,
  noteSendOf,
  noteToOf,
  quickNoteOf,
  type ScreenOn,
  unfinishedOnOf,
} from "."
import { expiryOutlook, hoursAndMinutes, NOTE_EXPIRY } from "./expiry"
import { directChoice, useFirstRecipient } from "./first-recipient"
import { NOTE_TEXT_MAX, noteTextOver } from "./length"
import { GrowingText } from "./NoteForm"
import form from "./NoteForm.module.css"
import { NoteRequestChoices, NoteRequestChosen, NoteRequestTitle } from "./NoteRequestView"
import styles from "./NoteStand.module.css"
import { AdminNoteButtons, NoteTabs, QuickPerformButtons, useQuickActions } from "./QuickTabs"
import { RecipientLine } from "./Recipient"
import { useRunOnNote, useScreenRecord } from "./screen-note"

const FACE = 20 // 送り先の行の鳥の顔の大きさ

export function NoteStand() {
  const stand = usePluginState(kit, NOTE_STAND)
  if (stand === NO_STATE) return null
  const on = stand.on
  if (isScreenOn(on)) return <ScreenStand stand={stand} on={on} />
  if (isBookOn(on)) return <BookStand stand={stand} on={on} />
  return isRecordOn(on) ? <RecordStand stand={stand} on={on} /> : <PageStand stand={stand} page={on.page} />
}

// 描いている所が、スクリーンの中でスタンドを出す所か（ステージなら、そのスクリーンのカレントのステージだけ）
function useStandsHere(): boolean {
  return useStageHere((stage, s) => stage === null || s.window.screens.some(sc => currentStageOf(sc) === stage.id))
}

// ページ page の伝言のスタンド
function PageStand({ stand, page: on }: { stand: NoteStandState; page: string }) {
  const page = usePage()
  const notes = useAnnotationsOf(NOTE.id)
  const current = useStandsHere()
  const here = page !== NO_PAGE && page.id === on && current
  const note = notes.find(n => n.id === stand.note)
  useGone(here && !isNewNote(stand) && !note)
  if (!here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={page} />
  return note ? <NoteEditor stand={stand} note={note} page={page} /> : null
}

// レコード on の伝言のスタンド
function RecordStand({ stand, on }: { stand: NoteStandState; on: RecordOn }) {
  const notes = useRecordAnnotationsOf(on.subject, on.record, NOTE.id)
  const current = useStandsHere()
  const anchored = useRecordsHere().some(r => r.subject === on.subject && r.id === on.record)
  const here = anchored && current
  const note = notes.find(n => n.id === stand.note)
  useGone(here && !isNewNote(stand) && !note)
  if (!here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={NO_PAGE} />
  return note ? <NoteEditor stand={stand} note={note} page={NO_PAGE} /> : null
}

// ブックかブックの外のバインダ on の伝言のスタンド（それを名指したアンカーを描いている所だけ）
function BookStand({ stand, on }: { stand: NoteStandState; on: BookOn }) {
  const notes = useBookAnnotationsOf(on.book, NOTE.id)
  const current = useStandsHere()
  const here = useAnchoredBooks().includes(on.book) && current
  const note = notes.find(n => n.id === stand.note)
  useGone(here && !isNewNote(stand) && !note)
  if (!here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={NO_PAGE} />
  return note ? <NoteEditor stand={stand} note={note} page={NO_PAGE} /> : null
}

// 画面 on の伝言のスタンド（新しく書く伝言だけ。付けた伝言は、画面レコードのレコードの伝言として開く）
// （画面を名乗る区画を描いている所だけ。同じ画面をいくつもの所で描けば、カレントの所に）
function ScreenStand({ stand, on }: { stand: NoteStandState; on: ScreenOn }) {
  const current = useStandsHere()
  const key = aboutKey(on.screen)
  const drawn = useHeldRegions().some(r => r.screen !== undefined && aboutKey(r.screen.about) === key)
  if (!current || !drawn || !isNewNote(stand)) return null
  return <NewNote stand={stand} page={NO_PAGE} />
}

// 開いていた付けた伝言が無くなったら（gone）、黙って閉じる
function useGone(gone: boolean) {
  const reset = useResetPluginState(kit, NOTE_STAND)
  useEffect(() => {
    if (gone) reset()
  }, [gone, reset])
}

// スタンドの箱: Esc で書きかけを捨てて閉じ、外を押すと、書きかけが無ければ（written が偽）閉じる（ツアーの幕と、入力補助パネルの中は外に数えない）
function StandBox({
  anchor,
  written,
  label,
  landmark,
  children,
}: {
  anchor: StandOn
  written: boolean
  label: string
  landmark?: (el: HTMLDivElement | null) => void // 箱に付けるランドマークの ref
  children: React.ReactNode
}) {
  const reset = useResetPluginState(kit, NOTE_STAND)
  const ref = useRef<HTMLDivElement>(null)
  const writtenRef = useRef(written)
  writtenRef.current = written
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const at = e.target as Node
      if (at instanceof Element && (inTextAssist(at) || at.closest(`[${CUTOUT_MARK}]`))) return // 幕はスタンドを見せるだけ
      if (!writtenRef.current && ref.current && !ref.current.contains(at)) reset()
    }
    return onPressAnywhere(onPointerDown)
  }, [reset])
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el
      landmark?.(el)
    },
    [landmark],
  )
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    e.stopPropagation()
    reset()
  }
  return (
    <Stand anchor={anchor} side="right" label={label}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Esc で閉じるだけ（書くのと押すのは中のテキストFormとボタン） */}
      <div
        ref={attach}
        className={styles.stand}
        onKeyDown={onKeyDown}
        onClickCapture={e => {
          // Safari でも送り先や「読んだら消す」を押したあとに Escape がスタンドに届くようにする
          const input = e.target
          if (input instanceof HTMLInputElement && (input.type === "radio" || input.type === "checkbox")) {
            input.focus({ preventScroll: true })
          }
        }}
      >
        {children}
      </div>
    </Stand>
  )
}

type NewNoteState = Extract<NoteStandState, { workroom: string }>

// 新しく書く伝言: 送り先・文・示す・伝言。開いたページ page の字が選んだときから変わっていれば、スパンは今の字の位置に出し、
// 付ける物が消えていれば、見えている所の右上に理由を添えて出し、示すも伝言も押せない（レコードの伝言なら page は NO_PAGE）
function NewNote({ stand, page }: { stand: NewNoteState; page: ItemPage | typeof NO_PAGE }) {
  const t = useMessages(kit)
  const set = useSetPluginState(kit, NOTE_STAND)
  const setLast = useSetPluginState(kit, NOTE_LAST_RECIPIENT)
  const last = usePluginState(kit, NOTE_LAST_RECIPIENT)
  const reset = useResetPluginState(kit, NOTE_STAND)
  const send = useCommand(NOTE_SEND.id)
  const told = useLandmarkRef<HTMLDivElement>(BIRD_TOLD_LANDMARK.id)
  const standLandmark = useLandmarkRef<HTMLDivElement>(TELL_STAND_LANDMARK.id)
  const screenRecord = useScreenRecord(stand.on)
  const run = useRunOnNote(stand.on, screenRecord, kit.message("The mark was refused"))
  const rows = useWorkroomRows()
  const admin = useAdminRoom()
  const quick = useQuickActions(stand.on)
  const occupied = rows.filter(r => r.participant !== NO_OCCUPANT).map(r => r.room.id)
  // 開いたときは、覚えた送り先が空室なら選ばない（空室でない先頭になる）。開いてから選び直した空室はそのまま
  const [opening, setOpening] = useState(true)
  useEffect(() => setOpening(false), [])
  const first = useFirstRecipient(stand.on)
  const { tab, workroom: direct } = directChoice(stand, {
    first,
    hasAdmin: admin !== undefined,
    opening,
    rooms: rows.map(r => r.room.id),
    occupied,
  })
  const recipient = tab === "admin" ? (admin ?? NO_RECIPIENT) : direct
  // 個別指示のワンタッチ操作を行えたら、鳥が飛び去ってからスタンドを閉じる（鳥がいなければすぐ閉じる）
  const [leaving, setLeaving] = useState(false)
  const vacant = !occupied.includes(recipient)
  // 送り先に AI がいないときの理由（いれば undefined）
  const vacancy =
    tab === "admin"
      ? admin === undefined
        ? t("There is no administrator")
        : vacant
          ? t("No AI is in the administrator's workroom")
          : undefined
      : vacant && recipient !== NO_RECIPIENT
        ? t("Vacant room")
        : undefined
  // 画面レコードがまだ無い画面では、利用者がいつも付けられる（作るのと 1 つのアクションバルクで行う）
  const to = noteToOf(stand.on, screenRecord)
  // 付ける先の、ページの今の物（消えていれば GONE。スタンドは見えている所の右上に出し、理由を出す）
  const now = newNoteAnchors(stand, page)
  const anchors = now === GONE ? stand.anchors : now
  const allowed = useAnnotationAllowed(MARK_ADD.id, { workroom: recipient, anchors: [...anchors] }, to).ok
  const markable = to === undefined || allowed
  // 選んでいるものとして出すタブと送り先を、送るコマンドが読む値に書いておく（空室へ送らないのはコマンドが参加者を読んで決める）
  useEffect(() => {
    if (recipient !== stand.workroom || tab !== stand.tab || first !== stand.first)
      set({ ...stand, workroom: recipient, tab, first })
  }, [recipient, tab, first, stand, set])
  // スパンに書いている間は、そのページに掛ける（利用者でない者が字を消さない）。付ける先が消えていれば、守る物が無いので掛けない。
  // レコードとブックの伝言は、付ける物がページの物でないので掛けない
  useAnnotationEditLock(
    to,
    to === undefined || typeof to === "object" || now === GONE
      ? []
      : [...new Set(now.map(a => (isIdAnchor(a) ? a : to)))],
  )
  // 文は書きかけ置き場にも預ける（読み直したあと、同じ所で新しい伝言を書き始めると戻る）
  const text = stand.text
  const setText = (text: string) => set({ ...stand, text })
  useHoldUnfinished(kit, { on: unfinishedOnOf(stand.on), form: "new-note" }, "", text, setText)
  const images = stand.images ?? []
  // 画像は置き終えるまで待つので、置く間に書いた文を消さないよう、置き終えたときの状態に足す
  const latest = useRef(stand)
  latest.current = stand
  const written = text.trim() !== "" || images.length > 0
  const pointable = !written || (images.length === 0 && text === stand.quote) // 文が空か、囲んだ字の引用のまま
  const ready = noteSendOf(stand, undefined, page) !== null
  // 消えた付ける先（利用者がほかの所で書いていて消したのかもしれないので、選び直すまで焦点を取らない）
  const [lost, setLost] = useState<Anchors | undefined>(undefined)
  if (now === GONE && lost !== stand.anchors) setLost(stand.anchors)
  const point = () => {
    if (now === GONE || !run(MARK_ADD.id, { workroom: recipient, anchors: [...now] })) return
    if (tab === "direct" && recipient !== first) setLast(recipient)
    reset()
  }
  // ボタンの文言を先頭に置き、本文と画像も通常の伝言と同じように送る
  const catalog = useCoreCatalog()
  const { performConfirmed, showToast } = useActions()
  const update = useUpdatePluginState(kit, NOTE_STAND)
  const [sending, setSending] = useState(false)
  const sendQuick = async (note: NonNullable<ReturnType<typeof quickNoteOf>>) => {
    setSending(true)
    const done = await performConfirmed(note.action, note.args, note.on)
    setSending(false)
    if (!done.ok) {
      showToast(refusalToast(catalog, done, kit.message("The note was refused")))
      return
    }
    // 返事を待つ間に書き足した文や別のスタンドは閉じない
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
  const bird = room && !vacant && !stand.noBird && now !== GONE ? room : undefined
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
      {!leaving && now !== GONE && <AnchorFocus anchors={now} />}
      {!leaving && now !== GONE && (
        <AnchorFrame anchor={lastAnchor(anchors)} className={styles.told}>
          <div ref={told} className={styles.toldWithBird} />
        </AnchorFrame>
      )}
      {!leaving && (
        <StandBox
          anchor={now === GONE ? STAND_LAYER : lastAnchor(now)}
          written={written}
          label={t("Tell AI")}
          landmark={standLandmark}
        >
          {stand.request && <NoteRequestTitle request={stand.request} />}
          <NoteTabs
            tab={tab}
            onChange={next =>
              // 個別指示へ移ると、初めの送り先が決まっていればそれを、無ければこの窓で前に選んだ送り先を選んでおく（管理者経由の間は、送り先に管理者を書いている）
              // （空室なら選ばない）
              set({
                ...stand,
                tab: next,
                ...(next === "direct" && first !== undefined
                  ? { workroom: first }
                  : next === "direct" &&
                    last !== NO_STATE && { workroom: occupied.includes(last) ? last : NO_RECIPIENT }),
              })
            }
          />
          {tab === "admin" ? (
            <>
              {adminRow && (
                <p className={styles.line}>
                  <BirdFaceView bird={adminRow.room.bird} palette={adminRow.room.palette} size={FACE} />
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
                  onChange={workroom => {
                    set({ ...stand, workroom })
                    setLast(workroom)
                  }}
                  options={rows.map(r => ({
                    value: r.room.id,
                    ref: r.room.id === practice && recipient !== practice ? toPractice : undefined,
                    label: nameOf(r),
                    icon: <BirdFaceView bird={r.room.bird} palette={r.room.palette} size={FACE} />,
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
          {vacancy && (
            <p className={styles.none} role="status">
              {vacancy}
              <br />
              {t("A note cannot be sent")}
            </p>
          )}
          <GrowingText
            value={text}
            onChange={setText}
            images={images}
            onImagesAdded={added => set({ ...latest.current, images: imagesAdded(latest.current.images, added) })}
            onImageRemove={asset => set({ ...latest.current, images: imageRemoved(latest.current.images, asset) })}
            placeholder={t("Note… (screenshots can be pasted)")}
            label={t("Note")}
            autoFocus={lost !== stand.anchors && now !== GONE}
          />
          {now === GONE && (
            <p className={styles.none} role="status">
              {stand.anchors.some(isSpanAnchor)
                ? t("The selected text is gone or has changed")
                : t("The selected items are gone")}
              <br />
              {t("Select again with the bird tool")}
            </p>
          )}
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
                disabled={!pointable || !markable || vacancy !== undefined || now === GONE}
                onClick={point}
              >
                {t("Point out")}
              </button>
              <button
                ref={sendButton}
                type="button"
                className={form.primary}
                disabled={sending || !ready || !send.enabled}
                onClick={() => send.run()}
              >
                {t("Send note")}
              </button>
            </div>
          </div>
        </StandBox>
      )}
    </>
  )
}

// 選んでいる送り先 room の鳥: 付ける先 anchor の上の辺へ飛んできて歩く（landed なら飛ばずに降りた所から）。降りたら、新しく書く伝言の landed に覚える。
// leaving になったら飛び去り、飛び去ったら onGone を呼ぶ
function RecipientBird({
  anchor,
  room,
  landed,
  leaving,
  onGone,
}: {
  anchor: Anchor
  room: Workroom
  landed: boolean
  leaving: boolean
  onGone: () => void
}) {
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
        leaving={leaving}
        onGone={onGone}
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
function NoteEditor({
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
  const { text, images, changed: written } = noteEdit(stand, props)
  const setText = (v: string) => set({ ...stand, text: v })
  useHoldUnfinished(kit, { on: unfinishedOnOf(stand.on), form: `note:${id}` }, props.text, text, setText)
  // 画像は置き終えるまで待つので、置く間に書いた文を消さないよう、置き終えたときの状態に足す
  const latest = useRef(stand)
  latest.current = stand
  const imagesNow = () => latest.current.images ?? props.images
  const edited = stand.text !== undefined || stand.images !== undefined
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
      <StandBox anchor={lastAnchor(anchors)} written={written} label={t("Note")}>
        {props.request && <NoteRequestTitle request={props.request} />}
        <RecipientLine workroom={props.workroom} size={FACE} />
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
            {vacant && (
              <p className={styles.none} role="status">
                {t("Vacant room")}
                <br />
                {t("A note cannot be sent")}
              </p>
            )}
            <GrowingText
              value={text}
              onChange={setText}
              images={images}
              onImagesAdded={added => set({ ...latest.current, images: imagesAdded(imagesNow(), added) })}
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
      </StandBox>
    </>
  )
}

// 文が伝言の上限を超えている間だけ出す、字の数と超えた数（伝言も再送も押せない理由）
function NoteOver({ text }: { text: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const over = noteTextOver(text)
  if (over === 0) return null
  return (
    <p className={styles.none} role="status">
      {t("{count} / {limit} characters · {over} over", {
        count: numberText(text.length, lang),
        limit: numberText(NOTE_TEXT_MAX, lang),
        over: numberText(over, lang),
      })}
    </p>
  )
}

// 「読んだら消す」のチェックボックス
function RemoveOnRead({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useMessages(kit)
  return (
    <label className={styles.removeOnRead}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {t("Remove when read")}
    </label>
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
