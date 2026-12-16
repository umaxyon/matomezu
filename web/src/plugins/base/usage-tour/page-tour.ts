// 使い方のツアー「ページの直し方」: 書庫の［新規作成］を見せてから、ツアー用のブック（このツアーを名乗った作例を写したページ）を一時スクリーンに開き、道具・フッタメニュー・ツールボックスなどを 1 つずつ指す。
// ツアー用のブックは、base のバックヤード tour-book に、ツアーの値を workKey にして作る（書庫の画面に出さない）。窓の中だけの書き込みで作るので、終えると消える。
// 練習用の AI も作る（鳥ツールは、参加した AI がいるときだけ使えるため）。鳥ツールのあとは、それで選んだ図形と伝言のスタンドを見せる
import type { MessageKey } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { problem } from "../../../core/errors"
import { translate } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import type { AnyPage } from "../../../core/schema/book"
import { renewedExample } from "../examples/example-copy"
import { type Example, examplesOf, examplesWith, tourExamplesOf } from "../examples/examples"
import { kit } from "../kit"
import { withBackyardBook } from "../library/backyard-book"
import { LIBRARY_SCREEN } from "../library/screen"
import { TOUR_AI_MAKE } from "../participant/tour-ai"
import {
  ADD_PAGE_LANDMARK,
  BIRD_TOLD_LANDMARK,
  BIRD_TOOL_LANDMARK,
  FOOTER_ROW_LANDMARK,
  LIBRARY_NEW_LANDMARK,
  STAGE_PAGE_LANDMARK,
  TOOL_SWITCH_LANDMARK,
  TOOLBOX_LANDMARK,
  UNDO_REDO_LANDMARK,
} from "./page-tour-landmarks"
import { TourDataArgsSchema, USAGE_TOUR } from "./usage-tour"

// ツアー用のブックを置くバックヤード（ビジターの窓には見せない。ビジターの窓では、ツアー用データを作らないため）
export const TOUR_BOOK = kit.defineBackyard({ id: "tour-book" })

// 作例 example をブックの中に 1 枚で写せるか（バインダに入るタイプでなく、ほかの作例から描かない）
const fitsBook = (catalog: CoreCatalog, example: Example): boolean =>
  catalog.pageTypes.get(example.type)?.grouping === "none" && examplesWith(catalog, example).length === 1

// ツアー用のブックに、引数のツアーを名乗った作例を写す（1 枚目を開く）
export const PAGE_TOUR_BOOK_MAKE = kit.defineAction({
  id: "page-tour-book-make",
  title: "Make the book of the page tour",
  aiDescription:
    "Make the book a usage tour shows: the pages copied from the examples that claim the tour, in the backyard of tour books. matomezu does it in the window only, when the user starts the tour, and it goes when the tour ends. Returns the book's id and its first page's id.",
  target: "library",
  readsPages: "meta",
  userOnly: true,
  windowOnly: true,
  permissionScope: "unknown",
  args: TourDataArgsSchema,
  run: (library, { tour }, ctx) => {
    const value = enumValuesOf(ctx.catalog, USAGE_TOUR.id).find(v => v.id === tour)
    if (!value) return { declined: `tour: there is no usage tour ${idInText(tour)}` }
    const pages = tourExamplesOf(ctx.catalog, tour).map(example => {
      const page = { ...renewedExample(ctx.catalog, example, ctx.lang, ctx.newId), id: ctx.newId() }
      return page as unknown as AnyPage
    })
    const first = pages[0]
    if (!first) return { declined: "there is no example to put in the tour book" }
    const title = translate(ctx.catalog.messages, ctx.lang, value.title as MessageKey)
    const done = withBackyardBook(library, TOUR_BOOK.id, { subject: USAGE_TOUR.id, id: tour }, title, ctx, book => ({
      book: { ...book, lineup: pages },
      result: {},
    }))
    if ("declined" in done) return done
    return { next: done.next, result: { book: done.book, page: first.id } }
  },
})

const inBook = { madeBook: PAGE_TOUR_BOOK_MAKE.id }

export const PAGE_TOUR = kit.defineEnumValue({
  id: "page-tour",
  enum: USAGE_TOUR.id,
  title: "Editing pages",
  aiDescription:
    "A usage tour of editing pages: making a book in the library, the page on the stage, switching tools, the footer row, adding a page, placing shapes, undo, the bird tool and telling an AI about a shape with it.",
  data: {
    order: 30,
    tourData: [PAGE_TOUR_BOOK_MAKE.id, TOUR_AI_MAKE.id],
    needsExamples: true,
    spots: [
      { text: kit.message("Page tour: new"), landmark: LIBRARY_NEW_LANDMARK.id, view: LIBRARY_SCREEN.id },
      { text: kit.message("Page tour: page"), landmark: STAGE_PAGE_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: tools"), landmark: TOOL_SWITCH_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: footer row"), landmark: FOOTER_ROW_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: add page"), landmark: ADD_PAGE_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: toolbox"), landmark: TOOLBOX_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: undo"), landmark: UNDO_REDO_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: bird tool"), landmark: BIRD_TOOL_LANDMARK.id, ...inBook },
      { text: kit.message("Page tour: bird told"), landmark: BIRD_TOLD_LANDMARK.id, ...inBook },
    ],
  },
})

// 使い方のツアーのツアー用データに写すと名乗った作例は、どれもブックの中に写せる（E455）
export const TOUR_EXAMPLES_CHECK: CatalogCheckDef = catalog =>
  examplesOf(catalog).flatMap(e =>
    e.def.usageTour === undefined || fitsBook(catalog, e)
      ? []
      : [problem("E455", { example: e.def.id, tour: e.def.usageTour })],
  )
