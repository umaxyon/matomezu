// アクションを行う、データを変える入口。対象で使えるアクションかと引数の形を確かめてから run する。
// 使えるかは、book・page・annotations が対象ならアクションが名指すページのタイプ（名指さなければ、タイプに依らない付く先だけ）、library・settings と対象の定義の種類が対象ならインスタンスのコントロールセンターが決める（コントロールセンターが無ければ断る）。
// その前に認可ステップ（core/def/permission.ts）が止められ、run の結果も認可ステップが守らせることを守っていなければ断る（denied）

import type { z } from "zod"
import { isAI } from "./actor"
import {
  type Annotation,
  annotationsSettle,
  type BookAnnotations,
  type PageAnnotations,
  type RecordAnnotations,
} from "./annotation"
import { isBinderBackgroundAmong } from "./binder-background"
import { findActionPage, findPage, keepsPageTypes, NO_PAGE, titlesHold } from "./book"
import { bookAnnotationsSettle } from "./book-annotation"
import { pageSettles } from "./book-read"
import type { ActionId, ActionTable } from "./catalog"
import { pageChangeOf } from "./changes"
import type { CoreCatalog } from "./core-catalog"
import {
  type ActionContext,
  type ActionDef,
  type ActionTarget,
  type AIEditTicketChange,
  type Done,
  type OtherRecord,
  type RefreshRequest,
  type SubjectData,
  takesBook,
} from "./def/action"
import type { SentPayload } from "./def/payload"
import type { BackyardEntries } from "./def/permission"
import type { Folder, Library } from "./folders"
import { libraryOf, withBinderEntry } from "./folders-books"
import { outsideBinderIn } from "./folders-tree"
import { idInText } from "./id-in-text"
import { skipping } from "./ids"
import { broken, brokenPage, brokenRecord, normalized, normalizedPage, receivesFromPlugin } from "./mediator"
import { isRecordTarget, recordSettles, settles } from "./perform-checks"
import { backyardPageMissed, libraryRefusal, normalizedLibrary } from "./perform-library"
import { NOT_IN_BOOK, type PermitContext, type Permitted, permits } from "./perform-permit"
import {
  actionFault,
  badArgs,
  binderBackgroundPage,
  brokenResult,
  type NoPage,
  noPage,
  othersRefused,
  PAGE_TYPE_KEPT,
  type Refused,
  ranRefused,
  refusedInBackyard,
  refusedWith,
  titleTakenInBook,
} from "./perform-refusals"
import { annotatedId, isDone, onBook, onRecord, parseArgs, rowIdsIn, runAction } from "./perform-run"
import { sendsOf } from "./perform-sends"
import { backyardEntryIn } from "./permission-input"
import type { ItemPage } from "./placed"
import { recordAnnotationsSettle } from "./record-annotation"
import { recordChanges } from "./record-changes"
import { withAfterSource } from "./record-source"
import type { BinderEntry, Book, StageLineup } from "./schema/book"

type ActionOf<Id extends ActionId> = ActionTable[Id]
export type TargetOf<Id extends ActionId> = ActionOf<Id>["target"]
// ページが対象のアクションを行うときに渡す対象: ページを持っているブックと、そのページの id（run が受けるのは、そのページだけ）
interface PageInBook {
  book: Book
  page: string
}

// ブックの外のページに、ページが対象のアクションを行うときに渡す対象: そのページの id と値 held と、認可ステップに見せるフォルダの列 folders
// （core/folders-tree.ts の permissionFoldersOf。入れているバインダだけか空）
export interface PageOutsideBook {
  book: typeof NOT_IN_BOOK
  page: string
  held: ItemPage
  folders: readonly Folder[]
}
export type PageAt = PageInBook | PageOutsideBook

// ブックの外のバインダに、ブックが対象のアクションを行うときに渡す対象: そのバインダの id と、それを持っている書庫
// （run が受けるのは、バインダの id とそのバインダ 1 つだけの並び。行った後の対象は、バインダを書き戻した書庫）
export interface BinderOutsideBook {
  book: typeof NOT_IN_BOOK
  binder: string
  library: Library
}
// ページのアノテーションが対象のアクションを行うときに渡す対象: 宛先のページ（ブックの中か外）と、そのページのアノテーションの並び
// （run が受けるのは、そのページと並び）
export type AnnotationsAt = PageAt & { annotations: readonly Annotation[] }
// レコードのアノテーションが対象のアクションを行うときに渡す対象: 宛先のレコード（種類と id と、今のレコード）と、そのアノテーションの並び
// （run が受けるのは、種類と id と並び）
export type RecordAnnotationsAt = {
  holder: { subject: string; id: string; record: unknown }
  annotations: readonly Annotation[]
}
// ブックのアノテーションが対象のアクションを行うときに渡す対象: 宛先のブックか、ブックの外のバインダ（それを持っている書庫と）と、そのアノテーションの並び
// （run が受けるのは、ブックかバインダの id と並び）
export type BookAnnotationsAt = {
  annotated: Book | BinderOutsideBook
  annotations: readonly Annotation[]
}
export type SubjectOf<Id extends ActionId> =
  TargetOf<Id> extends "page"
    ? PageAt
    : TargetOf<Id> extends "annotations"
      ? AnnotationsAt | RecordAnnotationsAt | BookAnnotationsAt
      : TargetOf<Id> extends "book"
        ? Book | BinderOutsideBook
        : SubjectData<TargetOf<Id>>
// 行った後の対象（ページが対象のアクションは、ページを替えたブックか、渡した対象 S がブックの外のページなら、そのページ。
// ブックが対象のアクションは、渡した対象 S がブックの外のバインダなら、バインダを書き戻した書庫）
type NextOf<Id extends ActionId, S = SubjectOf<Id>> =
  TargetOf<Id> extends "page"
    ? S extends PageOutsideBook
      ? ItemPage
      : Book
    : TargetOf<Id> extends "book"
      ? S extends BinderOutsideBook
        ? Library
        : Book
      : SubjectData<TargetOf<Id>>
export type ArgsOf<Id extends ActionId> = z.input<ActionOf<Id>["args"]>
export type ResultOf<Id extends ActionId> =
  ActionOf<Id> extends ActionDef<infer _T, infer _A, infer R, infer _I> ? R : never

// others はレコードが対象のアクションが、宛先のほかに変えたレコード（同じ種類か、writes に書いた種類。確かめ終えた物）
export type Performed<Id extends ActionId, S = SubjectOf<Id>> =
  | {
      ok: true
      next: NextOf<Id, S>
      result: ResultOf<Id>
      others?: readonly OtherRecord<never>[]
      aiEditTickets?: readonly AIEditTicketChange[]
      payloads?: readonly SentPayload[]
      refreshRequest?: RefreshRequest
    }
  | Refused

// 対象 subject に、アクション id を引数 args で行う
export function perform<Id extends ActionId, S extends SubjectOf<Id> = SubjectOf<Id>>(
  subject: S,
  id: Id,
  args: ArgsOf<Id>,
  ctx: ActionContext,
): Performed<Id, S> {
  return performById(subject, id, args, ctx) as Performed<Id, S>
}

// perform と同じく行う。どのアクションかを型で言えないとき（乗せた変更・世界から引いた対象など）に、id を文字で渡す（無いアクションなら unknown で断る）
export function performById(subject: unknown, id: string, args: unknown, ctx: ActionContext): Performed<ActionId> {
  const action: ActionDef | undefined = ctx.catalog.actions.get(id)
  if (!action) return { ok: false, reason: "unknown" }
  // レシーバーは、届いた 1 通からだけ行う（AI や画面が直に行えば、届いた 1 通のふりになる）
  if (action.receives && !ctx.received)
    return {
      ok: false,
      reason: "refused",
      detail: "this action only receives payloads; answer a message that asks for a reply with send_message replyTo",
    }
  // 届いた 1 通からは、レシーバーだけを行う
  if (!action.receives && ctx.received)
    return { ok: false, reason: "refused", detail: `${id} is not an action that receives payloads` }
  // レシーバーは、送ってよいプラグインが送った 1 通だけを受ける
  if (ctx.received && !receivesFromPlugin(action, ctx.received.plugin))
    return {
      ok: false,
      reason: "refused",
      detail: `${id} does not receive payloads from the plugin ${ctx.received.plugin}`,
    }
  // レコード・ブックのアノテーションが対象か、宛先がブックの外のページ・バインダなら、前置きのあと、その道の結果の確かめだけをする
  const alone = (at: unknown, done: (ran: Ran) => Performed<ActionId>, runOn?: unknown, given = ctx) => {
    const out = ranAlone(action, at, args, given, runOn)
    return out.ok ? done(out.ran) : out
  }
  if (action.target === "annotations" && onRecord(subject))
    return alone(subject, ran => recordAnnotationsDone(action, subject, ran, ctx))
  if (action.target === "annotations" && onBook(subject))
    return alone(subject, ran => bookAnnotationsDone(action, subject, ran, ctx))
  if (action.target === "page" || action.target === "annotations") {
    const at = subject as PageAt
    // バインダ背景のページには、アノテーションを付けず、AI はページが対象のアクションのうち slide で付く物（形を直すアクション）でだけ直す
    const declines = action.target === "annotations" || (isAI(ctx.actor) && action.attach?.slides !== true)
    if (at.book === NOT_IN_BOOK) {
      if (declines && isBinderBackgroundAmong(at.folders, at.page)) return binderBackgroundPage(at.page)
      return alone(at, ran => outsidePageDone(action, at, ran, ctx))
    }
    if (findActionPage(at.book, at.page) === NO_PAGE) return noPage(at.page)
    if (declines && findPage(at.book, at.page) === NO_PAGE) return binderBackgroundPage(at.page)
  }
  if (action.target === "book" && (subject as BinderOutsideBook).book === NOT_IN_BOOK) {
    const at = subject as BinderOutsideBook
    const was = outsideBinderOf(action, at)
    if ("ok" in was) return was
    // run には、バインダの id とそのバインダ 1 つだけの並びを渡す。run が振る id は、書庫のどの行の id とも、バインダの中のどの id とも重ならない
    const given: StageLineup = { id: was.id, lineup: [was] }
    const newId = skipping(ctx.newId, () => rowIdsIn(at.library))
    return alone(at, ran => outsideBinderDone(action, at, was, ran, ctx), given, { ...ctx, newId })
  }
  // ブックを変えるアクション（ブックが対象か、ページが対象）の、行う前のブック
  const before =
    action.target === "book" ? (subject as Book) : action.target === "page" ? (subject as PageInBook).book : undefined
  const parsed = parsedFor(action, args, subject, ctx)
  if ("ok" in parsed) return parsed
  const out = ranPermitted(action, subject, parsed, ctx)
  if (!out.ok) return out
  const { ran } = out
  // 書庫が対象なら、行う前と後の書庫から組んだブック（確かめは、ブックの値で行う）
  const wasBooks = action.target === "library" ? libraryOf(subject as Library) : undefined
  const next = before
    ? normalized(ctx.catalog, action, before, ran.next as Book)
    : wasBooks
      ? normalizedLibrary(ctx.catalog, action, subject as Library, ran.next as Library)
      : ran.next
  if (!next) return brokenResult(id, `the shape of the ${action.target === "library" ? "library" : "book"}`)
  const done = { ...ran, next }
  // アノテーションのアクションはページを変えない（変えたら runAction が断る）。認可ステップの keeps は、変わらないブックで見る
  const pair = subject as unknown as AnnotationsAt & PageInBook
  if (wasBooks) {
    // 認可ステップの確かめは、同じ書き込みで変えるレコードも重ねて読む
    const after = withAfterSource(ctx.catalog, ctx, (ran.others ?? []) as readonly OtherRecord<never>[])
    const refusal = libraryRefusal(after, action, subject as Library, next as Library)
    if (refusal) return refusal
  }
  // ブックが対象・ページが対象のアクションは、ブックの置き場所を変えないので、前と後のバックヤードは同じ
  const entriesOf = (book: Book): BackyardEntries => {
    const entry = backyardEntryIn(ctx, book.id)
    return entry ? { before: entry, after: entry } : {}
  }
  const permission = before
    ? broken(ctx, action, before, done.next as Book, entriesOf(before))
    : action.target === "annotations"
      ? broken(ctx, action, pair.book, pair.book, entriesOf(pair.book))
      : null
  if (permission) return { ok: false, reason: "denied", permission }
  if (before) {
    // アクションは、バックヤードに在るブックの名前を変えない（直すのは、持ち主のプラグインのフォローステップ）
    if (backyardEntryIn(ctx, before.id) && (done.next as Book).title !== before.title)
      return refusedInBackyard("a book in a backyard cannot be renamed")
    // 同じ入れ物の中の名前の重なりは、ブックの決まりで断る前に、名前が重なる断りにする
    if (!settles(ctx.catalog, done.next as Book))
      return ctx.catalog.bookSchema.safeParse(done.next).success && !titlesHold(done.next as Book)
        ? titleTakenInBook
        : brokenResult(id, "the shape or the rules of the book")
    // ページのタイプは作ったあと変えない（アクションが替えていたら断る）
    if (!keepsPageTypes(before, done.next as Book)) return refusedWith(PAGE_TYPE_KEPT)
  }
  if (action.target === "annotations") {
    const { page, annotations: next } = done.next as unknown as PageAnnotations
    if (!annotationsSettle(ctx.catalog, page, pair.annotations, next))
      return brokenResult(id, "the shape or the rules of the annotations")
  }
  const others = (ran.others ?? []) as readonly OtherRecord<never>[]
  const sends = sendsOf(action, ran, ctx)
  if ("ok" in sends) return sends
  const recordTarget = isRecordTarget(ctx.catalog, action.target)
  // 書庫が対象のアクションも、writes に書いた種類のレコードを others で変えられる（宛先のレコードは無い）
  if (recordTarget || (action.target === "library" && others.length > 0)) {
    const changes = recordChanges(ctx, action, recordTarget ? { subject, next: done.next } : undefined, others)
    if ("why" in changes) return actionFault(`${id} ${changes.why}`)
    // 認可ステップの確かめは、同じ書き込みで変える全部のレコードを重ねて読む
    const after = withAfterSource(
      ctx.catalog,
      ctx,
      changes.map(c => ({ subject: c.subject, id: c.id, record: c.next })),
    )
    // 変える全部に、形・郵便の種類・認可ステップの守らせることをかける（どれか 1 つでも合わなければ、全部を断る）
    for (const c of changes) {
      if (!recordSettles(ctx.catalog, c.subject, c.now, c.next))
        return brokenResult(id, `the shape of a record of ${c.subject}`)
      const kept = brokenRecord(after, action, c.subject, c.now, c.next)
      if (kept === "unreadable")
        return refusedWith(`${id} changes ${c.subject} ${idInText(c.id)}, which refers to what cannot be read`)
      if (kept) return { ok: false, reason: "denied", permission: kept }
    }
  } else if (others.length > 0) return othersRefused(id, action.target)
  return {
    ok: true,
    next: done.next,
    result: done.result,
    ...(others.length > 0 ? { others } : {}),
    ...(sends.aiEditTickets.length > 0 ? { aiEditTickets: sends.aiEditTickets } : {}),
    ...(sends.payloads.length > 0 ? { payloads: sends.payloads } : {}),
    ...(sends.refreshRequest ? { refreshRequest: sends.refreshRequest } : {}),
  } as Performed<ActionId>
}

// 前置きを通った run の結果（Done）
type Ran = Done<ActionTarget, unknown>

// アクション action の引数 args を通した値（列挙の印も）。書庫が対象のアクションで、通った引数の backyardPage で名乗るページが 1 枚に決まらなければ、その断り。
// perform と permitted で同じ決まりを使う
function parsedFor(
  action: ActionDef,
  args: unknown,
  subject: unknown,
  ctx: PermitContext,
): ReturnType<typeof parseArgs> | NoPage | Refused {
  const parsed = parseArgs(action, args, ctx.catalog)
  const unnamed =
    parsed.success && action.target === "library" ? backyardPageMissed(action, parsed.data, subject as Library) : null
  return unnamed ?? parsed
}

// 対象 subject に、アクション id を引数 args で行えるかを、行う前に問う（run は回さない）。引数の通し方と backyardPage の確かめは perform と同じ（parsedFor）。
// 引数が揃う前にも問えるよう、形に合わない引数は bad-args にせず、そのときは所のステップでも止めない（所が出せないため）。ほかは perform の行う前の確かめと同じ
export function permitted(subject: unknown, id: string, args: unknown, ctx: PermitContext): Permitted | Refused {
  const action: ActionDef | undefined = ctx.catalog.actions.get(id)
  if (!action) return { ok: false, reason: "unknown" }
  const parsed = parsedFor(action, args, subject, ctx)
  if ("ok" in parsed) return parsed
  const answer = permits(ctx, action, subject, parsed)
  return answer.ok ? { ok: true } : answer
}

// アクション action を、引数を通した値 parsed で対象 subject に行う前置き（どの道も同じ決まり）。
// 使えるかと認可ステップを subject で問い、引数が形に合わなければ bad-args、run を runOn（無ければ subject）に回し、断ったらその断り。断る順は、使えない・認可ステップが止める・引数が合わない・run が断る
function ranPermitted(
  action: ActionDef,
  subject: unknown,
  parsed: ReturnType<typeof parseArgs>,
  ctx: ActionContext,
  runOn: unknown = subject,
): { ok: true; ran: Ran } | Refused {
  const permitted = permits(ctx, action, subject, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  const ran = runAction(action, runOn, parsed.data, permitted.pages ? { ...ctx, permittedPages: permitted.pages } : ctx)
  return isDone(ran) ? { ok: true, ran } : ranRefused(action.id, ran)
}

// ほかのレコードを変えない道（レコード・ブックのアノテーションが対象か、宛先がブックの外のページ・バインダ）の前置き: 引数を通し、ranPermitted のあと、run が others を返したら断る
function ranAlone(
  action: ActionDef,
  subject: unknown,
  args: unknown,
  ctx: ActionContext,
  runOn?: unknown,
): { ok: true; ran: Ran } | Refused {
  const out = ranPermitted(action, subject, parseArgs(action, args, ctx.catalog), ctx, runOn ?? subject)
  return out.ok && (out.ran.others ?? []).length > 0 ? othersRefused(action.id, action.target) : out
}

// ブックが対象のアクション action を行うブックの外のバインダ at の、今のバインダ（バインダがブックの外に無いときと、ブックにだけ行えるアクション（takesBook）なら、その断り）。
// 使えるかと認可ステップは、アクションが変える所を中のページそのものに直して問う（core/perform-library.ts の binderAsksOf）
function outsideBinderOf(action: ActionDef, at: BinderOutsideBook): BinderEntry | Refused {
  const was = outsideBinderIn(at.library, at.binder)
  if (!was) return refusedWith(`there is no binder outside books with the id ${idInText(at.binder)}`)
  if (takesBook(action)) return refusedWith(`${action.id} is done on a book only, not on a binder outside books`)
  return was
}

// ブックの外のバインダ at（今のバインダ was）に行った run の結果 ran の確かめ。
// 返った並びが、同じバインダ 1 つだけでない（バインダを足した・消した・並びに直にページを置いた）か、バインダの名前を変えていたら断る（名前は、書庫が対象のアクションが変える）。
// 中のページを書き戻した書庫を、書庫が対象のアクションと同じに整えて確かめる
function outsideBinderDone(
  action: ActionDef,
  at: BinderOutsideBook,
  was: BinderEntry,
  ran: Ran,
  ctx: ActionContext,
): Performed<ActionId> {
  const [now, ...rest] = (ran.next as StageLineup).lineup
  if (now?.kind !== "binder" || rest.length > 0 || now.id !== was.id)
    return refusedWith(
      `${action.id} would add, remove or replace entries; on a binder outside books, it changes only the pages in it`,
    )
  if (now.title !== was.title || now.pageType !== was.pageType || now.settings !== was.settings)
    return refusedWith(
      `${action.id} would change the binder's title, type or settings; on a binder outside books, actions on the library change them`,
    )
  const written = withBinderEntry(at.library, was, now)
  const next = normalizedLibrary(ctx.catalog, action, at.library, written)
  if (!next) return brokenResult(action.id, "the shape of the library")
  const refusal = libraryRefusal(ctx, action, at.library, next)
  if (refusal) return refusal
  return { ok: true, next: next as never, result: ran.result as never }
}

// レコードのアノテーション at に行った run の結果 ran の確かめ（使えるかと認可ステップは、そのレコード（種類はレコードの種類）で問うた）。
// 返した並びを、レコードの答える id で確かめる（レコードは変わらないので、行った後の認可ステップの確かめは無い）
function recordAnnotationsDone(
  action: ActionDef,
  at: RecordAnnotationsAt,
  ran: Ran,
  ctx: ActionContext,
): Performed<ActionId> {
  const { annotations } = ran.next as RecordAnnotations
  const { subject, record } = at.holder
  if (!recordAnnotationsSettle(ctx.catalog, subject, record, at.annotations, annotations))
    return brokenResult(action.id, `the shape or the rules of the annotations on a record of ${subject}`)
  return { ok: true, next: ran.next as never, result: ran.result as never }
}

// ブックのアノテーション at（宛先はブックか、ブックの外のバインダ）に行った run の結果 ran の確かめ（使えるかと認可ステップは、そのブック（バインダなら中のページそのもの）で問うた）。
// 返した並びを確かめる（ブックは変わらないので、行った後の認可ステップの確かめは無い）
function bookAnnotationsDone(
  action: ActionDef,
  at: BookAnnotationsAt,
  ran: Ran,
  ctx: ActionContext,
): Performed<ActionId> {
  const { annotations } = ran.next as BookAnnotations
  if (!bookAnnotationsSettle(ctx.catalog, annotatedId(at), at.annotations, annotations))
    return brokenResult(action.id, "the shape or the rules of the annotations on a book")
  return { ok: true, next: ran.next as never, result: ran.result as never }
}

// ブックの外のページ at に、ページかアノテーションが対象のアクション action を行った run の結果 ran の確かめ（使えるかと認可ステップは、そのページそのもので問うた）。
// run が返したページをノーマライズステップで整え、認可ステップの守らせること（kind "page"）と、ページの形と決まりとタイプを確かめる
// （アノテーションが対象なら、変わらないページで確かめ、アノテーションの決まりを見る）
function outsidePageDone(
  action: ActionDef,
  at: PageOutsideBook | (AnnotationsAt & PageOutsideBook),
  ran: Ran,
  ctx: ActionContext,
): Performed<ActionId> {
  const { held, folders } = at
  const broke = (after: ItemPage) =>
    brokenPage(ctx, action, {
      before: held,
      after,
      folders: { before: folders, after: folders },
      change: pageChangeOf(held.id, held, after),
      place: "same",
      backyardEntry: {},
    })
  if (action.target === "annotations") {
    const permission = broke(held)
    if (permission) return { ok: false, reason: "denied", permission }
    const { page, annotations } = ran.next as PageAnnotations
    if (!annotationsSettle(ctx.catalog, page, (at as AnnotationsAt).annotations, annotations))
      return brokenResult(action.id, "the shape or the rules of the annotations")
    return { ok: true, next: ran.next as never, result: ran.result as never }
  }
  const next = normalizedPage(ctx.catalog, action, held, ran.next as ItemPage)
  if (!next) return brokenResult(action.id, "the shape of the page")
  const permission = broke(next)
  if (permission) return { ok: false, reason: "denied", permission }
  // ページのタイプは作ったあと変えない。ステージエントリが持つ設定の項目の値を受けるのは、バインダに入っていないページだけで、
  // その値は変えない（書庫が対象のアクションが変える）
  if (next.type !== held.type) return refusedWith(PAGE_TYPE_KEPT)
  if (!pageSettles(ctx.catalog, next, folders.length === 0))
    return brokenResult(action.id, "the shape or the rules of the page")
  if (!keepsOutermostSettings(ctx.catalog, held, next))
    return refusedWith(
      `${action.id} would change a setting kept by the page as a whole; actions on the library change it`,
    )
  return { ok: true, next: next as never, result: ran.result as never }
}

// ページ before と after で、ステージエントリが持つ設定の項目（holder が "outermost" の項目）の値が同じか
function keepsOutermostSettings(catalog: CoreCatalog, before: object, after: object): boolean {
  const valuesOf = (page: object) => (page as { settings?: Readonly<Record<string, unknown>> }).settings ?? {}
  const [was, now] = [valuesOf(before), valuesOf(after)]
  return [...catalog.settings.values()].every(d => d.holder !== "outermost" || was[d.id] === now[d.id])
}
