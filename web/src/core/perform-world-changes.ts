// 世界から選んだ宛先に行ったアクションの結果を、変わった物だけの形にする（書庫・ブック・ブックの外のページ）。木の決まりと名前の重なりを確かめ、無くなった物をアノテーションから外す

import { type Annotation, prune } from "./annotation"
import { allPagesOf } from "./book"
import { annotatableGone } from "./book-annotation"
import type { CoreCatalog } from "./core-catalog"
import type { ActionDef } from "./def/action"
import { type Naming, titleClashes } from "./entry-titles"
import type { Library, PageRow, TableChanges } from "./folders"
import { changesBetween, createdIn, noChanges, placedChanges, rowChanges, withChanges } from "./folders-changes"
import { inTrash, treeHolds } from "./folders-tree"
import { bornHiddenIn } from "./mediator"
import type { PageOutsideBook, performById } from "./perform"
import { brokenResult, refusedWith, titleTaken } from "./perform-refusals"
import type { PerformedIn, World } from "./perform-world"
import type { ItemPage } from "./placed"
import { REMOVED } from "./records"
import { deadReferences, newReferencesHold, unreadTargets } from "./references"
import type { Book } from "./schema/book"

// 書庫の変わりに、隠しページで生まれるタイプの新しいページを隠しページにして入れる関数（メディエーターの bornHiddenIn。世界 world に id が無かったページ）。
// アクション action の変わりと、フォローステップの変わりにかける。画面の履歴の置き直し（restores）は、段に記した hidden のまま入れるので、かけない
export type BornHidden = (changes: TableChanges) => TableChanges
export const bornOf =
  (catalog: CoreCatalog, world: World, action: ActionDef | undefined): BornHidden =>
  changes =>
    action?.restores === true ? changes : bornHiddenIn(catalog, world.pages, changes)

// 書庫を変えるアクション（書庫が対象か、ブックの外のバインダに行った、ブックが対象のアクション）の結果 done を、変わった物だけの形にする。
// 足したブックと無くなったブックの置き場所を書き、木の決まりと名前の重なりを確かめ、無くなったページと、ゴミ箱に入ったページ（ゴミ箱に入った物の中のページも）のアノテーションと、
// ブックのアノテーションを持てなくなったブック・バインダのアノテーションは消し、
// 変わったページでは、無くなった物をアノテーションのアンカーから外す（名前は naming で引く）。新しいページを隠しページで生まれさせるのは born（名前の重なりを見る前に）
export function changedLibrary(
  naming: Naming,
  world: World,
  done: ReturnType<typeof performById>,
  born: BornHidden,
): PerformedIn {
  if (!done.ok) return done
  const library: Library = { pages: world.pages, folders: world.folders }
  const made = rowChanges(library, done.next as Library)
  // 木の決まりを守っていた世界は、行った後も守る
  const changes = born(placedChanges(world, made))
  const after = withChanges(world, changes)
  if (!treeHolds(after))
    return refusedWith(
      "it would break the library's tree (such as a folder put into itself or into a book, or a system folder moved out of the library home)",
    )
  const clashes = titleClashes(after, naming)
  if (clashes.length > 0) return titleTaken(after, clashes, naming)
  const changed: Record<string, readonly Annotation[]> = {}
  for (const [p, list] of Object.entries(world.annotations)) {
    if (list.length === 0) continue
    const page = changes.pages[p]
    if (page === REMOVED || (inTrash(after.folders, p) && !inTrash(world.folders, p))) changed[p] = []
    else if (page !== undefined) {
      const was = world.pages[p]
      const kept = prune(list, was?.kind === "page" ? was : page, page)
      if (kept !== list) changed[p] = kept
    }
  }
  // ブックのアノテーションは、持てなくなったブック・バインダ（無くなった・ゴミ箱に入った・ブックの中へ入った）の物を消す
  const books = Object.fromEntries(
    annotatableGone(world.folders, after.folders, changes).flatMap(id =>
      (world.bookAnnotations?.(id) ?? []).length > 0 ? [[id, []]] : [],
    ),
  )
  return {
    ok: true,
    result: done.result,
    ...(noChanges(changes) ? {} : { changes }),
    ...(Object.keys(changed).length === 0 ? {} : { annotations: changed }),
    ...(Object.keys(books).length === 0 ? {} : { bookAnnotations: books }),
    ...(done.aiEditTickets ? { aiEditTickets: done.aiEditTickets } : {}),
    ...(done.payloads ? { payloads: done.payloads } : {}),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
  }
}

// 変わり changes が新しく足すページ・フォルダの id が、世界 world にもう在るか（行う前のブック before に無かった物を足すなら、その id は世界のどこにも無いこと。
// ページもフォルダも、ちょうど 1 つのフォルダに入り、id は世界の中で重ならない）
const collides = (world: Library, before: readonly Book[], changes: TableChanges): boolean =>
  createdIn(before, changes).some(id => id in world.pages || id in world.folders)

// ブックを変えるアクション id の結果 done を、変わった物だけの形にする（book は行う前のブック。残れなくなったほかのブックの参照エントリも外す）。
// ブックの id を変えていたら断り、変わったページでは無くなった物をアノテーションのアンカーから外し、無くなったページのアノテーションは消す（名前は naming で引く）
export function changedBook(
  naming: Naming,
  world: World,
  book: Book,
  id: string,
  done: ReturnType<typeof performById>,
  born: BornHidden,
): PerformedIn {
  if (!done.ok) return done
  const next = done.next as Book
  if (next.id !== book.id) return brokenResult(id, "the rule that a book keeps its id")
  if (next === book) return { ok: true, result: done.result }
  const own = changesBetween([book], [next])
  if (collides(world, [book], own))
    return brokenResult(id, "the rule that a new page or binder takes an id not in the library")
  const after = withChanges(world, own)
  const unread = unreadTargets(after, book, next)
  if (unread.length > 0) return { ok: false, reason: "needs-rows", books: unread }
  if (!newReferencesHold(after, book, next))
    return refusedWith(
      "a reference entry can point only at a book, binder or page in sight (not in the trash, not in this book, not in a backyard; a page not in a binder)",
    )
  // ページやバインダを消して・入れ替えて、ほかのブックの参照エントリが残れなくなったら、同じ書き込みで外す
  // （残れなくなるのはフォルダの並びが変わったときだけなので、ページの中身だけの変わりでは確かめない）
  const dead = Object.keys(own.folders).length === 0 ? {} : deadReferences(after)
  const changes = born(Object.keys(dead).length === 0 ? own : { ...own, folders: { ...own.folders, ...dead } })
  if (next.title !== book.title) {
    const clashes = titleClashes(after, naming)
    if (clashes.length > 0) return titleTaken(after, clashes, naming)
  }
  const { annotations } = world
  const now = new Map(allPagesOf(next).map(p => [p.id, p]))
  const changed: Record<string, readonly Annotation[]> = {}
  for (const was of allPagesOf(book)) {
    const list = annotations[was.id]
    if (!list || list.length === 0) continue
    const page = now.get(was.id)
    const kept = !page ? [] : page === was ? list : prune(list, was, page)
    if (kept !== list) changed[was.id] = kept
  }
  return {
    ok: true,
    result: done.result,
    ...(noChanges(changes) ? {} : { changes }),
    ...(Object.keys(changed).length === 0 ? {} : { annotations: changed }),
    ...(done.refreshRequest ? { refreshRequest: done.refreshRequest } : {}),
  }
}

// ブックの外のページを変えるアクションの結果 done を、変わった物だけの形にする（at は行う前の宛先）。
// 入っているバインダの中の紙と向きがそろわなくなるなら断り、名前を変えて同じフォルダの中の名前と重なるなら名前が重なる断りにする（名前は naming で引く）。
// 無くなった物は、そのページのアノテーションのアンカーから外す
export function changedPage(
  naming: Naming,
  world: World,
  at: PageOutsideBook,
  done: ReturnType<typeof performById>,
): PerformedIn {
  if (!done.ok) return done
  const next = done.next as ItemPage
  if (next === at.held) return { ok: true, result: done.result }
  const changes: TableChanges = { pages: { [next.id]: next as PageRow }, folders: {} }
  const binder = at.folders[0]?.folderRole === "binder" ? at.folders[0] : undefined
  const mates = (binder?.lineup ?? []).flatMap(r => {
    const row = r.id === next.id ? next : world.pages[r.id]
    return row?.kind === "page" ? [row] : []
  })
  if (mates.some(p => p.paper !== next.paper || p.orientation !== next.orientation))
    return refusedWith("the pages of a binder share one paper size and orientation; change them on the binder")
  if (next.title !== at.held.title) {
    const after = withChanges(world, changes)
    const clashes = titleClashes(after, naming)
    if (clashes.length > 0) return titleTaken(after, clashes, naming)
  }
  const list = world.annotations[next.id]
  const kept = list && list.length > 0 ? prune(list, at.held, next) : list
  return {
    ok: true,
    result: done.result,
    changes,
    ...(kept !== list && kept ? { annotations: { [next.id]: kept } } : {}),
  }
}
