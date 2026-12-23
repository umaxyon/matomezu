// 上書きの移動（entry-move-over）を AI が利用者に頼むときの、変わる所の答え: 動かす物の場所と、消える物（中の物の名前まで）と、一緒に起きる事。
// 消える物の中身の書き換えは見ず、名前・場所・中の物の増減だけを答える。
// AI に見せない所（ゴミ箱・バックヤード）の物を指したら断り、そこの物の名前は答えに入れない
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined, RecordRead } from "../../../core/def/action"
import { inBackyard, rowsWithin } from "../../../core/entries"
import { type Naming, titleOf } from "../../../core/entry-titles"
import { type AnyEntryRef, containedRefsOf, HOME_ID, type Library } from "../../../core/folders"
import { foldersOver, inTrash, systemFolderOf } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { kit } from "../kit"
import type { ProposableLibraryRead, ProposedChange, ProposedFollow, ProposedText } from "../mail/proposable"
import { clearsOutermostSettings, droppable, moveClashOf } from "./drop"
import { MOVES, moveDeclined, moveIntoCheck, notMovedIntoDeclined, overwriteDeclined } from "./entries"
import { holdsIrreversible } from "./irreversible"
import { carriedEntry, NEW_BINDER } from "./moves"

type MoveOver = { entry: string; into: string; replaces?: string }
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
  { entry, into, replaces }: MoveOver,
  { library, naming, keys }: ProposableLibraryRead,
): readonly (ProposedChange | ProposedFollow)[] | Declined {
  const { catalog } = naming
  const { folders } = library
  if (replaces === undefined)
    return {
      declined: "replaces: give the id of the entry that is replaced (when nothing is replaced, use entry-move)",
    }
  const why = moveIntoCheck(catalog, library, entry, into)
  if (why !== MOVES) return notMovedIntoDeclined(why, entry, into)
  if (inBackyard(folders, entry) || inBackyard(folders, into)) return moveDeclined("in-backyard", entry, into)
  const carried = carriedEntry(catalog, library, entry, into)
  if (!carried || carried === NEW_BINDER)
    return {
      declined: `moving ${idInText(entry)} into ${idInText(into)} makes a new binder and replaces nothing: use entry-move`,
    }
  const drop = { to: "folder" as const, into }
  const clash = moveClashOf(library, entry, drop, naming)
  if (!clash)
    return { declined: `nothing in ${idInText(into)} has the same title as ${idInText(carried.id)}: use entry-move` }
  if (clash.overwrite !== "ok") return overwriteDeclined(clash.overwrite, carried.id, into, replaces)
  if (clash.replaces !== replaces) return overwriteDeclined("changed", carried.id, into, replaces)
  if (!droppable(catalog, library, entry, drop))
    return { declined: `${idInText(entry)} cannot be moved into ${idInText(into)}` }

  const gone = { kind: carried.kind, id: replaces }
  const inside = rowsWithin(folders, replaces)
  const removed = new Set(carried.kind === "page" ? [replaces] : [...inside.pages, ...inside.folders])
  const from = foldersOver(folders, carried.id)[0]
  const contents = carried.kind === "page" ? [] : linesIn(library, replaces, naming)
  const title = nameOf(library, gone, naming)
  // 消える物を指す参照エントリを持つ、ほかのブック（AI に見せない所のブックは数えない）
  const referred = Object.values(folders).some(
    f =>
      f.folderRole === "book" &&
      !removed.has(f.id) &&
      !inTrash(folders, f.id) &&
      !inBackyard(folders, f.id) &&
      f.lineup.some(r => r.kind === "reference" && removed.has(r.of.id)),
  )
  const bound = boundSubjects(catalog).some(s =>
    Object.values((keys as Record<string, Record<string, Record<string, unknown>>>)[s.id] ?? {}).some(k =>
      removed.has(String(k[s.boundEntry as string])),
    ),
  )
  const follows = (message: string): ProposedFollow => ({ follows: { message } })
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
    ...(referred ? [follows(kit.message("References to it in other books are removed"))] : []),
    ...(bound ? [follows(kit.message("Records tied to it, such as favorites, are deleted"))] : []),
    ...(clearsOutermostSettings(library, entry, drop, naming)
      ? [follows(kit.message("Its print settings go back to the defaults"))]
      : []),
  ]
}
