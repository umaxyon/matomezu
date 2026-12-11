// アクションを行う、データを変える入口。対象で使えるアクションかと引数の形を確かめてから run する。
// 使えるかは、book・page・annotations が対象ならアクションが名指すページのタイプ（名指さなければ、タイプに依らない付く先だけ）、library・settings と対象の定義の種類が対象ならインスタンスのコントロールセンターが決める（コントロールセンターが無ければ断る）。
// その前に認可ステップ（core/def/permission.ts）が止められ、run の結果も認可ステップが守らせることを守っていなければ断る（denied）

import { z } from "zod"
import { isAI, NO_WORKROOM, workroomOfActor } from "./actor"
import {
  type Annotation,
  annotationsSettle,
  type BookAnnotations,
  type PageAnnotations,
  type RecordAnnotations,
} from "./annotation"
import { ASSET_ID_PATTERN } from "./assets"
import { binderBackgroundDeclined, libraryWithBinderBackgrounds, withBinderBackgrounds } from "./binder-background"
import {
  allPagesOf,
  findActionPage,
  findPage,
  foundPage,
  keepsPageTypes,
  keepsTypesIn,
  lineupWithoutHiddenOf,
  NO_PAGE,
  outsideHolds,
  putPage,
  titlesHold,
  withHiddenPagesBack,
} from "./book"
import { bookAnnotationsSettle } from "./book-annotation"
import { pageSettles } from "./book-read"
import type { ActionId, ActionTable } from "./catalog"
import { pageChangeOf } from "./changes"
import type { CoreCatalog } from "./core-catalog"
import {
  type ActionContext,
  type ActionDef,
  type ActionDelegate,
  type ActionTarget,
  type AIEditTicketChange,
  type Declined,
  type Delegated,
  type DelegatedSubject,
  type Done,
  type HiddenPageWanted,
  type OtherRecord,
  type RefreshRequest,
  type RunContext,
  type SubjectData,
  takesBook,
} from "./def/action"
import {
  isOtherHostPayload,
  isReceiverPayload,
  NO_RECIPIENTS,
  PAYLOAD_ASSETS_MAX,
  type Payload,
  type ReceiverDestination,
  type Receives,
  type SentPayload,
} from "./def/payload"
import type { BackyardEntries } from "./def/permission"
import { type AnyLibraryScope, backyardPagesNamed } from "./def/permission-scope"
import { IN_BACKYARD, pagesWantedIn } from "./entries"
import { clashedSystemFolder, type Naming, TITLE_TAKEN, titleClashes, withFreeTitles } from "./entry-titles"
import { enumArgsIssues } from "./enum-ref"
import { type Folder, homeOrFolderHolds, isHiddenPage, isOpenRole, type Library, type PageMeta } from "./folders"
import { bookMetaOf, libraryOf, withBinderEntry } from "./folders-books"
import { outsideBinderIn } from "./folders-tree"
import { hiddenNoLongerIn, libraryWithoutHiddenOf, withHiddenRowsBack } from "./hidden-library"
import type { MessageKey } from "./i18n/i18n"
import { idInText } from "./id-in-text"
import { idsIn, skipping } from "./ids"
import {
  broken,
  brokenHiding,
  brokenPage,
  brokenRecord,
  normalized,
  normalizedPage,
  receivesFromPlugin,
} from "./mediator"
import { splitId } from "./names"
import {
  hidingChangedIn,
  hidingDeclined,
  hidingNamed,
  hidingOnlyDeclined,
  isRecordTarget,
  librarySettles,
  outsidePagesSettle,
  recordSettles,
  settles,
  takesWholeLibrary,
} from "./perform-checks"
import { backyardBreach, brokenIn, normalizedLibrary, systemFoldersKept } from "./perform-library"
import { type Denied, delegateAllows, NOT_IN_BOOK, permits } from "./perform-permit"
import { backyardEntryIn } from "./permission-input"
import type { ItemPage } from "./placed"
import { recordAnnotationsSettle } from "./record-annotation"
import { recordChanges } from "./record-changes"
import { withAfterSource } from "./record-source"
import type { Book, StageLineup } from "./schema/book"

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
type AnnotationsAt = PageAt & { annotations: readonly Annotation[] }
// レコードのアノテーションが対象のアクションを行うときに渡す対象: 宛先のレコード（種類と id と、今のレコード）と、そのアノテーションの並び
// （run が受けるのは、種類と id と並び）
export type RecordAnnotationsAt = {
  holder: { subject: string; id: string; record: unknown }
  annotations: readonly Annotation[]
}
const onRecord = (subject: unknown): subject is RecordAnnotationsAt =>
  typeof subject === "object" && subject !== null && "holder" in subject
// ブックのアノテーションが対象のアクションを行うときに渡す対象: 宛先のブックか、ブックの外のバインダ（それを持っている書庫と）と、そのアノテーションの並び
// （run が受けるのは、ブックかバインダの id と並び）
export type BookAnnotationsAt = {
  annotated: Book | BinderOutsideBook
  annotations: readonly Annotation[]
}
const onBook = (subject: unknown): subject is BookAnnotationsAt =>
  typeof subject === "object" && subject !== null && "annotated" in subject
// ブックのアノテーションの宛先の id（ブックか、ブックの外のバインダ）
const annotatedId = (at: BookAnnotationsAt): string =>
  (at.annotated as BinderOutsideBook).book === NOT_IN_BOOK
    ? (at.annotated as BinderOutsideBook).binder
    : (at.annotated as Book).id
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

// denied は認可ステップが止めたこと（permission はそのステップの id）。refused の detail・kind は、run が添えた断った理由の文と断りの種類（def/action.ts の Declined）。not-allowed で止めたのが利用者の設定の項目ごとのステップなら、
// setting にその項目の id、because に理由（user-only は利用者だけが変える項目、fixed はコントロールセンターが変えさせない項目。参加のステップなら not-joined は参加が確定していない AI。visitor は、その窓の中だけで行えるアクションのほかを頼んだビジター）
type Refusal = "unknown" | "not-allowed" | "bad-args" | "refused"
export type NotAllowed = {
  ok: false
  reason: "not-allowed"
  setting?: string
  because?: "user-only" | "fixed" | "not-joined" | "visitor"
}
// 宛先のページが無い（ブックのどこにも無い・ゴミ箱のブックにある・2 冊にある）。detail は AI への説明に載る英語の文
export type NoPage = { ok: false; reason: "no-page"; detail: string }
// 引数が形に合わない。issues は zod が見つけた合わない所（AI への文は engine が作る）
type BadArgs = { ok: false; reason: "bad-args"; issues: readonly z.core.$ZodIssue[] }
export type Refused =
  | { ok: false; reason: Exclude<Refusal, "not-allowed" | "refused" | "bad-args"> }
  | BadArgs
  | NoPage
  // detail は AI への説明（何が当たらなかったか）。kind は断りの種類（run が添えた名前か、土台の種類。土台の種類は名前空間が付かない）。systemFolder は、名前が重なる断り（title-taken）で、重なった相手がシステムフォルダのときの、その印（定義の id）。
  // message は run が添えた、画面に出す断りの文言
  | { ok: false; reason: "refused"; detail: string; kind?: string; systemFolder?: string; message?: MessageKey }
  | NotAllowed
  | Denied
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

// 宛先のページが無いときの断り（直し方も言う）
export const noPage = (wanted: string): NoPage => ({
  ok: false,
  reason: "no-page",
  detail: `there is no page with the id ${idInText(wanted)} (on.page is the id of a page; read_book and read_folder list pages)`,
})

// 許可スコープに backyardPage を名乗るアクション action が、引数 args で、素の書庫 library の当たるページを 1 枚に決められないときの断り
// （無ければ無い物として no-page、2 枚以上なら refused。名乗らないアクションと、1 枚に決まるときは null）
function backyardPageMissed(action: ActionDef, args: unknown, library: Library): NoPage | RefusedWith | null {
  const found = backyardPagesNamed(action.permissionScope as AnyLibraryScope, args, library)
  if (found === undefined || found.length === 1) return null
  return found.length === 0
    ? { ok: false, reason: "no-page", detail: `${action.id}: there is no page it names with these arguments` }
    : refusedWith(
        `${action.id}: more than one page matches what it names with these arguments, so it cannot tell which`,
      )
}

// 書庫 library の、ページとフォルダの行の id と、ブックの並びの参照エントリ（行を持たない）の id
const rowIdsIn = (library: Library): string[] => [
  ...Object.keys(library.pages),
  ...Object.keys(library.folders),
  ...Object.values(library.folders).flatMap(f =>
    f.folderRole === "book" ? f.lineup.flatMap(r => (r.kind === "reference" ? [r.id] : [])) : [],
  ),
]

// アクション action の run だけを行う（使えるか・整え・認可ステップ・形の確かめはしない。それは perform がする）。args は引数の形を通した後の値。
// ページが対象なら、対象 subject（PageAt）のブックからページを探して run に渡し、返ったページを同じ所へ戻したブックを next にする（ブックの外のページなら、返ったページを next にする）
// （ページが無い・run が id の違うページを返したら、その断り）。アノテーションが対象なら、ページとその並びを run に渡す（ページを替えて返したら、その断り）。
// ブックが対象なら、run には隠しページを除いた並び（lineupWithoutHiddenOf）を渡し、返った並びに隠しページを戻し入れる（withHiddenPagesBack。隠しページは並びの index にも数えず、名指せない）。
// run が振る id は、ページが対象ならそのページの中のどの id とも、ブックが対象ならそのブックの並びの中のどの id とも（隠しページの中も）、書庫が対象なら書庫のどのページ・フォルダの行の id ともブックの並びの参照エントリの id とも重ならず、同じ値を 2 度渡さない
// （そのままでも短い id にしても重なる newId の値を飛ばす。中身の id がページの中で重ならないことに、アノテーションのアンカーなどが頼っている）。
// 書庫が対象なら、run には隠しページを除いた書庫（libraryWithoutHiddenOf）を渡し、返った書庫に隠しページを戻し入れる（withHiddenRowsBack）。
// ただし、where "hide" を名乗るアクションと画面の履歴の置き直し（restores）は、素の書庫を受ける（takesWholeLibrary）。
// 行った結果が隠しページかを変えていれば、アクションが where "hide" で名指したページでなければ断り、タイプが hideable を名乗っていないページを隠しページにしていれば断り（メディエーターの brokenHiding）、
// 前から在る隠しページの中身を変えていれば断る（ページ・ブック・書庫が対象のどれも、ここで見る。perform-checks.ts の hidingDeclined）。
// where "hide" を名乗るアクションは、名指したページの hidden のほかを変えていれば断り（hidingOnlyDeclined）、history: false でなければ断る
// （隠す・戻すは画面の履歴に入れない。台帳アセンブルも、許可スコープの形で分かる物は E152 で断る）。戻して名前が重なれば、戻した側に番号を付ける
export function runAction(
  action: ActionDef,
  subject: unknown,
  args: unknown,
  ctx: ActionContext,
): Done<ActionTarget, unknown> | Declined | null {
  const named = hidingNamed(action, args, ctx.catalog, subject as Library)
  if (named.size > 0 && action.history !== false) return { declined: HIDING_IN_HISTORY(action.id) }
  // 許可スコープの backyardPage で名乗ったなら、解いたページの id を run に渡す（当たらない・2 枚以上当たるのは、perform が先に断っている）
  const found =
    action.target === "library"
      ? backyardPagesNamed(action.permissionScope as AnyLibraryScope, args, subject as Library)
      : undefined
  const [namedPage, ...more] = found ?? []
  const given = namedPage !== undefined && more.length === 0 ? { ...ctx, namedPage } : ctx
  const ran = runOwn(action, subject, args, given, takesWholeLibrary(action, args, ctx.catalog, subject as Library))
  if (!isDone(ran)) return ran
  const [was, now] = pagesBetween(action.target, subject, ran.next)
  const declined =
    (action.target === "book" || action.target === "library"
      ? binderBackgroundDeclined(action.target, subject as Library, ran.next as Library)
      : undefined) ??
    hidingDeclined(was, now, named, action.target === "library" && action.restores === true) ??
    brokenHiding(ctx.catalog, hidingChangedIn(was, now)) ??
    (named.size > 0 ? hidingOnlyDeclined(subject as Library, ran.next as Library, named) : undefined)
  if (declined !== undefined) return { declined }
  if (named.size === 0) return ran
  // 戻して名前が重なれば、戻した側（隠しページでなくなったページと、中が隠しページだけでなくなったバインダ）に番号を付ける
  const shownAgain = hiddenNoLongerIn(subject as Library, ran.next as Library)
  if (shownAgain.size === 0) return ran
  const next = withFreeTitles(ran.next as Library, ctx.naming, shownAgain).next
  return next === ran.next ? ran : { ...ran, next: next as never }
}

const HIDING_IN_HISTORY = (id: string) =>
  `${id} names entries with where "hide", so it must not enter the history (history: false)`

// 対象 subject を run が next に変えたときの、前と後のページ（id ごと。ページ・ブック・書庫が対象のときだけで、ほかは空。
// ページが対象なら、ブックの中のページは next がそのブック、ブックの外のページは next がそのページ）
type PageTable = Readonly<Record<string, PageMeta>>
const NO_PAGE_TABLE: PageTable = {}
function pagesBetween(target: ActionTarget, subject: unknown, next: unknown): [PageTable, PageTable] {
  const byId = (pages: readonly PageMeta[]): PageTable => Object.fromEntries(pages.map(p => [p.id, p]))
  if (target === "library") return [(subject as Library).pages, (next as Library).pages]
  if (target === "book") return [byId(allPagesOf(subject as StageLineup)), byId(allPagesOf(next as StageLineup))]
  if (target !== "page") return [NO_PAGE_TABLE, NO_PAGE_TABLE]
  const at = subject as PageAt
  if (at.book === NOT_IN_BOOK) return [byId([at.held]), byId([next as ItemPage])]
  return [byId(allPagesOf(at.book)), byId(allPagesOf(next as Book))]
}

// runAction の、run を行う所（hideable の確かめの前）。whole は、書庫が対象なら素の書庫を渡すか（takesWholeLibrary）
function runOwn(
  action: ActionDef,
  subject: unknown,
  args: unknown,
  ctx: ActionContext,
  whole: boolean,
): Done<ActionTarget, unknown> | Declined | null {
  const own = action.run as (subject: unknown, args: unknown, ctx: RunContext) => ReturnType<ActionDef["run"]>
  const run = (subject: unknown, args: unknown, given: ActionContext) =>
    own(subject, args, { ...given, delegate: delegateOf(given) })
  if (action.target === "book") {
    const given = subject as StageLineup
    const shown = lineupWithoutHiddenOf(given)
    const newId = skipping(ctx.newId, () => idsIn(given.lineup))
    const ran = run(shown, args, { ...ctx, newId })
    if (!ran || "declined" in ran) return ran
    const back = withHiddenPagesBack(given, withBinderBackgrounds(ctx.catalog, ran.next as StageLineup, newId))
    if (takesBook(action)) return { ...ran, next: back as never }
    // 並びを受けるアクションからは、並びだけを受け取る（run が返した、並びのほかのフィールドは見ない）
    return { ...ran, next: (back.lineup === given.lineup ? given : { ...given, lineup: back.lineup }) as never }
  }
  if (action.target === "library") {
    const given = subject as Library
    const newId = skipping(ctx.newId, () => rowIdsIn(given))
    const filled = (ran: ReturnType<typeof run>) =>
      ran && !("declined" in ran)
        ? { ...ran, next: libraryWithBinderBackgrounds(ctx.catalog, ran.next as Library, newId) as never }
        : ran
    // 素の書庫を受けるアクション（隠しページにする・戻す・画面の履歴の置き直し）は、名指した物のほかを変えないので、バインダ背景も足さない（書庫を整えるときに足す）
    if (whole) return run(given, args, { ...ctx, newId })
    const hiddenPageIn = (book: string, wanted: HiddenPageWanted) =>
      pagesWantedIn(given, book, wanted).some(isHiddenPage)
    const ran = filled(run(libraryWithoutHiddenOf(given), args, { ...ctx, newId, hiddenPageIn }))
    if (!ran || "declined" in ran) return ran
    const back = withHiddenRowsBack(given, ran.next as Library)
    return "taken" in back
      ? {
          declined: brokenResult(action.id, `the rule that ${idInText(back.taken)}, a hidden page, stays as it is`)
            .detail,
        }
      : { ...ran, next: back as never }
  }
  if (action.target !== "page" && action.target !== "annotations") return run(subject, args, ctx)
  if (onBook(subject)) {
    const book = { id: annotatedId(subject) }
    const ran = run({ book, annotations: subject.annotations }, args, ctx)
    return ran && !("declined" in ran) && (ran.next as BookAnnotations).book !== book
      ? { declined: brokenResult(action.id, "the rule that an action on annotations keeps the book").detail }
      : ran
  }
  if (onRecord(subject)) {
    const record = { subject: subject.holder.subject, id: subject.holder.id }
    const ran = run({ record, annotations: subject.annotations }, args, ctx)
    return ran && !("declined" in ran) && (ran.next as RecordAnnotations).record !== record
      ? { declined: brokenResult(action.id, "the rule that an action on annotations keeps the record").detail }
      : ran
  }
  const at = subject as PageAt
  const page = at.book === NOT_IN_BOOK ? at.held : foundPage(findActionPage(at.book, at.page))
  if (!page) return { declined: noPage(at.page).detail }
  if (action.target === "annotations") {
    const ran = run({ page, annotations: (subject as AnnotationsAt).annotations }, args, ctx)
    return ran && !("declined" in ran) && (ran.next as PageAnnotations).page !== page
      ? { declined: brokenResult(action.id, "the rule that an action on annotations keeps the page").detail }
      : ran
  }
  const ran = run(page, args, { ...ctx, newId: skipping(ctx.newId, () => idsIn(page)) })
  if (!ran || "declined" in ran) return ran
  const next = ran.next as ItemPage
  if (next.id !== page.id)
    return { declined: brokenResult(action.id, "the rule that an action on a page keeps its id").detail }
  if (at.book === NOT_IN_BOOK) return ran
  if (next === page) return { ...ran, next: at.book }
  // ページの紙を変えたら、そのバインダのバインダ背景の紙も並びに揃える（バインダ背景の紙を変えても、並びの紙に戻る）
  return {
    ...ran,
    next: withBinderBackgrounds(
      ctx.catalog,
      putPage(at.book, next),
      skipping(ctx.newId, () => idsIn(at.book.lineup)),
    ),
  }
}

// アクションデリゲートに行わせるアクションの対象（手元の値の種類）
const DELEGATED_TARGETS: readonly ActionTarget[] = ["book", "page"]

// 文脈 ctx の run に渡すアクションデリゲート（決まりは core/def/action.ts の ActionDelegate）。
// 中のアクションの run には、ctx からレコードが対象のアクションだけが受ける物と permittedPages を除いた文脈を渡し、振る id は ctx の newId から振る（外の run が振る id とも重ならない）
function delegateOf(ctx: ActionContext): ActionDelegate {
  const {
    permittedPages: _pages,
    books: _books,
    records: _records,
    keys: _keys,
    record: _record,
    find: _find,
    number: _number,
    numberOf: _numberOf,
    received: _received,
    ...inner
  } = ctx
  // 行う前の確かめ: アクションと引数の形を通した値（断るなら、そのわけ）
  const checked = (subject: DelegatedSubject, id: string, args: unknown) => {
    const action: ActionDef | undefined = ctx.catalog.actions.get(id)
    if (!action || !DELEGATED_TARGETS.includes(action.target)) return { ok: false as const, reason: "unknown" as const }
    // ページそのものには、ページが対象のアクションだけを行える
    if ("held" in subject && action.target !== "page") return { ok: false as const, reason: "unknown" as const }
    if (action.target === "page" && !("held" in subject)) {
      const at = subject as { book: StageLineup; page: string }
      if (findActionPage(lineupWithoutHiddenOf(at.book), at.page) === NO_PAGE)
        return { ok: false as const, reason: "no-page" as const }
    }
    const parsed = parseArgs(action, args, ctx.catalog)
    if (!parsed.success) return { ok: false as const, reason: "bad-args" as const }
    if (!delegateAllows(inner, action, subject, parsed.data))
      return { ok: false as const, reason: "not-allowed" as const }
    return { ok: true as const, action, args: parsed.data }
  }
  return {
    allows: (subject, id, args) => checked(subject, id, args).ok,
    perform: <S extends DelegatedSubject>(subject: S, id: string, args: unknown) => {
      const c = checked(subject, id, args)
      if (!c.ok) return c
      let newIds = 0
      const counted = () => {
        newIds++
        return inner.newId()
      }
      // ページそのものは、ブックの外のページとして行う（行った後の値は、返ったページ）
      const at =
        "held" in subject ? { book: NOT_IN_BOOK, page: subject.held.id, held: subject.held, folders: [] } : subject
      const ran = runAction(c.action, at, c.args, { ...inner, newId: counted })
      if (!isDone(ran)) return { ok: false, reason: "refused", declined: ran ?? { declined: noReason(id).detail } }
      if ((ran.others ?? []).length > 0)
        return { ok: false, reason: "refused", declined: { declined: othersRefused(id, c.action.target).detail } }
      return { ok: true, next: ran.next, result: ran.result, newIds } as Delegated<never>
    },
  }
}

const badArgs = (error: z.ZodError): BadArgs => ({ ok: false, reason: "bad-args", issues: error.issues })

// 引数 args を、アクション action の引数の形に通す。形に合っても、列挙の印の所に機能台帳に無い値があれば、合わなかったとする（core/enum-ref.ts）
function parseArgs(action: ActionDef, args: unknown, catalog: CoreCatalog) {
  const parsed = action.args.safeParse(args)
  if (!parsed.success) return parsed
  const issues = enumArgsIssues(action, parsed.data, catalog)
  return issues.length === 0 ? parsed : { success: false as const, error: new z.ZodError(issues) }
}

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
  if (action.target === "annotations" && onRecord(subject))
    return performOnRecord(action, subject, args, ctx) as Performed<ActionId>
  if (action.target === "annotations" && onBook(subject))
    return performOnBook(action, subject, args, ctx) as Performed<ActionId>
  if (action.target === "page" || action.target === "annotations") {
    const at = subject as PageAt
    if (at.book === NOT_IN_BOOK) return performOutsidePage(action, at, args, ctx) as Performed<ActionId>
    if (findActionPage(at.book, at.page) === NO_PAGE) return noPage(at.page)
    // バインダ背景のページには、アノテーションを付けず、AI はページが対象のアクションで直さない（専用のアクションで直す）
    if ((action.target === "annotations" || isAI(ctx.actor)) && findPage(at.book, at.page) === NO_PAGE)
      return noPage(at.page)
  }
  if (action.target === "book" && (subject as BinderOutsideBook).book === NOT_IN_BOOK)
    return performOutsideBinder(action, subject as BinderOutsideBook, args, ctx) as Performed<ActionId>
  // ブックを変えるアクション（ブックが対象か、ページが対象）の、行う前のブック
  const before =
    action.target === "book" ? (subject as Book) : action.target === "page" ? (subject as PageInBook).book : undefined
  const parsed = parseArgs(action, args, ctx.catalog)
  const unnamed =
    parsed.success && action.target === "library" ? backyardPageMissed(action, parsed.data, subject as Library) : null
  if (unnamed) return unnamed
  const permitted = permits(ctx, action, subject, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  const ran = runAction(
    action,
    subject,
    parsed.data,
    permitted.pages ? { ...ctx, permittedPages: permitted.pages } : ctx,
  )
  if (!isDone(ran)) return ranRefused(id, ran)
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
  // 送る matomezu ペイロードと AI 編集チケットは、レコードか書庫が対象のアクションだけ。ペイロードは、行う者が利用者か、ワークルームに入っている AI のときだけ（送り手は行った者）
  const sends = action.target === "library" || isRecordTarget(ctx.catalog, action.target)
  const payloads = sends ? (ran.payloads ?? []) : []
  const tickets = sends ? (ran.aiEditTickets ?? []) : []
  // 書庫が対象のアクションのチケットは、writes に書いた種類だけ
  if (
    action.target === "library" &&
    tickets.some(t => !("subject" in t) || !(action.writes ?? []).includes(t.subject as never))
  )
    return { ok: false, reason: "refused", detail: `${id} returns an AI edit ticket of a kind it does not write` }
  if (payloads.length > 0 && isAI(ctx.actor) && workroomOfActor(ctx.actor) === NO_WORKROOM)
    return { ok: false, reason: "refused", detail: "only the user or an AI in a workroom sends payloads" }
  if (payloads.length > 0 && action.unattended)
    return { ok: false, reason: "refused", detail: `${id} takes payloads unattended, so it sends none` }
  const unreceived = payloads.map(p => payloadRefusal(ctx.catalog, p)).find(d => d !== null)
  if (unreceived) return { ok: false, reason: "refused", detail: unreceived }
  // リフレッシュリクエストは、書庫かレコードが対象のアクションで、行う者がワークルームに入っている AI のときだけ
  const refresh =
    action.target === "library" || isRecordTarget(ctx.catalog, action.target) ? ran.refreshRequest : undefined
  if (refresh && (!isAI(ctx.actor) || workroomOfActor(ctx.actor) === NO_WORKROOM))
    return { ok: false, reason: "refused", detail: "only an AI in a workroom asks to have its conversation refreshed" }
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
    ...(tickets.length > 0 ? { aiEditTickets: tickets } : {}),
    ...(payloads.length > 0 ? { payloads: payloads.map(p => ({ ...p, plugin: pluginOf(action.id) })) } : {}),
    ...(refresh ? { refreshRequest: refresh } : {}),
  } as Performed<ActionId>
}

// アクション id のプラグイン（名前空間の無い土台のアクションは空）
const pluginOf = (id: string): string => splitId(id).owner ?? ""

// matomezu ペイロード p の送り先と返事・届かなかった結果の先が、その印を持つレシーバーでなければ（レシーバー宛てなら、封筒の id が空でも）、AI への説明
function payloadRefusal(catalog: CoreCatalog, p: Payload): string | null {
  const not = (to: ReceiverDestination | undefined, receives: Receives): string | null =>
    to === undefined || catalog.actions.get(to.receiver)?.receives === receives
      ? null
      : `the payload names ${to.receiver}, which is not an action that receives ${receives}`
  const where = isReceiverPayload(p) ? p.to.receiver : p.to.workroom
  // 型で防ぐが、動的に取り込むプラグインは型を通らない
  if (p.to.hostId === "") return `the payload to ${where} has an empty hostId (leave it out for this host)`
  if (p.to.host === "") return `the payload to ${where} has an empty host (leave it out for this host)`
  if (p.to.hostId !== undefined && p.to.host !== undefined)
    return `the payload to ${where} has both hostId and host: give one`
  if (p.noRecipient !== undefined && !NO_RECIPIENTS.includes(p.noRecipient))
    return `the payload to ${where} has noRecipient ${JSON.stringify(p.noRecipient)}: give one of ${NO_RECIPIENTS.join(", ")}`
  if (p.noRecipient !== undefined && (isOtherHostPayload(p) || p.undelivered !== undefined))
    return `the payload to ${where} has noRecipient, which is only for this host and not with undelivered`
  if ((isReceiverPayload(p) || p.undelivered !== undefined) && !p.id) return `the payload to ${where} has no id`
  const undelivered = not(p.undelivered, "undelivered")
  if (isReceiverPayload(p) && p.assets && !fitsPayloadAssets(p.assets))
    return `the payload to ${where} names more than ${PAYLOAD_ASSETS_MAX} assets, the same asset twice, or a string that is not an asset id`
  if (!isReceiverPayload(p)) return not(p.replyReceiver, "messages") ?? undelivered
  // ほかのホストのレシーバーは、そのホストが確かめる
  return (isOtherHostPayload(p) ? null : not(p.to, "messages")) ?? undelivered
}

// レシーバーへの 1 通が添えるアセットの id が形に合うか（数が上限まで・どれもアセットの id の形・重ならない）
const fitsPayloadAssets = (ids: readonly string[]): boolean =>
  ids.length <= PAYLOAD_ASSETS_MAX && new Set(ids).size === ids.length && ids.every(id => ASSET_ID_PATTERN.test(id))

// 書庫を was から next に変えるアクション action の結果の確かめ（書庫が対象のアクションと、ブックの外のバインダに行った、ブックが対象のアクションで同じ決まりを使う）。
// 認可ステップの守らせること・ブックと書庫ホームやフォルダの行の形・システムフォルダ・バックヤード（in-backyard）・ページのタイプ・名前の重なり・ブックの外の決まりとページの形のどれかを守らなければ、その断り（守れば null）
function libraryRefusal(ctx: ActionContext, action: ActionDef, was: Library, next: Library): Refused | null {
  const broke = (what: string) => brokenResult(action.id, what)
  const kept = brokenIn(ctx, action, was, next)
  if (kept) return { ok: false, reason: "denied", ...kept }
  const before = libraryOf(was)
  const after = libraryOf(next)
  // ブックのフォルダは、どれもブックに組める（並びのエントリの中身が、書庫に在る。窓が中身を持たないブックも、ページメタで確かめる。
  // 中身を持たないブックは before にも after にも入らないので、下の確かめは、窓では中身を持つブックだけを見る。ブックの外のバインダに行うアクションは、ほかのブックを変えない）
  if (!Object.values(next.folders).every(f => f.folderRole !== "book" || bookMetaOf(next, f.id) !== undefined))
    return broke("a book (an entry of its lineup is not in the library)")
  // 変わった書庫ホーム・ゴミ箱・フォルダの行は、形に合う
  const shaped = Object.values(next.folders).every(
    f => !isOpenRole(f.folderRole) || was.folders[f.id] === f || homeOrFolderHolds(f),
  )
  if (!shaped) return broke("the shape of a folder")
  if (!systemFoldersKept(ctx.catalog, was, next))
    return refusedWith("a system folder keeps its mark, and is not removed while its plugin is on")
  const breach = backyardBreach(ctx.catalog, action, was, next)
  if (breach) return refusedInBackyard(breach)
  // 行う前から在るページとバインダのタイプも、変えない（ブックの中と外の間を動いても）
  const typesKept = keepsTypesIn(was, next)
  // 同じ入れ物の中の名前の重なりは、ブックの決まりで断る前に、名前が重なる断りにする
  const clashes = titleClashes(next, ctx.naming)
  if (clashes.length > 0) return titleTaken(next, clashes, ctx.naming)
  if (!typesKept) return refusedWith(PAGE_TYPE_KEPT)
  if (!librarySettles(ctx.catalog, before, after))
    return broke("the shape or the rules of a book, or ids repeated between books")
  if (!outsideHolds(ctx.catalog, was, next)) return broke("the rules of the pages and binders outside books")
  if (!outsidePagesSettle(ctx.catalog, was, next)) return broke("the shape or the rules of a page outside books")
  return null
}

// ブックの外のバインダ at に、ブックが対象のアクション action を引数 args で行う（perform の、宛先がブックの外のバインダのときの道）。
// 使えるかと認可ステップは、アクションが変える所を中のページそのものに直して問い（core/perform-library.ts の binderAsksOf）、run にはバインダの id とそのバインダ 1 つだけの並びを渡す。
// 返った並びが、同じバインダ 1 つだけでない（バインダを足した・消した・並びに直にページを置いた）か、バインダの名前を変えていたら断る（名前は、書庫が対象のアクションが変える）。
// 中のページを書き戻した書庫を、書庫が対象のアクションと同じに整えて確かめる。ブックにだけ行えるアクション（takesBook）と、バインダがブックの外に無いときは断る
function performOutsideBinder(
  action: ActionDef,
  at: BinderOutsideBook,
  args: unknown,
  ctx: ActionContext,
): Performed<ActionId> {
  const was = outsideBinderIn(at.library, at.binder)
  if (!was) return refusedWith(`there is no binder outside books with the id ${idInText(at.binder)}`)
  if (takesBook(action)) return refusedWith(`${action.id} is done on a book only, not on a binder outside books`)
  const parsed = parseArgs(action, args, ctx.catalog)
  const permitted = permits(ctx, action, at, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  // run が振る id は、書庫のどの行の id とも、バインダの中のどの id とも重ならない
  const newId = skipping(ctx.newId, () => rowIdsIn(at.library))
  const given: StageLineup = { id: was.id, lineup: [was] }
  const ran = runAction(action, given, parsed.data, {
    ...ctx,
    newId,
    ...(permitted.pages ? { permittedPages: permitted.pages } : {}),
  })
  if (!isDone(ran)) return ranRefused(action.id, ran)
  if ((ran.others ?? []).length > 0) return othersRefused(action.id, "book")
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

// レコードのアノテーション at に、アノテーションが対象のアクション action を引数 args で行う（perform の、宛先がレコードのときの道）。
// 使えるかと認可ステップは、そのレコード（種類はレコードの種類）で問い、返した並びを、レコードの答える id で確かめる（レコードは変わらないので、行った後の認可ステップの確かめは無い）
function performOnRecord(
  action: ActionDef,
  at: RecordAnnotationsAt,
  args: unknown,
  ctx: ActionContext,
): Performed<ActionId> {
  const parsed = parseArgs(action, args, ctx.catalog)
  const permitted = permits(ctx, action, at, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  const ran = runAction(action, at, parsed.data, ctx)
  if (!isDone(ran)) return ranRefused(action.id, ran)
  if ((ran.others ?? []).length > 0) return othersRefused(action.id, "annotations")
  const { annotations } = ran.next as RecordAnnotations
  const { subject, record } = at.holder
  if (!recordAnnotationsSettle(ctx.catalog, subject, record, at.annotations, annotations))
    return brokenResult(action.id, `the shape or the rules of the annotations on a record of ${subject}`)
  return { ok: true, next: ran.next as never, result: ran.result as never }
}

// ブックのアノテーション at に、アノテーションが対象のアクション action を引数 args で行う（perform の、宛先がブックか、ブックの外のバインダのときの道）。
// 使えるかと認可ステップは、そのブック（バインダなら中のページそのもの）で問い、返した並びを確かめる（ブックは変わらないので、行った後の認可ステップの確かめは無い）
function performOnBook(
  action: ActionDef,
  at: BookAnnotationsAt,
  args: unknown,
  ctx: ActionContext,
): Performed<ActionId> {
  const parsed = parseArgs(action, args, ctx.catalog)
  const permitted = permits(ctx, action, at, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  const ran = runAction(action, at, parsed.data, ctx)
  if (!isDone(ran)) return ranRefused(action.id, ran)
  if ((ran.others ?? []).length > 0) return othersRefused(action.id, "annotations")
  const { annotations } = ran.next as BookAnnotations
  if (!bookAnnotationsSettle(ctx.catalog, annotatedId(at), at.annotations, annotations))
    return brokenResult(action.id, "the shape or the rules of the annotations on a book")
  return { ok: true, next: ran.next as never, result: ran.result as never }
}

// ブックの外のページ at に、ページかアノテーションが対象のアクション action を引数 args で行う（perform の、宛先がブックの外のページのときの道）。
// 使えるかと認可ステップは、そのページそのもので問い、run が返したページをノーマライズステップで整え、認可ステップの守らせること（kind "page"）と、
// ページの形と決まりとタイプを確かめる（アノテーションが対象なら、変わらないページで確かめ、アノテーションの決まりを見る）
function performOutsidePage(
  action: ActionDef,
  at: PageOutsideBook | (AnnotationsAt & PageOutsideBook),
  args: unknown,
  ctx: ActionContext,
): Performed<ActionId> {
  const parsed = parseArgs(action, args, ctx.catalog)
  const permitted = permits(ctx, action, at, parsed)
  if (!permitted.ok) return permitted
  if (!parsed.success) return badArgs(parsed.error)
  const ran = runAction(action, at, parsed.data, ctx)
  if (!isDone(ran)) return ranRefused(action.id, ran)
  if ((ran.others ?? []).length > 0) return othersRefused(action.id, action.target)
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
  return { ok: true, next, result: ran.result as never }
}

// ページ before と after で、ステージエントリが持つ設定の項目（holder が "outermost" の項目）の値が同じか
function keepsOutermostSettings(catalog: CoreCatalog, before: object, after: object): boolean {
  const valuesOf = (page: object) => (page as { settings?: Readonly<Record<string, unknown>> }).settings ?? {}
  const [was, now] = [valuesOf(before), valuesOf(after)]
  return [...catalog.settings.values()].every(d => d.holder !== "outermost" || was[d.id] === now[d.id])
}

// 名前が重なる断り（説明 detail）。書庫 library のフォルダ clashes（titleClashes）で重なった相手がシステムフォルダなら、その印を添える（名前は naming で引く）
function titleTakenOf(detail: string, library: Library, clashes: readonly string[], naming: Naming): Refused {
  const systemFolder = clashedSystemFolder(library, clashes, naming)
  return { ok: false, reason: "refused", kind: TITLE_TAKEN, detail, ...(systemFolder ? { systemFolder } : {}) }
}

// 同じフォルダ（ゴミ箱の直下を除く）の中で、名前が重なる断り
export const titleTaken = (library: Library, clashes: readonly string[], naming: Naming): Refused =>
  titleTakenOf(
    "an entry with the same title is already in the same folder (titles do not repeat within a folder); use another title",
    library,
    clashes,
    naming,
  )

// ブックの並びかバインダの中で、名前が重なる断り
const titleTakenInBook: Refused = {
  ok: false,
  reason: "refused",
  kind: TITLE_TAKEN,
  detail:
    "a page or binder with the same title is already in the same book or binder (titles do not repeat there); use another title",
}

// 言語を変えると、その言語で引く名前（システムフォルダ）が、同じフォルダのほかの物と重なる断り
export const languageTitleTaken = (library: Library, clashes: readonly string[], naming: Naming): Refused =>
  titleTakenOf(
    "in that language, the title of a system folder would be the same as that of another entry in the same folder; rename that entry first",
    library,
    clashes,
    naming,
  )

// バックヤードの決まりを守らない断り（detail は AI への説明に載る英語の文）
const refusedInBackyard = (detail: string): Refused => ({ ok: false, reason: "refused", kind: IN_BACKYARD, detail })

// 原因を言う規則の断り（detail は AI への説明に載る英語の文）
type RefusedWith = { ok: false; reason: "refused"; detail: string }
export const refusedWith = (detail: string): RefusedWith => ({ ok: false, reason: "refused", detail })

// run が行った（断らなかった）か
const isDone = <D>(ran: D | Declined | null): ran is D => ran !== null && !("declined" in (ran as object))

// アクション id の run の断り ran を、perform の断りにする（添えた理由と種類を載せる）
const ranRefused = (id: string, ran: Declined | null): Refused =>
  ran === null
    ? noReason(id)
    : {
        ok: false,
        reason: "refused",
        detail: ran.declined,
        ...(ran.kind === undefined ? {} : { kind: ran.kind }),
        ...(ran.message === undefined ? {} : { message: ran.message }),
      }

// run が理由を言わずに断った（null を返した）。run の型は null を返せないので、型を通らない JS のプラグインのための守り
const noReason = (id: string): RefusedWith =>
  refusedWith(
    `${id} refused it without saying why (most often, something its args name is not there, or not in the state it needs); read what it names to check`,
  )

// 頼み方でなく、アクションの作りの間違いで断る（what は起きた事）
const actionFault = (what: string): RefusedWith =>
  refusedWith(`${what}; this is a fault of the action, not of the request: tell the user`)

// run が返した結果が、土台の決まり what を守らない
export const brokenResult = (id: string, what: string): RefusedWith => actionFault(`the result of ${id} breaks ${what}`)

// ほかのレコード（others）を変えられない対象 target のアクションが、変えた
const othersRefused = (id: string, target: string): RefusedWith =>
  brokenResult(id, `the rule that an action on ${target} changes no other records`)

// ページとバインダのタイプは作ったあと変えない
const PAGE_TYPE_KEPT = "the type of a page or a binder does not change once it is made; make a new one instead"
