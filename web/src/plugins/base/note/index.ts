// 伝言: 利用者がブックの物に付けて AI に伝える文の、アノテーションの種類（core/def/annotation.ts）。付ける・変える・消すのは利用者だけ（userOnly）で、AI は読んだと知らせるだけ。
// 返事は書かない。文の無い印はマーク（mark/）。
// AI が読んだかは readAt（AI が読んだ時点）で持ち、利用者が文か付ける先を変えると未読に戻る。
// 読んだら消す伝言（removeOnRead）は、読まれた時点で期限が来て消える。ほかは、読まれたあと利用者トリガートークがあると会話の時点 talkedAt を持ち、
// そこから伝言期限（利用者の設定 note-expiry）が過ぎると消える。
// ロック中のブックにも付けられる（ロックはアノテーションを止めない）
// 鳥ツールが呼ぶコマンド tell-ai（押した物・選んだ字・囲んだ物のそばに、伝言を書くかマークで示すスタンドを出す）と、スタンドで書いた伝言を送るコマンド note-send（Mod+Enter）もここ。
// 3 つのコマンド（tell-ai・note-open・note-send）は、道具を使うスクリーンでも呼べ、そこではレコードの伝言を扱う

import { z } from "zod"
import { isAI, workroomOfActor } from "../../../core/actor"
import {
  type Anchor,
  type Anchors,
  type Annotation,
  anchorIds,
  anchorsOf,
  type BirdRange,
  isIdAnchor,
  isSpanAnchor,
  NO_ANCHORS,
  textField,
} from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import type { ActionId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionOn } from "../../../core/def/action"
import { NO_STATE } from "../../../core/def/plugin-state"
import { EVERY_TOOL_SET } from "../../../core/def/tool"
import { idRef } from "../../../core/id-ref"
import type { ItemPage } from "../../../core/placed"
import { type AnnotatedRecord, type RecordOn, recordAnnotationAllowed } from "../../../core/record-annotation"
import { GONE } from "../../../core/text-span"
import { NO_TOOL_SET } from "../../../core/tools"
import type { UnfinishedOn } from "../../../core/unfinished"
import { type BulkStep, NO_ON, type Performed, type RanBulk } from "../../../store/actions"
import {
  type CommandActions,
  type CommandContext,
  NO_PAGE,
  type ScreenCommandContext,
} from "../../../store/commands/def"
import { ASSET_ID } from "../assets/kinds"
import { kit } from "../kit"
import { MARK_ADD } from "../mark"
import { PARTICIPANT } from "../participant"
import { aboutKey, SCREEN_RECORD, SCREEN_RECORD_ADD, type ScreenAbout, screenRecordIn } from "../screen-record"
import { carrySpan } from "../stand/anchor-text"
import { AnchorsArg } from "../utils/anchors"
import { freshId } from "../utils/ids"
import { hasOpenedPage } from "../utils/opened-page"
import { refusalToast } from "../utils/refusal"
import { NOTE_EXPIRY, noteExpiresAt } from "./expiry"
import { NEW_NOTE } from "./ids"
import { NOTE_TEXT_MAX, noteTextOver } from "./length"
import { type NoteRequest, NoteRequestSchema, noteRequestBrief, noteRequestRefusal } from "./request"

// 伝える文（空白だけの文は書かない。画面の「付ける」「再送」も、これで押せるかを決める）
const NoteTextSchema = z
  .string()
  .max(NOTE_TEXT_MAX)
  .refine(s => s.trim() !== "")
const TEXT = NoteTextSchema

// 1 つの伝言に添えられる画像の数
export const NOTE_IMAGES_MAX = 3

// 添えた画像（アセットの id。重ねない）
const IMAGES = z
  .array(ASSET_ID)
  .max(NOTE_IMAGES_MAX)
  .refine(ids => new Set(ids).size === ids.length, { message: "the same image twice" })

// 画像の並び a と b が同じか（順も見る）
const sameImages = (a: readonly string[] = [], b: readonly string[] = []) =>
  a.length === b.length && a.every((id, i) => id === b[i])

// 書いている伝言の画像の並び images（無ければ無し）に、置き終えた画像 added を足した並び（もう在る物は重ねない）
export const imagesAdded = (images: readonly string[] | undefined, added: readonly string[]): readonly string[] => [
  ...(images ?? []),
  ...added.filter(id => !images?.includes(id)),
]

// 書いている伝言の画像の並び images から、画像 image を外した並び
export const imageRemoved = (images: readonly string[] | undefined, image: string): readonly string[] =>
  (images ?? []).filter(id => id !== image)

// 添えた画像 images を伝言の形に置く（無ければ省く）
const withImages = <P extends object>(props: P, images: readonly string[] | undefined): P & { images?: string[] } => {
  const { images: _, ...rest } = props as P & { images?: string[] }
  return (images && images.length > 0 ? { ...rest, images: [...images] } : rest) as P & { images?: string[] }
}

const NoteSchema = z.strictObject({
  workroom: z
    .string()
    .min(1)
    .describe("The id of the workroom it is sent to (the AIs of other workrooms are refused note-read)"),
  text: TEXT.describe("What the user wants AI to know"),
  bubble: z.boolean(), // 吹き出しを出すか（出さなければ、たたんだ伝言の絵だけ）
  addedAt: z.string().describe("When the user put it on"),
  readAt: z
    .string()
    .optional()
    .describe(
      "When AI read it (none: unread; the user changing the text, the images or the things it is on makes it unread again)",
    ),
  talkedAt: z
    .string()
    .optional()
    .describe(
      "When the user talked to AI after it was read: the note is removed when the user's note expiry has passed since then (unless it is set to never)",
    ),
  removeOnRead: z.boolean().describe("true: the note is removed once it is read; otherwise it stays, marked read"),
  images: IMAGES.min(1).optional().describe("The ids of images the user put with it: see them with read_image"),
  request: NoteRequestSchema.optional().describe(
    "What the user asks the AI of its workroom to do: perform this action with these arguments (the ones the user chose; decide the others from the text)",
  ),
})
export type NoteProps = z.output<typeof NoteSchema>

export const NOTE = kit.defineAnnotation({
  id: "note",
  title: "Note",
  shownToVisitors: true,
  onBooks: true,
  aiDescription:
    "A note the user put on things of a page (anchors: their ids) to tell AI something; its actions take on.page. One on a book, or on a binder not in a book (anchors: that id; shown as bookAnnotations by read_book and read_folder), takes on.book. Only its workroom's AI is told and answers. No reply: with request, do that action as asked (with request.args, deciding other arguments from the text), then note-read; else take it in (told at the user's talk it may be cut, ending with … and its length: read the page before answering), then note-read to tell the user it reached you.",
  props: NoteSchema,
  awaits: p => p.readAt === undefined,
  recipient: p => p.workroom,
  // 利用者の文（長ければ core が切るので、画像の数を頭に置く）
  aiBrief: p =>
    (p.request ? noteRequestBrief(p.request) : "") +
    (p.images ? `[${p.images.length} image${p.images.length === 1 ? "" : "s"}] ${p.text}` : p.text),
  assetsOf: props => NoteSchema.parse(props).images ?? [],
  expiresAt: (p, setting) => noteExpiresAt(p, setting(NOTE_EXPIRY.id)),
})

// id の伝言（無いか、伝言でなければ undefined）
const findNote = (annotations: readonly Annotation[], id: string) =>
  annotations.find(a => a.id === id && a.annotation === NOTE.id)

// id の伝言が無いときの断り
const noNote = (id: string) => ({ declined: `no such note: ${id}` })

// id の伝言の中身（無いか、伝言でなければ undefined）
const noteIn = (annotations: readonly Annotation[], id: string) =>
  findNote(annotations, id)?.props as NoteProps | undefined

// id の伝言を change で変えた並び（無いか、伝言でなければ null。change が null を返しても断る）
function changeNote(
  annotations: readonly Annotation[],
  id: string,
  change: (props: NoteProps) => NoteProps | null,
): Annotation[] | null {
  const found = findNote(annotations, id)
  if (!found) return null
  const props = change(found.props as NoteProps)
  return props ? annotations.map(a => (a === found ? { ...found, props } : a)) : null
}

// id の伝言を除いた並び（無ければ null）
function withoutNote(annotations: readonly Annotation[], id: string): Annotation[] | null {
  const next = annotations.filter(a => !(a.id === id && a.annotation === NOTE.id))
  return next.length === annotations.length ? null : next
}

const ID_ARGS = z.strictObject({ note: z.string().min(1) })

export const NOTE_ADD = kit.defineAction({
  id: "note-add",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Add a note to things in the book (only the user adds notes): workroom is the id of the workroom it is sent to (refused if no such workroom); anchors are the ids of the things it is about (items, lines, list rows, tree nodes, folder rows; one or more, not pages; the bubble stands by the last). bubble (default true) shows the start of the text in a bubble. images: ids of images the user put with it (up to 3). request: the action the user asks the AI to perform and the arguments the user chose (not an action only the user performs). removeOnRead: whether it is removed once it is read. Returns the new note's id.",
  title: "Add note",
  target: "annotations",
  userOnly: true,
  args: z.strictObject({
    workroom: idRef(z.string().min(1)),
    anchors: AnchorsArg,
    text: TEXT,
    bubble: z.boolean().optional(),
    images: IMAGES.optional(),
    removeOnRead: z.boolean(),
    request: NoteRequestSchema.optional(),
  }),
  run: ({ annotations, ...on }, args, ctx) => {
    const refused = args.request && noteRequestRefusal(ctx.catalog, args.request)
    if (refused) return { declined: refused }
    const id = freshId(
      ctx.newId,
      annotations.map(a => a.id),
    )
    const props: NoteProps = withImages(
      {
        workroom: args.workroom,
        text: args.text,
        bubble: args.bubble ?? true,
        addedAt: ctx.now,
        removeOnRead: args.removeOnRead,
        ...(args.request ? { request: args.request } : {}),
      },
      args.images,
    )
    const note: Annotation = { id, annotation: NOTE.id, anchors: args.anchors, props }
    return { next: { ...on, annotations: [...annotations, note] }, result: { note: id } }
  },
})

export const NOTE_UPDATE = kit.defineAction({
  id: "note-update",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Change a note's text, its images (the whole list; empty removes them), whether it shows a bubble or whether it is removed once it is read (only the user). Changing the text or the images makes it unread again (sent again). Refused if nothing changes.",
  title: "Change note",
  target: "annotations",
  userOnly: true,
  args: z.strictObject({
    note: z.string().min(1),
    text: TEXT.optional(),
    images: IMAGES.optional(),
    bubble: z.boolean().optional(),
    removeOnRead: z.boolean().optional(),
  }),
  run: ({ annotations, ...on }, { note, images, ...change }) => {
    const next = changeNote(annotations, note, p => {
      const changed = withImages({ ...p, ...change }, images ?? p.images)
      if (changed.text === p.text && sameImages(changed.images, p.images))
        return changed.bubble === p.bubble && changed.removeOnRead === p.removeOnRead ? null : changed
      const { readAt: _, talkedAt: __, ...unread } = changed
      return unread
    })
    if (next) return { next: { ...on, annotations: next }, result: {} }
    return findNote(annotations, note) ? { declined: `the note ${note} would not change` } : noNote(note)
  },
})

export const NOTE_READ = kit.defineAction({
  id: "note-read",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Tell the user a note reached AI: it is marked read. Refused if it is already read, or if it is sent to a workroom other than yours.",
  title: "Mark note read",
  target: "annotations",
  args: ID_ARGS,
  run: ({ annotations, ...on }, args, ctx) => {
    const props = noteIn(annotations, args.note)
    if (!props) return noNote(args.note)
    if (props.readAt) return { declined: `the note ${args.note} is read already` }
    if (isAI(ctx.actor) && props.workroom !== workroomOfActor(ctx.actor))
      return { declined: `the note ${args.note} is sent to another workroom, not yours` }
    const next = changeNote(annotations, args.note, p => ({ ...p, readAt: ctx.now }))
    return next ? { next: { ...on, annotations: next }, result: {} } : noNote(args.note)
  },
})

// 利用者トリガートークのとき（matomezu が行う）: 話した AI のワークルームに送った伝言のうち、読まれていて、読んだら消す物でなく、まだ会話の時点の無い物に、会話の時点を付ける（そこから伝言期限が数え始まる）
export const NOTE_TALKED = kit.defineAction({
  id: "note-talked",
  attach: { annotations: [NOTE.id] },
  aiDescription:
    "Done by matomezu when the user talks to AI: the notes sent to that AI's workroom that it has read start their expiry.",
  title: "Start note expiry",
  target: "annotations",
  userOnly: true,
  runsWhenUserTalks: true,
  args: z.strictObject({}),
  run: ({ annotations, ...on }, _args, ctx) => {
    let changed = false
    const next = annotations.map(a => {
      if (a.annotation !== NOTE.id) return a
      const p = a.props as NoteProps
      if (!p.readAt || p.talkedAt || p.removeOnRead || p.workroom !== ctx.talkedWorkroom) return a
      changed = true
      return { ...a, props: { ...p, talkedAt: ctx.now } }
    })
    return changed
      ? { next: { ...on, annotations: next }, result: {} }
      : { declined: "no note sent to the workroom talked to is read and waiting to start its expiry" }
  },
})

export const NOTE_REMOVE = kit.defineAction({
  id: "note-remove",
  attach: { annotations: [NOTE.id] },
  aiDescription: "Remove a note (only the user).",
  title: "Remove note",
  target: "annotations",
  userOnly: true,
  args: ID_ARGS,
  run: ({ annotations, ...on }, args) => {
    const next = withoutNote(annotations, args.note)
    return next ? { next: { ...on, annotations: next }, result: {} } : noNote(args.note)
  },
})
export { NOTE_EXPIRY } from "./expiry"

// 物の無い所を囲んだ画面: スクリーンかダイアログの定義 screen と、その題名 title（画面レコードを作るときに渡す）。
// 伝言はその画面の画面レコードに付く。画面レコードが在るかは、送るときに引く（スタンドを開いてから、ほかの窓が作ることがある）
export interface ScreenOn {
  screen: ScreenAbout
  title: string
}
// スタンドの伝言が付く所: ページ page か、レコード（種類 subject の id record）か、ブックかブックの外のバインダ book か、画面（新しく書く伝言だけ）
export type NoteOn = { page: string } | RecordOn | BookOn | ScreenOn
export const isRecordOn = (on: NoteOn): on is RecordOn => "record" in on
export const isBookOn = (on: NoteOn): on is BookOn => "book" in on
export const isScreenOn = (on: NoteOn): on is ScreenOn => "screen" in on
// 伝言の宛先 on の、アノテーションの宛先（ページならその id、画面ならその画面レコード。画面レコードがまだ無ければ undefined）。
// screenRecord は、画面の画面レコードの id（無ければ undefined）
export const noteToOf = (on: NoteOn, screenRecord?: string): string | RecordOn | BookOn | undefined =>
  isScreenOn(on)
    ? screenRecord === undefined
      ? undefined
      : { subject: SCREEN_RECORD.id, record: screenRecord }
    : isRecordOn(on) || isBookOn(on)
      ? on
      : on.page
// 伝言の書きかけの向け先（伝言を付けるページかレコード。画面は、画面レコードが在っても無くても同じ向け先）
export const unfinishedOnOf = (on: NoteOn): UnfinishedOn =>
  isScreenOn(on)
    ? { record: { kind: SCREEN_RECORD.id, id: aboutKey(on.screen) } }
    : isRecordOn(on)
      ? { record: { kind: on.subject, id: on.record } }
      : isBookOn(on)
        ? { book: on.book }
        : { page: on.page }

// 伝言の宛先 on にアノテーションのアクション action を引数 args で行う、アクションバルクの並び（runBulk に渡す）。screenRecord は、画面の画面レコードの id（無ければ undefined）。
// 画面で画面レコードがまだ無ければ、作るアクションのあとに、作った画面レコードへ行う（fill）
export function noteStepsOf(on: NoteOn, screenRecord: string | undefined, action: string, args: unknown): BulkStep[] {
  if (!isScreenOn(on)) return [{ action, args, on: actionOnOf(on), fill: [] }]
  if (screenRecord !== undefined)
    return [{ action, args, on: { subject: SCREEN_RECORD.id, record: screenRecord }, fill: [] }]
  return [
    { action: SCREEN_RECORD_ADD.id, args: { about: on.screen, title: on.title }, on: NO_ON, fill: [] },
    {
      action,
      args,
      on: { subject: SCREEN_RECORD.id, record: NO_SCREEN_RECORD },
      fill: [{ into: "on.record", result: 0, path: "screenRecord" }],
    },
  ]
}
// 作る前の画面レコードの id の代わり（fill が作った画面レコードの id に置き換える）
const NO_SCREEN_RECORD = "none"
// ページかレコードかブックの on を、アクションの宛先（perform の on）にした物
const actionOnOf = (on: { page: string } | RecordOn | BookOn): ActionOn =>
  isRecordOn(on) ? { subject: on.subject, record: on.record } : on

// 近くのスタンドで書いている伝言（スクリーンごとに 1 つ。ブックのデータには入れない）: 付く所 on と、何を開いているか note。
// 新しく書く伝言（note が NEW_NOTE）は、付ける先 anchors（スタンドは最後の物のそばに出す。消えていれば、見えている所の右上に出す）・選んだ送り先 workroom（まだ選んでいなければ NO_RECIPIENT）・書いている文 text・
// 添えた画像 images（無ければ無し）・読んだら消すか removeOnRead（開いたときはいつもオン）と、
// スパンを選んだときのそのフィールドの字 texts（フィールド → 字。書いている間に字が変われば、スパンをその字から今の字へ写す。newNoteAnchors）を持ち、
// 付けた伝言は、書き直している文 text と画像の並び images（直していなければ無い）だけを持つ。開いたページを離れても持ち続け、戻ると同じスタンドを出す
// （同じページを 2 つのステージで開いていれば、カレントのステージに出す）
export type NoteStandState = { on: NoteOn } & (
  | {
      note: typeof NEW_NOTE
      anchors: Anchors
      texts: Readonly<Record<string, string>>
      workroom: string
      text: string
      quote?: string // 四角で囲んだ字の引用（text の書き始め。text がこのままの間は、マークでも示せる）
      images?: readonly string[]
      removeOnRead: boolean
      landed?: string
      tab?: NoteTab
      first?: string | undefined // 決まっている初めの送り先（スタンドが書いておく。この送り先へ送っても、覚えた送り先を変えない）
      request?: NoteRequest // 添える依頼アクション（args は決まった引数と、利用者が選んだ引数。おまかせの物は無い）
      noBird?: true // 送り先の鳥を出さない（付ける物のそばが狭いとき）
    }
  | { note: string; text?: string; images?: readonly string[] }
)
export const NOTE_STAND = kit.definePluginStateOf<NoteStandState>()({ id: "note-stand", scope: "screen" })

// 新しく書く伝言のスタンドのタブ: 管理者経由（送り先は管理者。ワンタッチ操作は管理者への伝言）と個別指示（送り先を選ぶ。ワンタッチ操作はアクションを行う）。
// 開いたときは選んでおらず（tab が無い）、スタンドが、管理者がいれば管理者経由、いなければ個別指示を選んでいるものとして出し、それを tab に書いておく
export const NOTE_TABS = ["admin", "direct"] as const
export type NoteTab = (typeof NOTE_TABS)[number]
export const shownTab = (tab: NoteTab | undefined, hasAdmin: boolean): NoteTab => tab ?? (hasAdmin ? "admin" : "direct")

// 送り先をまだ選んでいない値（スタンドが、選べる行の先頭を選んでいるものとして出す）
export const NO_RECIPIENT = ""

// この窓で前に選んだ送り先（「AIに伝える」を開いたときに選んでおく。選び直したときと、付けたときに書く）
export const NOTE_LAST_RECIPIENT = kit.definePluginStateOf<string>()({ id: "note-last-recipient", scope: "window" })

// 新しく書く伝言か
export const isNewNote = (stand: NoteStandState): stand is Extract<NoteStandState, { note: typeof NEW_NOTE }> =>
  stand.note === NEW_NOTE

// ctx の窓で前に選んだ送り先（無ければ NO_RECIPIENT）
const lastRecipient = (ctx: ScreenCommandContext): string => {
  const last = ctx.pluginState(NOTE_LAST_RECIPIENT)
  return last === NO_STATE ? NO_RECIPIENT : last
}

// 鳥ツールが、レコードを名指したアンカーの付いた物に付けるときの引数: 付ける物の id と、その物のレコード（伝言はそのレコードに付く）。
// quote は書き始めの本文（四角で囲んだ字の引用。無ければ空から書く）。request は添える依頼アクション（args は決まった引数。利用者が選ぶ引数はスタンドで足す）。
// noBird は送り先の鳥を出さない（付ける物が題の帯のボタンなど、そばが狭いとき）
export interface RecordAnchors {
  anchors: readonly string[]
  record: AnnotatedRecord
  quote?: string
  text?: string // 書き始めの本文（引用でなく、利用者がそのまま送れる文。quote があればそちら）
  request?: NoteRequest
  noBird?: true
}
// 鳥ツールが、ブックかブックの外のバインダを名指したアンカーの付いた物に付けるときの引数: そのブックかバインダ book（付ける物はその id だけ）と、書き始めの本文 quote
export interface BookAnchor {
  book: string
  quote?: string
}
// 鳥ツールが、ページの物に、書き始めの本文 quote を添えて付けるときの引数
export interface QuotedAnchors {
  anchors: readonly Anchor[]
  quote: string
}
// 付ける物 ids を、伝えるコマンドの引数にした物（recordOf はアンカーが名指したレコード、bookOf はブック。2 つ以上のレコードかブックにまたがるか、
// ブックとほかの物が混ざれば null）。quote は書き始めの本文（空なら添えない）
export function tellArgOf(
  ids: readonly string[],
  recordOf: (id: string) => AnnotatedRecord | undefined,
  bookOf: (id: string) => string | undefined,
  quote = "",
): readonly string[] | RecordAnchors | QuotedAnchors | BookAnchor | null {
  const books = ids.flatMap(id => {
    const book = bookOf(id)
    return book === undefined ? [] : [book]
  })
  const book = books[0]
  if (book !== undefined) {
    if (books.length !== ids.length || books.some(b => b !== book)) return null
    return quote === "" ? { book } : { book, quote }
  }
  const recorded = ids.flatMap(id => {
    const record = recordOf(id)
    return record ? [{ id, record }] : []
  })
  const first = recorded[0]
  if (!first) return quote === "" ? ids : { anchors: ids, quote }
  const same = recorded.every(r => r.record.subject === first.record.subject && r.record.id === first.record.id)
  if (!same) return null
  const anchors = recorded.map(r => r.id)
  return quote === "" ? { anchors, record: first.record } : { anchors, record: first.record, quote }
}

// 鳥ツールが、物の無い所を囲んだときの引数: 囲んだ所を含む画面 screen（スクリーンかダイアログの定義）とその題名 title（画面レコードを作るときに渡す。
// 送るコマンドの文脈からはダイアログの定義を引けないので、囲んだ画面で引いて渡す）、囲んだ所 range（画面区画の並びと割合と、囲んだときの鳥レンジ表示対象）、書き始めの本文 quote
export interface ScreenAnchors {
  screen: ScreenAbout
  title: string
  range: BirdRange
  quote?: string
}
type TellArg = Anchor | readonly Anchor[] | RecordAnchors | QuotedAnchors | BookAnchor | ScreenAnchors
const isScreenArg = (arg: TellArg | undefined): arg is ScreenAnchors =>
  typeof arg === "object" && arg !== null && !Array.isArray(arg) && "screen" in arg && "range" in arg
const isRecordArg = (arg: TellArg | undefined): arg is RecordAnchors =>
  typeof arg === "object" && arg !== null && !Array.isArray(arg) && "record" in arg
const isBookArg = (arg: TellArg | undefined): arg is BookAnchor =>
  typeof arg === "object" && arg !== null && !Array.isArray(arg) && "book" in arg && !("anchors" in arg)
const isQuotedArg = (arg: TellArg | undefined): arg is QuotedAnchors =>
  typeof arg === "object" && arg !== null && !Array.isArray(arg) && "quote" in arg && !("record" in arg)

// レコードに付ける、新しく書く伝言のスタンド（付ける物が無ければ undefined）
function newRecordStand(ctx: ScreenCommandContext, arg: RecordAnchors): NoteStandState | undefined {
  const anchors = anchorsOf([...arg.anchors])
  if (anchors === NO_ANCHORS) return undefined
  const on = { subject: arg.record.subject, record: arg.record.id }
  const quote = arg.quote ? { quote: arg.quote } : {}
  return {
    on,
    note: NEW_NOTE,
    anchors,
    texts: {},
    workroom: lastRecipient(ctx),
    text: arg.quote ?? arg.text ?? "",
    ...quote,
    removeOnRead: true,
    ...(arg.request ? { request: arg.request } : {}),
    ...(arg.noBird ? { noBird: true as const } : {}),
  }
}

// ブックかブックの外のバインダに付ける、新しく書く伝言のスタンド（付ける物はその id）
function newBookStand(ctx: ScreenCommandContext, arg: BookAnchor): NoteStandState {
  return {
    on: { book: arg.book },
    note: NEW_NOTE,
    anchors: [arg.book],
    texts: {},
    workroom: lastRecipient(ctx),
    text: arg.quote ?? "",
    ...(arg.quote ? { quote: arg.quote } : {}),
    removeOnRead: true,
  }
}

// 画面に付ける、新しく書く伝言のスタンド
function newScreenStand(ctx: ScreenCommandContext, arg: ScreenAnchors): NoteStandState | undefined {
  const anchors = anchorsOf([arg.range])
  if (anchors === NO_ANCHORS) return undefined
  return {
    on: { screen: arg.screen, title: arg.title },
    note: NEW_NOTE,
    anchors,
    texts: {},
    workroom: lastRecipient(ctx),
    text: arg.quote ?? "",
    ...(arg.quote ? { quote: arg.quote } : {}),
    removeOnRead: true,
  }
}

// 同じページ page で選び直したときに、書いていた伝言 before から引き継ぐ物: 送り先・タブ・読んだら消すかと、利用者が書いた文と画像
// （手を付けていない引用は書いた文に数えない。書いた文があれば、新しく囲んだ字の引用より優先する）。引き継ぐ伝言でなければ空
function carriedOver(before: NoteStandState | typeof NO_STATE, page: string): Partial<NewNoteState> {
  if (before === NO_STATE || !isNewNote(before) || before.request) return {}
  if (!("page" in before.on) || before.on.page !== page) return {}
  const { workroom, tab, removeOnRead, text, images } = before
  return {
    workroom,
    removeOnRead,
    ...(tab ? { tab } : {}),
    ...(text.trim() === "" || text === before.quote ? {} : { text }),
    ...(images ? { images } : {}),
  }
}

// 伝言のコマンド: 結び付く物（押した物・選んだ字のスパン・四角で囲んだ物の並び）の最後の 1 つのそばに、AI に伝えるスタンドを出す（伝言を書くか、マークで示す）。
// 鳥ツールのレイヤーが呼ぶ。ワークルームが無ければ押せない（認可ステップ recipient-present）。
// レコードを名指した物（RecordAnchors）なら、伝言はそのレコードに付き、物の無い所を囲んだ画面（ScreenAnchors）なら、その画面の画面レコードに付く。四角で囲んだ字を添えれば（quote）、伝言の本文はその引用から書き始める（同じページで書いていた文があれば、その文を引き継ぐ）。ステージでない所（道具を使うスクリーン）では、レコードを名指した物にだけ付ける
export const TELL_AI = kit.defineCommand(
  {
    id: "tell-ai",
    title: "Tell AI",
    performs: [NOTE_ADD.id, MARK_ADD.id],
    run: (ctx, a, arg: TellArg) => {
      if (isScreenArg(arg)) {
        const stand = newScreenStand(ctx, arg)
        if (stand) a.updatePluginState(NOTE_STAND, () => stand)
        return
      }
      if (isBookArg(arg)) {
        const stand = newBookStand(ctx, arg)
        a.updatePluginState(NOTE_STAND, () => stand)
        return
      }
      if (ctx.page === NO_PAGE) return
      if (isRecordArg(arg)) {
        const stand = newRecordStand(ctx, arg)
        if (stand) a.updatePluginState(NOTE_STAND, () => stand)
        return
      }
      const page = ctx.page.id
      const quoted = isQuotedArg(arg) ? arg : undefined
      const listed = quoted ? quoted.anchors : Array.isArray(arg) ? (arg as readonly Anchor[]) : [arg as Anchor]
      const anchors = anchorsOf([...listed])
      if (anchors === NO_ANCHORS) return
      const opened = ctx.page
      const texts = Object.fromEntries(
        anchors.flatMap(x => (isSpanAnchor(x) ? [[x.field, textField(opened, x.field)]] : [])),
      )
      a.updatePluginState(NOTE_STAND, () => ({
        on: { page },
        note: NEW_NOTE,
        anchors,
        texts,
        workroom: lastRecipient(ctx),
        text: quoted?.quote ?? "",
        ...(quoted?.quote ? { quote: quoted.quote } : {}),
        removeOnRead: true,
        ...carriedOver(ctx.pluginState(NOTE_STAND), page),
      }))
    },
    when: hasOpenedPage,
  },
  {
    run: (ctx, a, arg) => {
      const stand = isScreenArg(arg)
        ? newScreenStand(ctx, arg)
        : isRecordArg(arg)
          ? newRecordStand(ctx, arg)
          : isBookArg(arg)
            ? newBookStand(ctx, arg)
            : undefined
      if (stand) a.updatePluginState(NOTE_STAND, () => stand)
    },
    when: ctx => ctx.toolSet !== NO_TOOL_SET,
    accepts: (_ctx, arg) => isRecordArg(arg) || isScreenArg(arg) || isBookArg(arg),
  },
)

// 鳥ツール: 押した物 1 つ（字なら選んだ字、四角で囲めば囲んだ物）のそばに、AI に伝えるスタンドを出す道具（押したのは鳥ツールのレイヤー BirdToolLayer が受ける）。
// どの組にも入る（joins）。伝言もマークも付けられなければ使えない
export const BIRD_TOOL = kit.defineTool({
  id: "bird",
  title: "Bird tool",
  performs: [NOTE_ADD.id, MARK_ADD.id],
  joins: EVERY_TOOL_SET,
})

// 付けた伝言 note を、その伝言のそばのスタンドで開く（吹き出し・角の絵から）。page か subject と record か book は、伝言の付く所。同じ伝言を書き直している間は、書きかけを残す
type OpenArg = { note: string } & NoteOn
const openNote = (ctx: ScreenCommandContext, a: CommandActions, args: OpenArg) => {
  const now = ctx.pluginState(NOTE_STAND)
  if (now !== NO_STATE && now.note === args.note) return
  const { note, ...on } = args
  a.updatePluginState(NOTE_STAND, () => ({ on, note }))
}
export const NOTE_OPEN = kit.defineCommand(
  {
    id: "note-open",
    shownToVisitors: true,
    title: "Open note",
    run: (ctx, a, args: OpenArg) => openNote(ctx, a, args),
    when: hasOpenedPage,
  },
  {
    run: (ctx, a, args) => {
      if (isRecordOn(args) || isBookOn(args)) openNote(ctx, a, args)
    },
    when: ctx => ctx.toolSet !== NO_TOOL_SET,
  },
)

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

type NewNoteState = Extract<NoteStandState, { note: typeof NEW_NOTE }>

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
// 新しく書く伝言は、文が書けていて、送り先を選んでいて、付ける物が消えていなければ（今の字の位置で）付ける。付けた伝言は、文が書けていて、文か画像が変わったら再送する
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

// 個別指示のタブで選んでいるものとする送り先: 選んだワークルームが在ればそれ（空室でも）、選んでいないか無くなったら、空室でない先頭のワークルーム、それも無ければ先頭のワークルーム（無ければ NO_RECIPIENT）。
// rooms はワークルームの id（並べる順）、occupied はそのうち空室でない物。スタンドは、これを送り先に書いておく（送るコマンドは書いてある送り先で送る。空室には伝言を付けられない）
export const shownRecipient = (workroom: string, rooms: readonly string[], occupied: readonly string[]): string =>
  rooms.includes(workroom) ? workroom : (occupied[0] ?? rooms[0] ?? NO_RECIPIENT)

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
  const note = notes.find(a => a.id === stand.note && a.annotation === NOTE.id)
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

export type { QuickActions, QuickPerform } from "./quick-actions"
export { RECIPIENT_PRESENT } from "./recipient-present"
export type { NoteRequest, NoteRequestChoice, NoteRequestOffer } from "./request"
