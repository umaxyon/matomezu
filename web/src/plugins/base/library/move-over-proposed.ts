// 上書きの移動（entry-move-over）を AI が利用者に頼むときの、変わる所の答え: 動かす物の場所と、消える物（中の物の名前まで）と、一緒に起きる事。
// 消える物の中身の書き換えは見ず、名前・場所・中の物の増減だけを答える。
// AI に見せない所（ゴミ箱・バックヤード）の物を指したら断り、そこの物の名前は答えに入れない
import { outsideHolds } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined, RecordRead } from "../../../core/def/action"
import { inBackyard } from "../../../core/entries"
import { type Naming, titleOf } from "../../../core/entry-titles"
import { type AnyEntryRef, containedRefsOf, type Folder, HOME_ID, type Library } from "../../../core/folders"
import { foldersOver, inTrash, systemFolderOf, treeHolds } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { deadReferences } from "../../../core/references"
import { kit } from "../kit"
import type { ProposableRead, ProposedChange, ProposedFollow, ProposedText } from "../mail/proposable"
import { losesOutermostSettings } from "./drop"
import { moveDeclined, sameTitled } from "./entries"
import { holdsIrreversible } from "./irreversible"
import { type MoveOver, movedOver } from "./move-over"
import { carriedEntry, NEW_BINDER } from "./moves"

type Word = Extract<ProposedText, { text: string } | { message: string }>

const DELETED = {
  book: kit.message("Deleted book"),
  folder: kit.message("Deleted folder"),
  binder: kit.message("Deleted binder"),
  page: kit.message("Deleted page"),
}

// 書庫のエントリに結び付くレコードの種類の全部の、索引キー（どのエントリが消えるかは書庫を読むまで決まらないので、種類ごと読む）
export const boundReads = (catalog: CoreCatalog): readonly RecordRead[] =>
  boundSubjects(catalog).map(s => ({ subject: s.id, where: [], keysOnly: true }) as unknown as RecordRead)
const boundSubjects = (catalog: CoreCatalog) => [...catalog.subjects.values()].filter(s => s.boundEntry !== undefined)

// エントリ ref の名前（システムフォルダは、利用者の言語で出す文言の鍵。名前の無い物は id）
function nameOf(library: Library, ref: Pick<AnyEntryRef, "kind" | "id">, naming: Naming): Word {
  const mark = ref.kind === "page" ? undefined : systemFolderOf(library.folders[ref.id])
  const def = mark === undefined ? undefined : naming.catalog.systemFolders.get(mark)
  return def ? { message: def.title } : { text: titleOf(library, ref.kind, ref.id, naming) ?? idInText(ref.id) }
}

// フォルダ folder の、書庫ホームから下への道
function pathOf(library: Library, folder: string, naming: Naming): ProposedText {
  const at = library.folders[folder]
  const over = [...(at ? [at] : []), ...foldersOver(library.folders, folder)].reverse()
  return {
    list: over.map(f =>
      f.id === HOME_ID
        ? { message: kit.message("Library") }
        : nameOf(library, { kind: f.folderRole as AnyEntryRef["kind"], id: f.id }, naming),
    ),
  }
}

// エントリ entry の中の物の名前を、段ごとに字下げして 1 行ずつ
function linesIn(library: Library, entry: string, naming: Naming, depth = 0): string[] {
  const folder = library.folders[entry]
  return (folder ? containedRefsOf(folder) : []).flatMap(r => {
    if (r.kind === "reference") return []
    // 隠しページは、読む書庫に行が無い
    if (r.kind === "page" && !library.pages[r.id]) return []
    const name = titleOf(library, r.kind, r.id, naming) ?? idInText(r.id)
    return [`${"　".repeat(depth)}${name}`, ...(r.kind === "page" ? [] : linesIn(library, r.id, naming, depth + 1))]
  })
}

export function moveOverProposed(
  args: MoveOver,
  { library, naming, keys }: ProposableRead,
): readonly (ProposedChange | ProposedFollow)[] | Declined {
  const { catalog } = naming
  const { folders } = library
  const { entry, into, replaces } = args
  if (replaces === undefined)
    return {
      declined: "replaces: give the id of the entry that is replaced (when nothing is replaced, use entry-move)",
    }
  // AI に見せない所の物は、名前を断りの文に出さないよう、計算の前に断る
  if (inBackyard(folders, entry) || inBackyard(folders, into)) return moveDeclined("in-backyard", entry, into)
  if (inTrash(folders, entry) || inTrash(folders, into)) return moveDeclined("in-trash", entry, into)
  const goes = carriedEntry(catalog, library, entry, into)
  if (goes && goes !== NEW_BINDER && !sameTitled(library, goes.kind, goes.id, into, naming))
    return { declined: `nothing in ${idInText(into)} has the same title as ${idInText(goes.id)}: use entry-move` }
  const done = movedOver(library, args, naming, () => "")
  if ("declined" in done) return done
  const { next, carried, cleared } = done
  if (!treeHolds(next) || !outsideHolds(catalog, library, next))
    return { declined: `${idInText(entry)} cannot be moved into ${idInText(into)}` }

  // 上書きの前後の書庫を比べて、一緒に起きる事を出す
  const removed = new Set(
    [...Object.keys(library.pages), ...Object.keys(folders)].filter(id => !(id in next.pages) && !(id in next.folders)),
  )
  const emptied = Object.values(cleared.folders).filter(f => !next.folders[f.id])
  const cut = referencesCut(library, next)
  const bound = boundSubjects(catalog).some(s =>
    Object.values((keys as Record<string, Record<string, Record<string, unknown>>>)[s.id] ?? {}).some(k =>
      removed.has(String(k[s.boundEntry as string])),
    ),
  )
  const from = foldersOver(folders, carried.id)[0]
  const contents = carried.kind === "page" ? [] : linesIn(library, replaces, naming)
  const title = nameOf(library, { kind: carried.kind, id: replaces }, naming)
  const follows = (message: string, params?: Readonly<Record<string, string>>): ProposedFollow => ({
    follows: params ? { message, params } : { message },
  })
  return [
    {
      where: [nameOf(library, carried, naming), { message: kit.message("Location") }],
      before: from ? pathOf(library, from.id, naming) : { text: "" },
      after: pathOf(library, into, naming),
    },
    {
      where: [{ message: DELETED[carried.kind] }],
      before:
        contents.length > 0 && "text" in title
          ? { text: [title.text, ...contents.map(c => `　${c}`)].join("\n") }
          : title,
      after: { text: "" },
    },
    follows(
      holdsIrreversible(catalog, library, replaces)
        ? kit.message("Deletes pages that undo cannot bring back")
        : kit.message("It does not go to the trash (undo in the library brings it back)"),
    ),
    follows(kit.message("Notes and marks on what is deleted do not come back with undo")),
    ...emptied.map(f =>
      follows(kit.message("The binder {name} it leaves empty is deleted too"), {
        name: titleOf(library, "binder", f.id, naming) ?? idInText(f.id),
      }),
    ),
    ...(cut.some(id => removed.has(id)) ? [follows(kit.message("References to it in other books are removed"))] : []),
    ...(cut.some(id => !removed.has(id))
      ? [follows(kit.message("References in other books to what is moved are removed"))]
      : []),
    ...(bound ? [follows(kit.message("Records tied to it, such as favorites, are deleted"))] : []),
    ...(losesOutermostSettings(catalog, cleared, next)
      ? [follows(kit.message("Its print settings go back to the defaults"))]
      : []),
  ]
}

// 書庫が library から next に変わると外れる参照エントリの、指す先の id（AI に見せない所のブックと、消えるブックの物は除く）
function referencesCut(library: Library, next: Library): readonly string[] {
  const refsOf = (f: Folder | undefined) =>
    f?.folderRole === "book" ? f.lineup.flatMap(r => (r.kind === "reference" ? [r] : [])) : []
  return Object.entries(deadReferences(next)).flatMap(([id, left]) => {
    if (inTrash(next.folders, id) || inBackyard(next.folders, id)) return []
    const kept = new Set(refsOf(left).map(r => r.id))
    return refsOf(library.folders[id]).flatMap(r => (kept.has(r.id) ? [] : [r.of.id]))
  })
}
