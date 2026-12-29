// スタンドで書いている伝言を送る: 送る物の組み立てと、コマンド note-send（Mod+Enter）。
// 道具を使うスクリーンでも呼べ、そこではページの伝言は扱わない

import {
  type Anchor,
  type Anchors,
  type Annotation,
  anchorIds,
  anchorsOf,
  isIdAnchor,
  isSpanAnchor,
  NO_ANCHORS,
  textField,
} from "../../../core/annotation"
import type { ActionId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { ItemPage } from "../../../core/placed"
import { type RecordOn, recordAnnotationAllowed } from "../../../core/record-annotation"
import { GONE } from "../../../core/text-span"
import { type BulkStep, NO_ON, type Performed, type RanBulk } from "../../../store/actions"
import {
  type CommandActions,
  type CommandContext,
  NO_PAGE,
  type ScreenCommandContext,
} from "../../../store/commands/def"
import { kit } from "../kit"
import { PARTICIPANT } from "../participant"
import { SCREEN_RECORD, SCREEN_RECORD_ADD, screenRecordIn } from "../screen-record"
import { carrySpan } from "../stand/anchor-text"
import { refusalToast } from "../utils/refusal"
import { NOTE_ADD, NOTE_UPDATE } from "./actions"
import { noteTextOver } from "./length"
import { findNote, NOTE, type NoteProps, NoteTextSchema, sameImages, withImages } from "./note"
import { isBookOn, isRecordOn, isScreenOn, noteStepsOf, type ScreenOn } from "./note-on"
import {
  isNewNote,
  type NewNoteState,
  NO_RECIPIENT,
  NOTE_LAST_RECIPIENT,
  NOTE_STAND,
  type NoteStandState,
} from "./note-stand"
import type { NoteRequest } from "./request"

// 新しく書く伝言 stand の付ける先を、ページ page の今の物にした並び: 選んだときから字が変わっていればスパンを写し、ページから消えた物の id は外す。
// 選んだ字が消えたか変わっているとき・物が全部消えたとき・スパンなのにページが無いときは GONE（レコードとブックの伝言の id はページの物でないので、そのまま使う）
export function newNoteAnchors(stand: NewNoteState, page: ItemPage | typeof NO_PAGE): Anchors | typeof GONE {
  const ids = page === NO_PAGE || !("page" in stand.on) ? undefined : anchorIds(page)
  const now: Anchor[] = []
  for (const x of stand.anchors) {
    if (isSpanAnchor(x)) {
      const span = page === NO_PAGE ? GONE : carrySpan(x, stand.texts[x.field] ?? "", textField(page, x.field))
      if (span === GONE) return GONE
      now.push(span)
    } else if (!isIdAnchor(x) || !ids || ids.has(x)) now.push(x)
  }
  const anchors = anchorsOf(now)
  return anchors === NO_ANCHORS ? GONE : anchors
}

// ワンタッチ操作で送る伝言の文: ボタンの文言 label を先頭に置く
const quickTextOf = (text: string, label: string) => (text.trim() ? `${label}\n${text}` : label)

// 書いている文 text は上限に収まるのに、ボタンの文言 label を足すと超えるか
export const quickLabelOver = (text: string, label: string): boolean =>
  noteTextOver(text) === 0 && noteTextOver(quickTextOf(text, label)) > 0

// ワンタッチ操作で伝言を送るときは、ボタンの文言を先頭に置いた 1 通の伝言にする
export function quickNoteOf(stand: NewNoteState, workroom: string, label: string) {
  if (!isRecordOn(stand.on)) return null
  const text = quickTextOf(stand.text, label)
  const note = noteSendOf({ ...stand, workroom, text }, undefined, NO_PAGE)
  return note?.action === NOTE_ADD.id ? { ...note, on: stand.on } : null
}

// スタンドの伝言 stand で送るときに行うアクションと引数（送れなければ null）。note は付けた伝言（新しく書く伝言なら無し）、page は開いたページ（レコードの伝言なら NO_PAGE でよい）。
// 画像を置いている間は送れない。新しく書く伝言は、文が書けていて、送り先を選んでいて、付ける物が消えていなければ（今の字の位置で）付ける。付けた伝言は、文が書けていて、文か画像が変わったら再送する
export function noteSendOf(
  stand: NoteStandState,
  note: Annotation | undefined,
  page: ItemPage | typeof NO_PAGE,
):
  | {
      action: typeof NOTE_ADD.id
      args: {
        workroom: string
        anchors: Anchor[]
        text: string
        images?: string[]
        removeOnRead: boolean
        request?: NoteRequest
      }
    }
  | { action: typeof NOTE_UPDATE.id; args: { note: string; text: string; images: string[] } }
  | null {
  if (stand.putting !== undefined) return null
  if (isNewNote(stand)) {
    if (!NoteTextSchema.safeParse(stand.text).success || stand.workroom === NO_RECIPIENT) return null
    const anchors = newNoteAnchors(stand, page)
    if (anchors === GONE) return null
    return {
      action: NOTE_ADD.id,
      args: withImages(
        {
          workroom: stand.workroom,
          anchors: [...anchors],
          text: stand.text,
          removeOnRead: stand.removeOnRead,
          ...(stand.request ? { request: stand.request } : {}),
        },
        stand.images,
      ),
    }
  }
  if (!note) return null
  const { text, images, changed } = noteEdit(stand, note.props as NoteProps)
  if (!NoteTextSchema.safeParse(text).success || !changed) return null
  return { action: NOTE_UPDATE.id, args: { note: note.id, text, images: [...images] } }
}

// 付けた伝言 props をスタンド stand で直している所: 出す文 text と画像 images（直していなければ伝言の物）と、伝言から変わったか changed
export function noteEdit(
  stand: { text?: string; images?: readonly string[] },
  props: NoteProps,
): { text: string; images: readonly string[]; changed: boolean } {
  const text = stand.text ?? props.text
  const images = stand.images ?? props.images ?? []
  return { text, images, changed: text !== props.text || !sameImages(images, props.images) }
}

// ctx のスクリーンのスタンドで書いている伝言を、送るときの物と、行うアクションバルクの並び steps（送れなければ null）。page は呼ばれたステージで開いているページ（スクリーンなら NO_PAGE）、
// pageNotes はそのページのアノテーション。ページの伝言は、そのページを開いているステージからだけ送る。画面の伝言は、画面レコードが無ければ作ってから付ける
function sendIn(ctx: ScreenCommandContext, page: ItemPage | typeof NO_PAGE, pageNotes: readonly Annotation[]) {
  const stand = ctx.pluginState(NOTE_STAND)
  if (stand === NO_STATE) return null
  const on = stand.on
  if (!isRecordOn(on) && !isScreenOn(on) && !isBookOn(on) && (page === NO_PAGE || page.id !== on.page)) return null
  const screenRecord = isScreenOn(on) ? screenRecordIn(ctx.read, on.screen) : undefined
  const notes = isRecordOn(on)
    ? ctx.recordAnnotations(on.subject, on.record)
    : isBookOn(on)
      ? ctx.bookAnnotations(on.book)
      : isScreenOn(on)
        ? screenRecord === undefined
          ? []
          : ctx.recordAnnotations(SCREEN_RECORD.id, screenRecord)
        : pageNotes
  const note = findNote(notes, stand.note)
  if (!note && !isNewNote(stand)) return null
  const send = noteSendOf(stand, note, page)
  // 空室へは付けも送り直しもしない（送り先のワークルームに参加中の AI がいなければ）
  const room = send?.action === NOTE_ADD.id ? send.args.workroom : (note?.props as NoteProps | undefined)?.workroom
  if (room !== undefined && !occupied(ctx, room)) return null
  return send ? { send, steps: noteStepsOf(on, screenRecord, send.action, send.args) } : null
}
// ワークルーム workroom に参加中の AI がいるか（送るコマンドが参加者を読む）
const occupied = (ctx: ScreenCommandContext, workroom: string) =>
  ctx.read.find(PARTICIPANT.id, [
    { key: "workroom", eq: workroom },
    { key: "state", eq: "joined" },
  ]).length > 0
const sendOnStage = (ctx: CommandContext) => sendIn(ctx, ctx.page, ctx.annotations)
const sendOnScreen = (ctx: ScreenCommandContext) => sendIn(ctx, NO_PAGE, [])

// 伝言を付けられるレコードの種類（送るときに、付けた伝言を読む）
const noteSubjects = (catalog: CoreCatalog): readonly string[] =>
  [...catalog.subjects.keys()].filter(subject => recordAnnotationAllowed(catalog, subject, NOTE.id))

// 送ったあと: 個別指示のタブで付けたなら送り先を覚え（管理者経由のタブの送り先は覚えない）、スタンドを閉じる。断られたらトーストで知らせる
function sent(
  ctx: ScreenCommandContext,
  a: CommandActions,
  send: NonNullable<ReturnType<typeof noteSendOf>>,
  done: RanBulk | Performed<ActionId>,
) {
  if (!done.ok) {
    a.showToast(refusalToast(ctx.catalog, done, kit.message("The note was refused")))
    return
  }
  const stand = ctx.pluginState(NOTE_STAND)
  const admin = stand !== NO_STATE && isNewNote(stand) && stand.tab === "admin"
  const first = stand !== NO_STATE && isNewNote(stand) ? stand.first : undefined
  if (send.action === NOTE_ADD.id && !admin && send.args.workroom !== first)
    a.updatePluginState(NOTE_LAST_RECIPIENT, () => send.args.workroom)
  a.resetPluginState(NOTE_STAND)
}

// ctx で引いた、画面 on の画面レコードの宛先（無ければ undefined）
const screenRecordOnOf = (ctx: ScreenCommandContext, on: ScreenOn): RecordOn | undefined => {
  const id = screenRecordIn(ctx.read, on.screen)
  return id === undefined ? undefined : { subject: SCREEN_RECORD.id, record: id }
}

// アクションバルクの並び steps を行う（1 つなら perform。画面が中身を持たない行を読むときは常駐へ先に送れる）
const runSteps = (a: CommandActions, steps: readonly BulkStep[]): RanBulk | Performed<ActionId> => {
  const [only, ...rest] = steps
  if (only === undefined || rest.length > 0) return a.runBulk(steps)
  return a.perform(only.action as never, only.args as never, (only.on === NO_ON ? undefined : only.on) as never)
}

// スタンドで書いている伝言を送る（新しく書く伝言は付け、付けた伝言は再送する）。送れたら閉じ、断られたらトーストで知らせる
export const NOTE_SEND = kit.defineCommand(
  {
    id: "note-send",
    title: "Send",
    performs: [NOTE_ADD.id, NOTE_UPDATE.id, SCREEN_RECORD_ADD.id],
    readsSubjects: catalog => [...noteSubjects(catalog), PARTICIPANT.id],
    run: (ctx, a) => {
      const plan = sendOnStage(ctx)
      if (plan) sent(ctx, a, plan.send, runSteps(a, plan.steps))
    },
    when: ctx => sendOnStage(ctx) !== null,
  },
  {
    run: (ctx, a) => {
      const plan = sendOnScreen(ctx)
      if (plan) sent(ctx, a, plan.send, runSteps(a, plan.steps))
    },
    when: ctx => sendOnScreen(ctx) !== null,
    // 送る先のレコードかブックで問う（スクリーンで送れるのはレコード・ブック・画面の伝言だけ。画面レコードがまだ無ければ問わず、送るときに並び全体を確かめる）
    performsWith: ctx => {
      const plan = sendOnScreen(ctx)
      const stand = ctx.pluginState(NOTE_STAND)
      if (!plan || stand === NO_STATE || (!isRecordOn(stand.on) && !isScreenOn(stand.on) && !isBookOn(stand.on)))
        return []
      const on = isScreenOn(stand.on) ? screenRecordOnOf(ctx, stand.on) : stand.on
      if (on === undefined) return []
      return [{ ...plan.send, on }]
    },
  },
)

// 伝言のテキストForm が名乗る範囲（送るキーをここに置く）
export const NOTE_TEXT_KEY_SCOPE = kit.defineKeyScope({ id: "note-text", title: "Note text", commandsFrom: "screen" })

export const NOTE_KEYS = [
  kit.defineKey({ id: "note-send-mod-enter", key: "Mod+Enter", command: NOTE_SEND.id, scope: NOTE_TEXT_KEY_SCOPE.id }),
]
