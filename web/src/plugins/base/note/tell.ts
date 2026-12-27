// AI に伝えるスタンドを開く: 鳥ツールと、鳥ツールが呼ぶコマンド tell-ai（押した物・選んだ字・囲んだ物のそばに、伝言を書くかマークで示すスタンドを出す）、付けた伝言を開くコマンド note-open。
// 2 つのコマンドは、道具を使うスクリーンでも呼べ、そこではページの伝言は扱わない

import { type Anchor, anchorsOf, type BirdRange, isSpanAnchor, NO_ANCHORS, textField } from "../../../core/annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import { EVERY_TOOL_SET } from "../../../core/def/tool"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { NO_TOOL_SET } from "../../../core/tools"
import { type CommandActions, NO_PAGE, type ScreenCommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import { MARK_ADD } from "../mark"
import type { ScreenAbout } from "../screen-record"
import { hasOpenedPage } from "../utils/opened-page"
import { NOTE_ADD } from "./actions"
import { NEW_NOTE } from "./ids"
import { isBookOn, isRecordOn, type NoteOn } from "./note-on"
import { NO_RECIPIENT, NOTE_LAST_RECIPIENT, NOTE_STAND, type NoteStandState } from "./note-stand"
import type { NoteRequest } from "./request"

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

// 伝言のコマンド: 結び付く物（押した物・選んだ字のスパン・四角で囲んだ物の並び）の最後の 1 つのそばに、AI に伝えるスタンドを出す（伝言を書くか、マークで示す）。
// 鳥ツールのレイヤーが呼ぶ。ワークルームが無ければ押せない（認可ステップ recipient-present）。
// レコードを名指した物（RecordAnchors）なら、伝言はそのレコードに付き、物の無い所を囲んだ画面（ScreenAnchors）なら、その画面の画面レコードに付く。四角で囲んだ字を添えれば（quote）、伝言の本文はその引用から書き始める。ステージでない所（道具を使うスクリーン）では、レコードを名指した物にだけ付ける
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
