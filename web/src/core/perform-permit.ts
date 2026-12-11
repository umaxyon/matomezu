// アクションを行う前に、使えるかと認可ステップが止めるかを問う（perform の行う前の確かめと同じ答え。run は回さない）

import { allPagesOf, lineupWithoutHiddenOf } from "./book"
import type { CoreCatalog } from "./core-catalog"
import { type ActionContext, type ActionDef, type Subjects, takesBook } from "./def/action"
import type { ReferredRecord } from "./def/permission"
import {
  type AnyLibraryScope,
  type AnyPagePermissionScope,
  type AnyPermissionScope,
  type AnySettingsScope,
  libraryScopeOf,
  pageScopeOf,
  pagesScopeOf,
  scopeOf,
  settingsScopeOf,
  type Where,
} from "./def/permission-scope"
import type { Library, PageMeta } from "./folders"
import { outsideBinderMetaIn, permissionFoldersOf } from "./folders-tree"
import { libraryWithoutHiddenOf } from "./hidden-library"
import {
  type AskedOutermost,
  type AskedPage,
  type AskedPlace,
  actionQuery,
  decide,
  decidedByPlace,
  deniedBy,
  type Inspected,
  inspect,
  type Query,
  withoutPermissions,
} from "./inspect"
import type { BinderOutsideBook, BookAnnotationsAt, PageAt, RecordAnnotationsAt } from "./perform"
import { isRecordTarget, takesWholeLibrary } from "./perform-checks"
import { binderAsksOf, libraryAsksOf, NEW_BOOK } from "./perform-library"
import type { NotAllowed, Refused } from "./perform-refusals"
import { sourceIn, type WithSource } from "./record-source"
import { annotationHolderAsked, referredRecordsOf } from "./refs"
import type { Book, BookMeta, StageLineup } from "./schema/book"

// 宛先のページが、どのブックにも入っていない印
export const NOT_IN_BOOK = "none"

// 行う前の問いに要る文脈（機能台帳・コントロールセンター・誰が行うか）
// records はレコードが対象のアクションが読む種類のレコード（reads。レコードが指すほかのレコードを引くのに使う）
export type PermitContext = Pick<ActionContext, "catalog" | "controlCenter" | "actor" | "records"> & WithSource

// 使えるかは inspect と同じ決まりで決める（問い合わせの答えと、実際に行えるかを食い違わせない）。利用者の設定が対象なら、許可スコープで引数から出した変える項目の id も渡す。
// 認可ステップに渡すのは、ブックが対象ならそのブックと、アクションの許可スコープ（permissionScope）で引数から出す所（無ければ分からないとして渡す）。
// 書庫が対象なら、許可スコープで引数から出した変えるブックごとに、そのブックとその中の所（作るブックは、空のブック）を渡し、どれかで止められれば止める。
// 書庫の許可スコープが "unknown" なら、認可ステップは行った後の keeps だけで見る
export function permits(
  ctx: PermitContext,
  action: ActionDef,
  subject: unknown,
  args: { success: true; data: unknown } | { success: false },
): Permitted & { pages?: readonly string[] } {
  const settings =
    args.success && action.target === "settings"
      ? settingsScopeOf(action.permissionScope as AnySettingsScope, args.data)
      : undefined
  const asking = (
    book: BookMeta | undefined,
    where: Where | undefined,
    record?: { record: unknown; refs: readonly ReferredRecord[]; subject?: string },
    page?: AskedPage,
    place?: AskedPlace,
    annotated?: true,
  ) =>
    inspect(
      ctx.catalog,
      {
        kind: "action",
        action: action.id,
        book,
        ...(where ? { where } : {}),
        ...(settings ? { settings } : {}),
        ...(record ? { record } : {}),
        ...(page ? { page } : {}),
        ...(place ? { place } : {}),
        ...(annotated ? { annotated } : {}),
        actor: ctx.actor,
      },
      ctx,
    )
  const asked = (...at: Parameters<typeof asking>) => answerOf(asking(...at))
  // ブックのアノテーションは、そのブックで問う（行う前の問いだけ。ブックは変わらない）。ブックの外のバインダは、中のページそのものに 1 枚ずつ問い、どれかで止められれば止める
  if (action.target === "annotations" && typeof subject === "object" && subject !== null && "annotated" in subject) {
    const { annotated } = subject as BookAnnotationsAt
    if ((annotated as BinderOutsideBook).book !== NOT_IN_BOOK)
      return asked(lineupWithoutHiddenOf(annotated as Book), undefined, undefined, undefined, undefined, true)
    const { library, binder: id } = annotated as BinderOutsideBook
    const whole = outsideBinderMetaIn(library, id)
    if (!whole) return { ok: false, reason: "not-allowed" }
    const binder = lineupWithoutHiddenOf(whole)
    const folders = permissionFoldersOf(library.folders, whole.lineup[0]?.id ?? id)
    const ask = (page?: AskedPage) => asking(undefined, undefined, undefined, page, undefined, true)
    const decided = binderAnswer(action, binderAsksOf(ctx.catalog, binder, folders, { allPages: true }), ask)
    const answer = answerOf(decided.answer)
    const page = decided.page?.page.id
    return !answer.ok && answer.reason === "denied" && page !== undefined && Object.hasOwn(library.pages, page)
      ? { ...answer, page }
      : answer
  }
  // レコードのアノテーションは、そのレコードの種類のレコードとして問う（行う前の問いだけ。レコードは変わらない）
  if (action.target === "annotations" && typeof subject === "object" && subject !== null && "holder" in subject) {
    const { holder } = subject as RecordAnnotationsAt
    const at = annotationHolderAsked(ctx.catalog, holder.subject, holder.record, ctx.records ?? {}, sourceIn(ctx))
    if (at === "unreadable") return { ok: false, reason: "not-allowed" }
    return asked(undefined, undefined, at)
  }
  if (isRecordTarget(ctx.catalog, action.target)) {
    const refs = referredRecordsOf(ctx.catalog, action.target, subject, ctx.records ?? {}, sourceIn(ctx))
    if (refs === "unreadable") return { ok: false, reason: "not-allowed" }
    return asked(undefined, undefined, { record: subject, refs })
  }
  if (action.target === "library") {
    const targets = args.success
      ? libraryScopeOf(action.permissionScope as AnyLibraryScope, args.data, ctx.catalog, subject as Library)
      : null
    // run と同じく、隠しページを除いた書庫で問う（素の書庫を受けるアクション〈takesWholeLibrary〉は、素の書庫で）
    const library =
      args.success && takesWholeLibrary(action, args.data, ctx.catalog, subject as Library)
        ? (subject as Library)
        : libraryWithoutHiddenOf(subject as Library)
    const found = targets ? libraryAsksOf(ctx.catalog, library, targets) : []
    if (found.length === 0) return asked(undefined, undefined)
    for (const a of found) {
      if ("place" in a) {
        // 置き場所で止めたときは、どのブック・ページで止めたかを添えない（止めたのは入れる先）
        const answer = answerOf(asking(undefined, undefined, undefined, undefined, a.place))
        if (!answer.ok) return answer
        continue
      }
      if ("page" in a) {
        const answer = answerOf(asking(undefined, undefined, undefined, a.page))
        const id = a.page.page.id
        if (!answer.ok)
          return answer.reason === "denied" && Object.hasOwn((subject as Library).pages, id)
            ? { ...answer, page: id }
            : answer
        continue
      }
      const answer = asked(a.book, a.where)
      if (!answer.ok) return answer.reason === "denied" && a.book !== NEW_BOOK ? { ...answer, book: a.book.id } : answer
    }
    return { ok: true }
  }
  if (action.target === "book" && (subject as BinderOutsideBook).book === NOT_IN_BOOK) {
    // ブックの外のバインダは、アクションが変える所を、中のページそのものに直して問う（どれかで止められれば止める。何にも問わない所なら、行う者だけで決まる）
    const { library, binder: id } = subject as BinderOutsideBook
    const whole = outsideBinderMetaIn(library, id)
    if (!whole) return { ok: false, reason: "not-allowed" }
    // run と同じく、隠しページを除いたバインダで問う
    const binder = lineupWithoutHiddenOf(whole)
    const folders = permissionFoldersOf(library.folders, whole.lineup[0]?.id ?? id)
    const scope = action.permissionScope as AnyPermissionScope | undefined
    const ask = (page?: AskedPage) => asking(undefined, undefined, undefined, page)
    const answered = (where: Where | undefined) =>
      binderAsksOf(ctx.catalog, binder, folders, where).map(page => ({ page, answer: ask(page) }))
    // ページ 1 枚ごとに問う形は、ブックと同じく、止められなかったページを残す
    const named = args.success ? pagesScopeOf(scope, args.data) : null
    const each = named === "all" ? answered({ allPages: true }) : (named ?? []).flatMap(id => answered({ page: id }))
    const [first] = each
    if (first) {
      const pages = each.filter(a => a.answer.value === true).map(a => a.page.page.id)
      return pages.length > 0 ? { ok: true, pages } : answerOf(first.answer)
    }
    const decided = binderAnswer(action, binderAsksOf(ctx.catalog, binder, folders, placeOf(action, args)), ask)
    const answer = answerOf(decided.answer)
    const page = decided.page?.page.id
    return !answer.ok && answer.reason === "denied" && page !== undefined && Object.hasOwn(library.pages, page)
      ? { ...answer, page }
      : answer
  }
  const at = action.target === "page" || action.target === "annotations" ? (subject as PageAt) : undefined
  // ブック（ページ・アノテーションが対象なら、宛先のページを入れたブック）は、run と同じく隠しページを除いたブックで問う（隠しページを名指す引数は、無いページを名指したのと同じに扱う）
  const book =
    action.target === "book"
      ? lineupWithoutHiddenOf(subject as Book)
      : at && at.book !== NOT_IN_BOOK
        ? lineupWithoutHiddenOf(at.book)
        : undefined
  // ブックの外のページは、そのページそのもので問う
  const outside = at?.book === NOT_IN_BOOK ? at : undefined
  if (action.target === "page") {
    // 所は、宛先のページと、引数が名指す中の物（引数が形に合わなければ、ページだけ）
    const scope = args.success ? (action.permissionScope as AnyPagePermissionScope | undefined) : undefined
    const where = pageScopeOf(scope, (subject as PageAt).page, args.success ? args.data : undefined)
    const answer = outside
      ? asking(undefined, undefined, undefined, {
          page: outside.held,
          folders: outside.folders,
          ...(where.ids ? { where: { ids: where.ids } } : {}),
        })
      : asking(book, where)
    return !args.success && answer.value === false && decidedByPlace(answer) ? { ok: true } : answerOf(answer)
  }
  // アノテーションが対象なら、所は宛先のページ
  if (action.target === "annotations")
    return outside
      ? answerOf(asking(undefined, undefined, undefined, { page: outside.held, folders: outside.folders }))
      : asked(book, { page: (subject as PageAt).page })
  if (action.target !== "book") return asked(book, undefined)
  // ページ 1 枚ごとに問う形: 名指したページのうち、止められなかったページを残す。1 枚も残らなければ、最初のページの答えで断る。
  // 名指したページがブックに 1 枚も無ければ、ページでは問わない（無いページは run が断る）
  const named = args.success ? pagesScopeOf(action.permissionScope as AnyPermissionScope | undefined, args.data) : null
  const each = named && book ? allPagesOf(book).filter(p => named === "all" || named.includes(p.id)) : []
  if (each.length > 0) {
    const answers = each.map(p => ({ page: p.id, answer: asking(book, { page: p.id }) }))
    const pages = answers.filter(a => a.answer.value === true).map(a => a.page)
    const first = answers[0]
    return pages.length > 0 || !first ? { ok: true, pages } : answerOf(first.answer)
  }
  const answer = asking(book, placeOf(action, args))
  // 引数が形に合わなければ所が出せないので、所のステップ（ページのタイプと付く先）では止めない（行う側が bad-args で断る。認可ステップなどが止めるなら、そちらが先）
  return !args.success && answer.value === false && decidedByPlace(answer) ? { ok: true } : answerOf(answer)
}

// ステージで開いている物 on の所 where で、アクション action を使えるかの問いの答え（画面のコマンドと見た目が、出すか・押せるかを決める。extra は問いに足す物〈変える利用者の設定の項目など〉）。
// ブックの外のバインダを開いていて、ブックが対象のアクションなら、perform の行う前の問い（permits）と同じ相手（バインダの中のページそのもの）に問い、どれかが使えないなら、その答え。
// 所がどのページも決めなければ、行う者（ctx.actor）だけで決める。ブックにだけ行えるアクションは使えない。ほかは core/inspect.ts の actionQuery の問い
export function openedAnswer(
  catalog: CoreCatalog,
  action: string,
  on: AskedOutermost | undefined,
  where: Where | undefined,
  ctx: Pick<ActionContext, "controlCenter" | "actor">,
  extra: Partial<Query> = {},
): Inspected<boolean> {
  const def = catalog.actions.get(action)
  const base = { ...actionQuery(catalog, action, on, ctx.actor, where), ...extra } as Query
  if (def?.target !== "book" || !on || !("binder" in on)) return inspect(catalog, base, ctx)
  if (takesBook(def)) return { value: false, decidedBy: null, steps: [] }
  const ask = (page?: AskedPage) => inspect(catalog, (page ? { ...base, page } : base) as Query, ctx)
  return binderAnswer(def, binderAsksOf(catalog, on.binder, on.folders, where), ask).answer
}

// ブックが対象のアクション action を、ブックの外のバインダの中のページ asks（binderAsksOf の問う相手）に ask で問うた答え: どれかが使えないなら、その答えとそのページ。どれも使えれば、最初のページの答え。
// 何にも問わない所（引数が形に合わない・名指した物がバインダに無い・所がページを決めない）は、行う者だけで決め（ページ無しの ask）、止められなければ使える（ほかは、行う側の bad-args か run が断る）
function binderAnswer(
  action: ActionDef,
  asks: readonly AskedPage[],
  ask: (page?: AskedPage) => Inspected<boolean>,
): { answer: Inspected<boolean>; page?: AskedPage } {
  const [first] = asks
  if (!first)
    return {
      answer: decide([...ask().steps, { from: { source: "action", id: action.id, field: "run" }, value: true }]),
    }
  const answers = asks.map(page => ({ page, answer: ask(page) }))
  return answers.find(a => a.answer.value !== true) ?? (answers[0] as { page: AskedPage; answer: Inspected<boolean> })
}

// ブックが対象のアクション action が、引数で名指す所（引数が形に合わなければ、分からない）
const placeOf = (action: ActionDef, args: { success: true; data: unknown } | { success: false }): Where | undefined =>
  args.success ? scopeOf(action.permissionScope as AnyPermissionScope | undefined, args.data) : undefined

// アクションデリゲート（core/perform-run.ts の delegateOf）が、手元の値 subject（ブック・ブックとその中のページの id）で、アクション action を
// 引数の形を通した値 args で使えるか。perform の行う前の問いと同じ決まりで、認可ステップを除く（ページのタイプと付く先・コントロールセンター・行う者で決まる）
export function delegateAllows(ctx: PermitContext, action: ActionDef, subject: unknown, args: unknown): boolean {
  // ページそのもの（held）は、ブックの外のページと同じく、そのページのタイプで問う
  if (typeof subject === "object" && subject !== null && "held" in subject) {
    const held = (subject as { held: PageMeta }).held
    const where = pageScopeOf(action.permissionScope as AnyPagePermissionScope | undefined, held.id, args)
    const page: AskedPage = { page: held, folders: [], ...(where.ids ? { where: { ids: where.ids } } : {}) }
    const answer = inspect(ctx.catalog, { kind: "action", action: action.id, page, actor: ctx.actor }, ctx)
    return withoutPermissions(answer).value === true
  }
  const at = action.target === "page" ? (subject as { book: StageLineup; page: string }) : undefined
  const book = (action.target === "book" ? subject : at?.book) as BookMeta | undefined
  const where = at
    ? pageScopeOf(action.permissionScope as AnyPagePermissionScope | undefined, at.page, args)
    : placeOf(action, { success: true, data: args })
  const answer = inspect(
    ctx.catalog,
    { kind: "action", action: action.id, ...(book ? { book } : {}), ...(where ? { where } : {}), actor: ctx.actor },
    ctx,
  )
  return withoutPermissions(answer).value === true
}

// 行う前の問いの答え: 使えるか、止めた理由
export type Permitted = { ok: true } | NotAllowed | Denied

// 認可ステップ permission が止めた断り。書庫が対象のアクションでは、どのブックで止めたかを book に、どのブックの外のページ（ブックとの間を出入りしたページも）で止めたかを page に持つ
// （作るブック・作るページで止めたなら無い）
export type Denied = { ok: false; reason: "denied"; permission: string; book?: string; page?: string }

function answerOf(answer: Inspected<boolean>): Permitted {
  if (answer.value === true) return { ok: true }
  const permission = deniedBy(answer)
  if (permission) return { ok: false, reason: "denied", permission }
  const from = answer.decidedBy
  if (from?.source === "participation") return { ok: false, reason: "not-allowed", because: from.because }
  if (from?.source === "action" && from.field === "visitorLocal")
    return { ok: false, reason: "not-allowed", because: "visitor" }
  if (from?.source === "userSetting")
    return { ok: false, reason: "not-allowed", setting: from.id, because: "user-only" }
  if (from?.source === "controlCenter" && from.id !== null && from.field === "fixedUserSettings")
    return { ok: false, reason: "not-allowed", setting: from.setting, because: "fixed" }
  return { ok: false, reason: "not-allowed" }
}

// 対象 subject に、アクション id を引数 args で行えるかを、行う前に問う（perform の行う前の確かめと同じ答え。run は回さない）
export function permitted(subject: unknown, id: string, args: unknown, ctx: PermitContext): Permitted | Refused {
  const action: ActionDef | undefined = ctx.catalog.actions.get(id)
  if (!action) return { ok: false, reason: "unknown" }
  const parsed = action.args.safeParse(args)
  const answer = permits(ctx, action, subject as Subjects[keyof Subjects], parsed)
  return answer.ok ? { ok: true } : answer
}
