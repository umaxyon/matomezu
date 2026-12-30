// バインダのアクション: ブックの中の、1 つのタイプのページだけを入れるバインダ（スライドなど）の名前を変える・動かす・複製する・消す。
// バインダを作るのは page-add（into の newBinder）。中のページを足す・動かす・消すのは、ページのアクション

import { z } from "zod"
import { findBinder, lineupOf, NO_BINDER, ownTitlesOf, pagesIn, putPage } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { ORIENTATIONS } from "../../../core/def/paper"
import { freeTitle, TITLE_TAKEN } from "../../../core/entry-titles"
import { idInText } from "../../../core/id-in-text"
import type { ItemPage } from "../../../core/placed"
import type { AnyPage, StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import { renewedIds } from "../utils/ids"
import { addBinder, addPage, moveEntry, putBinder, removeBinder } from "../utils/lineup"
import { declined } from "../utils/refusal"
import { paperDeclined, paperUnusedDeclined, problemDeclined } from "./page-declined"
import { duplicateProblem, UNRENEWABLE_DECLINED } from "./page-duplicate"
import { pageProblems } from "./page-problems"
import { canChoose, paperWorks, typePaperChoices } from "./pages"

const BINDER = z.string().min(1)

// バインダ binder（id）が無いときの断りの文
const noBinder = (binder: string): Declined => ({ declined: `binder: there is no binder ${idInText(binder)} here` })

// バインダを変える: 名前（同じ名前のほかのエントリがあれば断る）と、中のページ全部の紙と向き（1 回で全部のページに付ける）
export const BINDER_UPDATE = kit.defineAction({
  id: "binder-update",
  attach: { books: true },
  aiDescription:
    "Change a binder of a book (a binder holds the pages of one page type whose grouping is binder, and shows as one page tab named after it): its title, and paper and orientation, which are set on every page in it at once (the pages in a binder share one paper and orientation). Only what is given changes. Returns nothing. Refused for a binder not in the book, a title another entry of the book's lineup (a page outside binders, or a binder) has (title-taken), a paper or orientation the page type does not take (the refusal lists the ones it takes; a page type that does not use paper takes none), a paper or orientation the shapes or lines of a page in it would not fit on, or when nothing is given. Not allowed (not-allowed) for a binder whose page type leaves this action out.",
  title: "Change binder",
  target: "book",
  args: z.strictObject({
    binder: BINDER,
    title: z.string().trim().min(1).optional(),
    paper: z.string().min(1).optional(),
    orientation: z.enum(ORIENTATIONS).optional(),
  }),
  permissionScope: { entry: "binder" },
  run: (book, args, ctx) => {
    const binder = findBinder(book, args.binder)
    const { title, paper, orientation } = args
    if (binder === NO_BINDER || (title === undefined && paper === undefined && orientation === undefined))
      return binder === NO_BINDER
        ? noBinder(args.binder)
        : declined("give at least one of title, paper and orientation")
    if (
      title !== undefined &&
      lineupOf(book).some(e => e.id !== args.binder && e.kind !== "reference" && e.title === title)
    )
      return { declined: `title: another entry of the lineup has the title ${title}`, kind: TITLE_TAKEN }
    const named = title === undefined ? book : putBinder(book, args.binder, f => ({ ...f, title }))
    if (paper === undefined && orientation === undefined) return { next: named, result: {} }
    if (!paperWorks(ctx.catalog, binder.pageType)) return paperUnusedDeclined(binder.pageType)
    const pages = pagesIn(book, args.binder)
    const [first] = pages
    // 空のバインダは、紙を持つページが無い（次に足すページが、タイプの既定の紙になる）
    if (!first) return { declined: `paper: binder ${idInText(args.binder)} has no pages, so it has no paper to change` }
    const choice = { paper: paper ?? first.paper, orientation: orientation ?? first.orientation }
    const choices = typePaperChoices(ctx.catalog, binder.pageType)
    if (!canChoose(choices, choice)) return paperDeclined(choice, choices)
    const next = pages.reduce((b, p) => putPage(b, { ...p, ...choice }), named)
    const [problem] = pageProblems(
      ctx.catalog,
      next,
      pages.map(p => p.id),
    )
    if (problem) return problemDeclined(ctx.catalog, problem.problem)
    return { next, result: {} }
  },
})

// バインダを、ブックの並びの、そのバインダを除いて数えた index 番目に動かす（index が無ければ末尾）
export const BINDER_MOVE = kit.defineAction({
  id: "binder-move",
  attach: { books: true },
  aiDescription:
    "Move a binder to index among the entries of the book's lineup counted without it (the end without index), which reorders the page tabs. Returns nothing. Refused for a binder not in the book, an index past the end, or when the binder would stay where it is. Not allowed (not-allowed) for a binder whose page type leaves this action out.",
  title: "Move binder",
  target: "book",
  args: z.strictObject({ binder: BINDER, index: z.number().int().min(0).optional() }),
  permissionScope: { entry: "binder" },
  run: (book, args) => {
    const ids = lineupOf(book).map(e => e.id)
    const from = ids.indexOf(args.binder)
    const to = args.index ?? ids.length - 1
    if (findBinder(book, args.binder) === NO_BINDER || to > ids.length - 1 || to === from)
      return findBinder(book, args.binder) === NO_BINDER
        ? noBinder(args.binder)
        : declined(
            to > ids.length - 1
              ? `index: past the end (at most ${ids.length - 1})`
              : `index: binder ${idInText(args.binder)} is at ${to} already`,
          )
    return { next: moveEntry(book, args.binder, to), result: {} }
  },
})

// バインダを、中のページごと複製する（元のすぐ後ろ。中の物の id は振り直し、ロックは写さない）。名前は、ほかのバインダと重ならない名前
export const BINDER_DUPLICATE = kit.defineAction({
  id: "binder-duplicate",
  attach: { books: true },
  aiDescription:
    "Duplicate a binder with its pages: a copy is added right after it. title is the copy's name and must differ from the other entries' of the book's lineup; without it the copy is named after the original with a number. The pages and everything on them get new ids; locks, notes and marks are not copied. Returns the new binder's id and its pages' ids, in order. Refused for a binder not in the book, for a page that cannot be duplicated (see page-duplicate) or read, or for a title already used (title-taken). Not allowed (not-allowed) for a binder whose page type leaves this action out.",
  title: "Duplicate binder",
  target: "book",
  args: z.strictObject({ binder: BINDER, title: z.string().trim().min(1).optional() }),
  permissionScope: { entry: "binder" },
  run: (book, args, ctx) => {
    const done = duplicatedBinder(ctx.catalog, book, args.binder, args.title, ctx.newId)
    return "declined" in done ? done : { next: done.book, result: { binder: done.binder, pages: done.pages } }
  },
})

// ブック book のバインダ binder を、中のページごと複製したブックと、写しのバインダと中のページの id（binder-duplicate と、書庫の entry-duplicate が使う）。
// 写しは元のすぐ後ろ、名前は title（無ければ、元の名前に番号を付けた名前）。バインダが無い・複製できないページを持つ・渡した名前が重なる・
// id を振り直すと壊れる形があれば、その断り
export function duplicatedBinder<B extends StageLineup>(
  catalog: CoreCatalog,
  book: B,
  binder: string,
  title: string | undefined,
  newId: () => string,
): { book: B; binder: string; pages: string[] } | Declined {
  const source = findBinder(book, binder)
  if (source === NO_BINDER) return noBinder(binder)
  const titles = ownTitlesOf(lineupOf(book))
  if (title !== undefined && titles.includes(title))
    return { declined: `title: another entry of the lineup has the title ${title}`, kind: TITLE_TAKEN }
  // 中の物の id は、ページごとに振り直す（ブックのどの id とも、写しどうしでも重ならない。core が run の振る id を重ねない）
  const { id: _binder, kind: _kind, lineup: _lineup, background, ...rest } = source
  const made = addBinder(
    book,
    { ...rest, ...copiedBackground(catalog, background, newId), title: title ?? freeTitle(source.title, titles) },
    newId,
    lineupOf(book).findIndex(e => e.id === source.id) + 1,
  )
  const filled = withPagesCopied(catalog, made.book, made.binder, pagesIn(book, source.id), newId)
  return "declined" in filled ? filled : { book: filled.book, binder: made.binder, pages: filled.pages }
}

// バインダ背景のページ background の写し（ページの id と中の物の id を新しく振る。写しのバインダが持つ。無ければ持たせない）
export const copiedBackground = (
  catalog: CoreCatalog,
  background: AnyPage | undefined,
  newId: () => string,
): { background?: AnyPage } => {
  if (!background) return {}
  const { id: _id, ...content } = background
  return { background: { ...renewedIds(catalog, background as ItemPage, content, newId), id: newId() } as AnyPage }
}

// ブック book のバインダ binder（写しの入れ先）に、ページ pages を順に写したブックと、写しの id（ロックは写さない）。
// 複製できないページ・id を振り直すと壊れる形があれば、その断り
export function withPagesCopied<B extends StageLineup>(
  catalog: CoreCatalog,
  book: B,
  binder: string,
  pages: readonly ItemPage[],
  newId: () => string,
): { book: B; pages: string[] } | Declined {
  let next = book
  const copies: string[] = []
  for (const page of pages) {
    const problem = duplicateProblem(catalog, page)
    if (problem === "content") return UNRENEWABLE_DECLINED
    if (problem)
      return { declined: `binder: page ${idInText(page.id)} in it is a ${page.type} page, which cannot be duplicated` }
    const { id: _id, locked: _locked, ...content } = page
    const added = addPage(next, renewedIds(catalog, page, content, newId), { binder }, newId)
    if (added === NO_BINDER) return { declined: `binder ${idInText(binder)} did not take the copied pages` }
    copies.push(added.page)
    next = added.book
  }
  return { book: next, pages: copies }
}

// バインダを、中のページごと消す
export const BINDER_REMOVE = kit.defineAction({
  id: "binder-remove",
  attach: { books: true },
  aiDescription:
    "Remove a binder with all its pages and everything on them (it cannot be undone). Returns nothing. Refused for a binder not in the book. Not allowed (not-allowed) for a binder whose page type leaves this action out.",
  title: "Remove binder",
  target: "book",
  args: z.strictObject({ binder: BINDER }),
  permissionScope: { entry: "binder" },
  run: (book, args) => {
    if (findBinder(book, args.binder) === NO_BINDER) return noBinder(args.binder)
    return { next: removeBinder(book, args.binder), result: {} }
  },
})
