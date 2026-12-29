// 描くページから読む物を引くフック: ブック・ページ・アイテムと、それに下書きを重ねた物。id で名指したブックと、形が描くのに使うほかのページもここで読む
import { useEffect, useMemo } from "react"
import { withSettings } from "../core/book"
import type { ItemId } from "../core/catalog"
import type { ShapeData } from "../core/def/item"
import { pageIn } from "../core/folders"
import { binderBackgroundIdOf } from "../core/folders-tree"
import { openablePage, openablePageMeta } from "../core/library"
import { findShape, type ItemPage, NO_ITEM, type PlacedOf, slideOf } from "../core/placed"
import type { BinderEntry, Book } from "../core/schema/book"
import type { Page } from "../core/schema/page"
import { pageWithDraft } from "../core/shown-draft"
import { editingDraftOf, NO_EDITING_DRAFT, NO_PAGE } from "../core/stage"
import { usedPageIds, usedPagesOf } from "../core/used-pages"
import { stageIn } from "../core/window"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../store/commands/def"
import { NO_DIALOG_PREVIEW } from "../store/dialogs"
import { useActions } from "./perform-hooks"
import { bookOf, openedOf, openedPageIn, outsideBinderOf, pageOf, useScope } from "./scope"
import { useCatalog, useMatomezuState } from "./store-context"

// 描くページのブック（開いている物がブックでなければ NO_BOOK）
export function useBook(): Book | typeof NO_BOOK {
  const scope = useScope()
  return useMatomezuState(s => bookOf(s, scope) ?? NO_BOOK)
}

// 書庫の id のブック（無いブック・ゴミ箱のブックなら NO_BOOK）。開いていないブックの中身を読むのに使う
export function useBookById(id: string): Book | typeof NO_BOOK {
  return useMatomezuState(s => s.books[id] ?? NO_BOOK)
}

// 描くページのステージエントリが、ブックの外のバインダなら、そのバインダ（中のページごと。ブックやブックの外のページを開いている・何も開いていなければ NO_OUTSIDE_BINDER）
export function useOutsideBinder(): BinderEntry | typeof NO_OUTSIDE_BINDER {
  const scope = useScope()
  return useMatomezuState(s => outsideBinderOf(s, scope) ?? NO_OUTSIDE_BINDER)
}

// 描くページ（ページを持たないブック・ページを開いていなければ NO_PAGE）
export function usePage(): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  return useMatomezuState(s => pageOf(s, scope) ?? NO_PAGE)
}

// 描くページのステージが開いている物の中の、id のページ（開いている物に無いページ・何も開いていなければ NO_PAGE）
export function usePageById(id: string): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  return useMatomezuState(s => openedPageIn(s, scope, id) ?? NO_PAGE)
}

// 置いた形 shape が描くのに使うほかのページ id（定義の drawsFrom が答えた物だけ。ほかの id・書庫に無い・届いていなければ NO_PAGE）。
// 描いている間は、そのページを入れているステージエントリの中身を持つ。書庫に無い渡されたページ（GivenPageScope）の中では、渡された読み口から引く
export function useUsedPage(shape: ShapeData, id: string): Page | typeof NO_PAGE {
  const catalog = useCatalog().core
  const scope = useScope()
  // 書庫に無い渡されたページ（作例など）は、渡された読み口から引き、ストアを引かない
  const given = scope.page?.from === "given" ? scope.page.look : null
  const page = useMatomezuState(s =>
    usedPagesOf(catalog, shape, given ?? (p => openablePage(s, p)?.page ?? NO_PAGE)).page(id),
  )
  const used = given === null && usedPageIds(catalog, shape).has(id)
  const entry = useMatomezuState(s => (used ? (openablePageMeta(s, id)?.outermost.id ?? null) : null))
  const { holdContents } = useActions()
  useEffect(() => (entry ? holdContents([entry]) : undefined), [entry, holdContents])
  return page
}

// 描くページのステージが開いている物の中の、ページ page のアイテム item（どの深さの子の形も、ページの slide の形も。無いか、id が Id のアイテムでなければ NO_ITEM）。
// id には、同じダイアログで編集する何種類かのアイテムの id の並びも渡せる（並びのどれかのアイテムでなければ NO_ITEM）
export function useItem<Id extends ItemId>(
  page: string,
  item: string,
  id?: Id | readonly Id[],
): PlacedOf<Id> | typeof NO_ITEM {
  const scope = useScope()
  return useMatomezuState(s => {
    const p = openedPageIn(s, scope, page)
    // ページのアイテムか、どの深さの子の形か、ページの slide の形
    const shape = p ? findShape(p, item) : NO_ITEM
    const found =
      p &&
      (p.items?.find(i => i.id === item) ??
        (shape === NO_ITEM ? undefined : shape.shape) ??
        slideOf(p).find(s => s.id === item))
    const wanted = id === undefined || (typeof id === "string" ? [id] : id).some(i => i === found?.item)
    return found && wanted ? (found as unknown as PlacedOf<Id>) : NO_ITEM
  })
}

// 描くページのブックに、ダイアログの下書き（ブックの設定の項目の、まだ確定していない値）を重ねたブック。プレゼンテーションが描くのに使う（開いている物がブックでなければ NO_BOOK）
export function useShownBook(): Book | typeof NO_BOOK {
  const book = useBook()
  const preview = useMatomezuState(s => s.dialog?.preview ?? NO_DIALOG_PREVIEW)
  return useMemo(() => {
    if (
      book === NO_BOOK ||
      preview === NO_DIALOG_PREVIEW ||
      preview.outermost !== book.id ||
      preview.item !== undefined ||
      preview.page !== undefined
    )
      return book
    return withSettings(book, preview.props)
  }, [book, preview])
}

// 描くページに、下書き（まだ確定していない値）を重ねたページ: ダイアログの下書き（アイテムの項目と中身、ページの設定の項目）と、
// 描くステージのその場の編集の下書きを、この順に重ねる（core/shown-draft.ts の pageWithDraft）。
// ページの設定の項目の下書きは、ページを名指した下書きならそのページにだけ、ページを名指さない下書き（ブックのページをまとめて変えるダイアログ）なら、そのブックのどのページにも重ねる。
// プレゼンテーションが描くのに使う（ページを開いていなければ NO_PAGE）
export function useShownPage(): ItemPage | typeof NO_PAGE {
  const page = usePage()
  const scope = useScope()
  const outermost = useMatomezuState(s => openedOf(s, scope)?.outermost)
  const preview = useMatomezuState(s => s.dialog?.preview ?? NO_DIALOG_PREVIEW)
  const editing = useMatomezuState(s => {
    const st = scope.page?.from === "stage" ? stageIn(s.window, scope.page.stage) : undefined
    return st ? editingDraftOf(st) : NO_EDITING_DRAFT
  })
  return useMemo(() => {
    if (page === NO_PAGE) return page
    const drafted =
      preview !== NO_DIALOG_PREVIEW && preview.outermost === outermost ? pageWithDraft(page, preview) : page
    return editing === NO_EDITING_DRAFT ? drafted : pageWithDraft(drafted, editing)
  }, [page, outermost, preview, editing])
}

// ページ page を入れているバインダのバインダ背景のページ（バインダ背景を持たない・page が NO_PAGE なら NO_PAGE）。
// その場の編集の下書きは、描く所のステージがバインダ背景を直している間だけ重ねる
export function useBinderBackgroundPage(page: string): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  const background = useMatomezuState(s => {
    const id = page === NO_PAGE ? undefined : binderBackgroundIdOf(s.folders, page)
    return (id !== undefined && pageIn(s.pages, id)) || NO_PAGE
  })
  const editing = useMatomezuState(s => {
    const st = scope.page?.from === "stage" ? stageIn(s.window, scope.page.stage) : undefined
    return st?.edits === "binder-background" ? editingDraftOf(st) : NO_EDITING_DRAFT
  })
  return useMemo(
    () => (background === NO_PAGE || editing === NO_EDITING_DRAFT ? background : pageWithDraft(background, editing)),
    [background, editing],
  )
}
