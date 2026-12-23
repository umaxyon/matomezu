// アクションの run を回す所（perform の中と、アクションデリゲートの中で）と、そこで要る、宛先の形の見分けと引数の通し方。
// 使えるか・整え・認可ステップと、ページ・ブック・書庫・レコード・アノテーションの形と決まりの確かめは perform がする（ここで見るのは、run が宛先の id を替えないことと、隠しページとバインダ背景の決まり）

import { z } from "zod"
import type { BookAnnotations, PageAnnotations, RecordAnnotations } from "./annotation"
import { binderBackgroundDeclined, libraryWithBinderBackgrounds, withBinderBackgrounds } from "./binder-background"
import {
  allPagesOf,
  findActionPage,
  foundPage,
  lineupWithoutHiddenOf,
  NO_PAGE,
  putPage,
  withHiddenPagesBack,
} from "./book"
import type { CoreCatalog } from "./core-catalog"
import {
  type ActionContext,
  type ActionDef,
  type ActionDelegate,
  type ActionTarget,
  type Declined,
  type Delegated,
  type DelegatedSubject,
  type Done,
  type HiddenPageWanted,
  type RunContext,
  takesBook,
} from "./def/action"
import { type AnyLibraryScope, backyardPagesNamed } from "./def/permission-scope"
import { pagesWantedIn } from "./entries"
import { withFreeTitles } from "./entry-titles"
import { enumArgsIssues } from "./enum-ref"
import { isHiddenPage, type Library, type PageMeta } from "./folders"
import { hiddenNoLongerIn, libraryWithoutHiddenOf, withHiddenRowsBack } from "./hidden-library"
import { idInText } from "./id-in-text"
import { idsIn, skipping } from "./ids"
import { brokenHiding } from "./mediator"
import type { AnnotationsAt, BinderOutsideBook, BookAnnotationsAt, PageAt, RecordAnnotationsAt } from "./perform"
import { hidingChangedIn, hidingDeclined, hidingNamed, hidingOnlyDeclined, takesWholeLibrary } from "./perform-checks"
import { delegateAllows, NOT_IN_BOOK } from "./perform-permit"
import { brokenResult, noPage, noReason, othersRefused } from "./perform-refusals"
import type { ItemPage } from "./placed"
import type { Book, StageLineup } from "./schema/book"

export const onRecord = (subject: unknown): subject is RecordAnnotationsAt =>
  typeof subject === "object" && subject !== null && "holder" in subject
export const onBook = (subject: unknown): subject is BookAnnotationsAt =>
  typeof subject === "object" && subject !== null && "annotated" in subject
// ブックのアノテーションの宛先の id（ブックか、ブックの外のバインダ）
export const annotatedId = (at: BookAnnotationsAt): string =>
  (at.annotated as BinderOutsideBook).book === NOT_IN_BOOK
    ? (at.annotated as BinderOutsideBook).binder
    : (at.annotated as Book).id

// 書庫 library の、ページとフォルダの行の id と、ブックの並びの参照エントリ（行を持たない）の id
export const rowIdsIn = (library: Library): string[] => [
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
    library: _library,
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

// 引数 args を、アクション action の引数の形に通す。形に合っても、列挙の印の所に機能台帳に無い値があれば、合わなかったとする（core/enum-ref.ts）
export function parseArgs(action: ActionDef, args: unknown, catalog: CoreCatalog) {
  const parsed = action.args.safeParse(args)
  if (!parsed.success) return parsed
  const issues = enumArgsIssues(action, parsed.data, catalog)
  return issues.length === 0 ? parsed : { success: false as const, error: new z.ZodError(issues) }
}

// run が行った（断らなかった）か
export const isDone = <D>(ran: D | Declined | null): ran is D => ran !== null && !("declined" in (ran as object))
