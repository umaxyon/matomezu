// 書庫の、隠しページを無い物にした形: 書庫が対象のアクションの run と行う前の問い、認可ステップの守らせること、フォローステップに渡す入口と、
// run が返した書庫に隠しページを戻し入れる所（ブックが対象のアクションの lineupWithoutHiddenOf・withHiddenPagesBack と同じ考え方を、ページとフォルダの表で行う）。
// 並べて見せる書庫の画面とプラグインが読む状態（store/without-hidden.ts）も、同じ形（libraryWithoutHiddenOf）を読む

import { hiddenPutBack } from "./book"
import { type Folder, type Folders, isHiddenPage, type Library, type Pages } from "./folders"
import { atOutsideBinderPlace, isHiddenEntry } from "./folders-tree"

// 書庫 library で隠して無い物にした物の id（isHiddenEntry。隠しページと、中が隠しページだけのブックの外のバインダ）
function hiddenIdsOf(library: Library): ReadonlySet<string> {
  const pages = Object.keys(library.pages).filter(id => isHiddenPage(library.pages[id]))
  if (pages.length === 0) return NO_IDS
  const binders = Object.keys(library.folders).filter(id => isHiddenEntry(library, id))
  return new Set([...pages, ...binders])
}
const NO_IDS: ReadonlySet<string> = new Set()

// 書庫 library から、ids の物（ページの行・フォルダの行と、フォルダの並びのそれを指すエントリ）を除いた書庫（除く物が無ければ library のまま）
function withoutIds(library: Library, ids: ReadonlySet<string>): Library {
  if (ids.size === 0) return library
  const pages: Record<string, Pages[string]> = {}
  for (const [id, row] of Object.entries(library.pages)) if (!ids.has(id)) pages[id] = row
  const folders: Record<string, Folders[string]> = {}
  for (const [id, row] of Object.entries(library.folders)) {
    if (ids.has(id)) continue
    const lineup = (row.lineup as readonly { readonly id: string }[]).filter(e => !ids.has(e.id))
    folders[id] = (lineup.length === row.lineup.length ? row : { ...row, lineup }) as Folder
  }
  return { pages, folders }
}

// 書庫 library の、隠しページを無い物にした形（隠しページの行と、中が隠しページだけのブックの外のバインダの行と、それらを指す並びのエントリを除く。
// 隠しページが無ければ library のまま。同じページとフォルダの表には同じ値）。書庫が対象のアクションの run と行う前の問い、並べて見せる書庫の画面とプラグインが読む状態は、これを読む
// （素の書庫を受けるアクションは takesWholeLibrary）
const keptWithout = new WeakMap<Pages, WeakMap<Folders, Library>>()
export function libraryWithoutHiddenOf(library: Library): Library {
  const kept = keptWithout.get(library.pages) ?? new WeakMap<Folders, Library>()
  keptWithout.set(library.pages, kept)
  const hit = kept.get(library.folders)
  if (hit) return hit
  const without = withoutIds(library, hiddenIdsOf(library))
  kept.set(library.folders, without)
  return without
}

// withHiddenRowsBack の断り: run が返した書庫が、隠した物の id（taken）を、行か並びのエントリに持つ（隠した物と同じ id の物を置いた）
export type HiddenIdTaken = { taken: string }

// 書庫 whole の libraryWithoutHiddenOf を run に渡し、返ったのが next のとき、隠した物を戻し入れた書庫。
// 隠した物は、元の並びで入っていたフォルダの行（ブック・バインダ・フォルダ・書庫ホーム・ゴミ箱。id で見る）に、元の並びで前に在った物のうち残る一番近い物の後ろへ戻る（hiddenPutBack）。
// 入れていた行が next に無ければ（消えた）、中の隠した物も戻さない（行も消える）。入れていた行が動いていれば、一緒に付いていく。
// ただし、隠しページを入れたブックの外のバインダが、見える物を全部よそへ動かされて消えたなら（見える物が next に残る。利用者は消していない）、
// 隠しページだけのバインダとして元の所に残す（emptiedBinders。隠しページの中身は消さない）。
// next が渡した物のままなら whole を返す。next が隠した物と同じ id の行か並びのエントリを持てば、その断り
export function withHiddenRowsBack(whole: Library, next: Library): Library | HiddenIdTaken {
  const shown = libraryWithoutHiddenOf(whole)
  if (next === shown || shown === whole) return next === shown ? whole : next
  const hiddenIds = hiddenIdsOf(whole)
  const taken =
    [...hiddenIds].find(id => id in next.pages || id in next.folders) ??
    Object.values(next.folders)
      .flatMap(f => (f.lineup as readonly { readonly id: string }[]).map(e => e.id))
      .find(id => hiddenIds.has(id))
  if (taken !== undefined) return { taken }
  const emptied = emptiedBinders(whole, next, hiddenIds)
  const hidden = emptied.size === 0 ? hiddenIds : new Set([...hiddenIds, ...emptied])
  const isHidden = (e: { readonly id: string }) => hidden.has(e.id)
  const folders: Record<string, Folders[string]> = {}
  for (const [id, row] of Object.entries(next.folders)) {
    const was = whole.folders[id]
    if (!was || row === shown.folders[id]) {
      folders[id] = was ?? row
      continue
    }
    const lineup = hiddenPutBack<{ readonly id: string }>(was.lineup, row.lineup, isHidden, NO_IDS)
    folders[id] = (lineup === row.lineup ? row : { ...row, lineup }) as Folder
  }
  // 戻した物の行（隠しページと、中が隠しページだけのバインダと、その中のページ。残したバインダは、隠しページだけを入れる）
  const pages: Record<string, Pages[string]> = { ...next.pages }
  const restore = (id: string) => {
    const page = whole.pages[id]
    if (page) pages[id] = page
    const binder = whole.folders[id]
    if (!binder) return
    const lineup = emptied.has(id)
      ? (binder.lineup as readonly { readonly id: string }[]).filter(e => hiddenIds.has(e.id))
      : (binder.lineup as readonly { readonly id: string }[])
    folders[id] = (lineup === binder.lineup ? binder : { ...binder, lineup }) as Folder
    for (const e of lineup) restore(e.id)
  }
  for (const row of Object.values(folders))
    for (const e of row.lineup as readonly { readonly id: string }[])
      if (hidden.has(e.id) && !(e.id in folders)) restore(e.id)
  const sameFolders =
    Object.keys(folders).length === Object.keys(whole.folders).length &&
    Object.entries(folders).every(([id, row]) => whole.folders[id] === row)
  const samePages =
    Object.keys(pages).length === Object.keys(whole.pages).length &&
    Object.entries(pages).every(([id, row]) => whole.pages[id] === row)
  return { pages: samePages ? whole.pages : pages, folders: sameFolders ? whole.folders : folders }
}

// 書庫 whole から next へ、見える物を全部よそへ動かされて消えたブックの外のバインダの id: whole で隠しページ（hidden）を入れていて、隠して無い物でなく、
// next に行が無く、見える物（隠しページでない並びのエントリ）が全部 next に行を持つ物。見える物も消えていれば、利用者がバインダを消したので入らない
function emptiedBinders(whole: Library, next: Library, hidden: ReadonlySet<string>): ReadonlySet<string> {
  const ids = Object.entries(whole.folders).flatMap(([id, row]) => {
    if (row.folderRole !== "binder" || id in next.folders || hidden.has(id)) return []
    const lineup = row.lineup as readonly { readonly id: string }[]
    if (!lineup.some(e => hidden.has(e.id)) || !atOutsideBinderPlace(whole.folders, id)) return []
    return lineup.every(e => hidden.has(e.id) || e.id in next.pages || e.id in next.folders) ? [id] : []
  })
  return ids.length === 0 ? NO_IDS : new Set(ids)
}

// 書庫が was から now に変わるときに、隠して無い物でなくなった物の id（隠しページを戻した物と、中が隠しページだけでなくなったバインダ）
export function hiddenNoLongerIn(was: Library, now: Library): ReadonlySet<string> {
  const before = hiddenIdsOf(was)
  if (before.size === 0) return NO_IDS
  const after = hiddenIdsOf(now)
  return new Set([...before].filter(id => !after.has(id)))
}

// 書庫が was から now に変わるときの、隠しページを無い物にした前と後（どちらかで隠した物は、前と後のどちらからも除く。隠す・戻すのは、無い物の変わりなので見せない）。
// 認可ステップの守らせること（keeps）と、ブック・ページを見るフォローステップには、これを渡す。
// 前と後で同じ値のフォルダの行は、後でも前と同じ値にする（変わっていないブックを、変わった物として確かめない）
export function shownBetween(was: Library, now: Library): [Library, Library] {
  const before = hiddenIdsOf(was)
  const after = hiddenIdsOf(now)
  const ids = after.size === 0 ? before : before.size === 0 ? after : new Set([...before, ...after])
  const shownWas = withoutIds(was, ids)
  const shownNow = withoutIds(now, ids)
  if (shownNow === now) return [shownWas, shownNow]
  const folders: Record<string, Folders[string]> = {}
  for (const [id, row] of Object.entries(shownNow.folders))
    folders[id] = now.folders[id] === was.folders[id] ? (shownWas.folders[id] ?? row) : row
  return [shownWas, { pages: shownNow.pages, folders }]
}
