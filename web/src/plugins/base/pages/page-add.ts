// ページを足す: ブックの並びに、タイプ・名前・紙を決めたページを足す。紙と向きはタイプの規定（paperChoices）の中から選ぶ。
// まとまるタイプ（grouping が binder。スライド）のページは、そのタイプのバインダの中に足す: into に、入れるバインダか、新しく作るバインダの名前を書く。
// タイプがページに足したフィールド（fields。page-fields.ts）と、ページの設定の項目（settings。plugins/base/book-settings）も一緒に決められる
// （タイプのフィールドで要るものを渡さなければ、ブックのデータの形に合わず断られる）。フィールドの受け方が結果を返せば、結果の fields に入れて返す。
// 足したページにタイプが問題を知らせれば断る（page-problems.ts）

import { z } from "zod"
import {
  findBinder,
  findPage,
  lineupOf,
  NO_BINDER,
  NO_PAGE,
  ownTitlesOf,
  pagesIn,
  putPage,
  withSettings,
} from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { GROW_CHOICES, ORIENTATIONS } from "../../../core/def/paper"
import { freeTitle } from "../../../core/entry-titles"
import { translate } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { ItemPage } from "../../../core/placed"
import type { StageLineup } from "../../../core/schema/book"
import { parsedPageSettings, settingsFromArgs, settingsIdShape, settingsPatchOf, settleBook } from "../book-settings"
import { kit } from "../kit"
import { growsValue } from "../place/grow"
import { contentIdMaker } from "../utils/ids"
import { addPage, type NewPage, type NewPageInto } from "../utils/lineup"
import { growsDeclined, paperDeclined, paperUnusedDeclined, problemDeclined } from "./page-declined"
import { fieldsIdShape, fieldsShapeOf, writeFields } from "./page-fields"
import { pageProblem } from "./page-problems"
import { titleDeclined } from "./page-title"
import { canChoose, defaultPaper, paperChoices, paperWorks } from "./pages"

// AI に見せる、ページの設定の項目とフィールドの説明（形はページのタイプの全文にある）
export const PAGE_SETTINGS_TEXT =
  "The page settings its page type chose (setting id → value): their shape is settings in the page type, read with actions ids [the page type's id]"
const NEW_PAGE_FIELDS_TEXT =
  "The fields its page type adds to its pages (such as a tree's root; required ones must be given): their shape is fields.add in the page type, read with actions ids [the page type's id] before sending them"

// 足すページの引数（book-create も、最初のページに同じ引数を受ける）
export const NEW_PAGE_ARGS = z.strictObject({
  type: z.string().min(1), // ページのタイプの id
  title: z.string().trim().min(1).optional(), // ページの名前。無ければ「（無題）」（今の言語で）
  paper: z.string().min(1).optional(), // 紙の id。無ければ規定の既定
  orientation: z.enum(ORIENTATIONS).optional(), // 無ければ規定の既定
  grows: z.union([z.boolean(), z.enum(GROW_CHOICES)]).optional(), // 可変ページにするか、選んだ増やす向き（place/grow.ts の growsValue）。無ければ可変ページでない
  // タイプが選んだページの設定の項目と、タイプがページに足したフィールド（形はタイプが決め、AI にはページのタイプの全文で見せる）
  settings: z.record(z.string(), z.unknown()).optional().describe(PAGE_SETTINGS_TEXT),
  fields: z.record(z.string(), z.unknown()).optional().describe(NEW_PAGE_FIELDS_TEXT),
  // まとまるタイプのページを入れる所: 今あるバインダ（binder はその id）か、新しく作るバインダ（newBinder はその名前）。まとまらないタイプは書かない
  into: z
    .union([
      z.strictObject({ binder: idRef(z.string().min(1)) }),
      z.strictObject({ newBinder: z.string().trim().min(1) }),
    ])
    .optional(),
  // 入れる所（足す前の並びで、その番号の前。無ければ最後）。バインダに入れるページはバインダの中の番号、新しいバインダと、まとまらないタイプのページはブックの並びの番号
  index: z.number().int().min(0).optional(),
})
export type NewPageArgs = z.infer<typeof NEW_PAGE_ARGS>

// 足すページの引数 args の settings と fields の id の入る所を辿る形（アクションの argsShapeFor。AI には見せない）:
// 引数の type のタイプの形。type が無いか知らないタイプなら、タイプごとの形のどれか
export function newPageIdShape(catalog: CoreCatalog, args: unknown): z.ZodType {
  const type = typeof args === "object" && args !== null ? (args as { type?: unknown }).type : undefined
  if (typeof type !== "string" || !catalog.pageTypes.has(type))
    return z.object({ settings: settingsIdShape(catalog).optional(), fields: fieldsIdShape(catalog, "add").optional() })
  const settings = settingsPatchOf(catalog, type)
  const fields = fieldsShapeOf(catalog, type, "add")
  return z.object({
    ...(settings ? { settings: settings.optional() } : {}),
    ...(fields ? { fields: fields.optional() } : {}),
  })
}

// 足したページの結果: ページの id、新しく作ったバインダの id、フィールドの受け方の返した結果
export interface NewPageResult {
  page: string
  binder?: string
  fields?: unknown
}

// 名前を言わずに作るページの名前: 今の言語 lang の「（無題）」を、名前の並び taken と重ならないようにした物
export const untitledAmong = (catalog: CoreCatalog, lang: string, taken: readonly string[]): string =>
  freeTitle(translate(catalog.messages, lang as never, kit.message("Untitled")), taken)

// ブック book に、引数 args のページを足したブックと、足したページの id（と、フィールドの受け方の返した結果・新しく作ったバインダの id）。足せなければ、わけを添えた断り
export function withNewPage<B extends StageLineup>(
  catalog: CoreCatalog,
  book: B,
  args: NewPageArgs,
  ctx: { lang: string; newId: () => string },
): { book: B; result: NewPageResult } | Declined {
  const type = catalog.pageTypes.get(args.type)
  if (!type) return { declined: `type: there is no page type ${args.type} (pageTypes in actions)` }
  // 入れる所: まとまるタイプは into が要り、まとまらないタイプは into を書けない
  if (type.grouping === "binder" && args.into === undefined)
    return { declined: `into: ${type.id} pages go in a binder, so into is needed` }
  if (type.grouping !== "binder" && args.into !== undefined)
    return { declined: `into: ${type.id} pages do not go in a binder, so into is not taken` }
  const binder = args.into && "binder" in args.into ? findBinder(book, args.into.binder) : NO_BINDER
  if (args.into && "binder" in args.into && binder === NO_BINDER)
    return { declined: `into.binder: there is no binder ${idInText(args.into.binder)} here` }
  if (binder !== NO_BINDER && binder.pageType !== type.id)
    return {
      declined: `into.binder: binder ${idInText(binder.id)} holds ${binder.pageType} pages, not ${type.id} pages`,
    }
  const size = binder !== NO_BINDER ? pagesIn(book, binder.id).length : args.into ? 0 : lineupOf(book).length
  const at = args.into && "newBinder" in args.into ? undefined : args.index
  if (at !== undefined && at > size) return { declined: `index: past the end (at most ${size})` }
  if (args.into && "newBinder" in args.into && args.index !== undefined && args.index > lineupOf(book).length)
    return { declined: `index: past the end (at most ${lineupOf(book).length})` }
  const place = binder !== NO_BINDER ? { binder: binder.id } : args.into ? "new-binder" : "lineup"
  if ((args.paper !== undefined || args.orientation !== undefined) && !paperWorks(catalog, type.id))
    return paperUnusedDeclined(type.id)
  const fallback = defaultPaper(catalog, book, type.id, place)
  const choice = { paper: args.paper ?? fallback.paper, orientation: args.orientation ?? fallback.orientation }
  const choices = paperChoices(catalog, book, type.id, place)
  if (!canChoose(choices, choice)) return paperDeclined(choice, choices)
  const grows = growsValue(catalog, type.id, args.grows ?? false)
  if (grows === null) return growsDeclined(type.id, args.grows ?? false)
  const settings = args.settings === undefined ? undefined : parsedPageSettings(catalog, type.id, args.settings)
  if (settings && "declined" in settings) return settings
  // 名前は、同じブックかバインダの中で重ならない（渡した名前が重なれば、並びの決まりで断られる。渡さなければ、重ならない「（無題）」）
  const siblings = binder !== NO_BINDER ? pagesIn(book, binder.id) : args.into ? [] : lineupOf(book)
  const title = args.title ?? untitledAmong(catalog, ctx.lang, ownTitlesOf(siblings))
  const content: NewPage = { kind: "page", type: type.id, title, ...choice, ...(grows === undefined ? {} : { grows }) }
  const into: NewPageInto =
    args.into && "newBinder" in args.into
      ? { newBinder: { title: args.into.newBinder, pageType: type.id }, ...indexOf(args.index) }
      : binder !== NO_BINDER
        ? { binder: binder.id, ...indexOf(at) }
        : indexOf(at)
  const made = addPage(book, content, into, ctx.newId)
  const madeAt = made === NO_BINDER ? NO_PAGE : findPage(made.book, made.page)
  if (made === NO_BINDER || madeAt === NO_PAGE) return { declined: "the page could not be put there" }
  const fresh = madeAt.page
  const placed = made.book
  const written = writeFields(catalog, fresh, args.fields, "add", contentIdMaker(fresh, ctx.newId))
  if ("declined" in written) return written
  const next = settings
    ? settleBook(catalog, putPage(placed, withSettings(written.page, settingsFromArgs(settings.values)) as ItemPage))
    : putPage(placed, written.page as ItemPage)
  const after = findPage(next, made.page)
  if (after === NO_PAGE) return { declined: "the page could not be put there" }
  const problem = pageProblem(catalog, after.page)
  if (problem) return problemDeclined(catalog, problem)
  return {
    book: next,
    result: {
      page: made.page,
      ...(made.binder === NO_BINDER ? {} : { binder: made.binder }),
      ...(written.result === undefined ? {} : { fields: written.result }),
    },
  }
}

// 書けなかったわけ（プラグイン API の関数が返す）: declined は AI への説明に載る英語の文。アクションの run は、そのまま断りとして返せる
export interface NotWritten {
  declined: string
}

// ブック book に、引数 args のページ（page-add と同じ引数）を足したブックと結果（足せなければ、わけ）。ほかのプラグインのアクションが、ページを作る道を page-add とそろえるのに使う
export function pageAddedTo<B extends StageLineup>(
  catalog: CoreCatalog,
  book: B,
  args: NewPageArgs,
  ctx: { lang: string; newId: () => string },
): { book: B; result: NewPageResult } | NotWritten {
  const done = withNewPage(catalog, book, args, ctx)
  return "declined" in done ? { declined: done.declined } : done
}

// index が無ければ、フィールドを持たない形にする（exactOptionalPropertyTypes のため）
const indexOf = (index: number | undefined): { index?: number } => (index === undefined ? {} : { index })

export const PAGE_ADD = kit.defineAction({
  id: "page-add",
  attach: { books: true },
  aiDescription:
    'Add a page to a book. type is one of the page types (pageTypes in actions); title is "Untitled" without it (its page type may limit the title an AI gives, refused with how). Paper and orientation default to the page type\'s (a page type that does not use paper takes none). A page type whose grouping is binder (pageTypes in actions) keeps its pages in binders of that type, shown as one tab: give into, either { binder } (the id of a binder of that type in the book; read_book shows them) or { newBinder } (the title of a new binder, made with the page in it); a type whose grouping is none takes no into. With grows, the page grows by whole papers as its contents need, instead of keeping to one paper (leave it out when the contents fit one paper): the page type\'s grows in actions lists the ways a user picks from (right-down, right, down or all; true takes the first), or is "by-type" when the page type decides the ways itself (give true), "always" when every page always grows (give no grows), or "none" when its pages cannot grow. A page that grows left or up keeps one blank paper left of or above its contents: putting something there shifts all its contents right or down by whole papers (and an emptied first paper is closed up), so positions change; the result\'s notice says so. Choose left or up only when the contents will spread that way. fields are the page\'s own fields its page type adds (required ones must be given), settings the page settings it has: their shapes are in the page type, so read it with actions ids [the page type\'s id] first. Returns the new page\'s id (and binder, the id of the binder it made), and in fields what the page type returns for its fields (such as the ids it gave). With index the page goes before the entry at that index (the end without it; refused past the end): the index is in the binder for a page put into a binder, and in the book\'s lineup for a new binder or a page outside binders. Not allowed (not-allowed) for a page type that leaves this action out.',
  title: "Add page",
  target: "book",
  permissionScope: { creates: "type" },
  args: NEW_PAGE_ARGS,
  argsShapeFor: (args, catalog) => newPageIdShape(catalog, args),
  run: (book, args, ctx) => {
    const refused = titleDeclined(ctx.catalog, ctx.actor, args.type, args.title)
    if (refused) return refused
    const done = withNewPage(ctx.catalog, book, args, ctx)
    return "declined" in done ? done : { next: done.book, result: done.result }
  },
})
