// ブックの並びのエントリ 1 つの見た目（アイコンと名前）と、押したときに開くコマンドと、今開いているか。ページのタブと、フッタ行の右クリックのメニュー（footer-row-context）が使う

import type { ReactNode } from "react"
import type { Library } from "../../../core/folders"
import type { Book, LineupEntry } from "../../../core/schema/book"
import {
  binderOf,
  NO_REFERENCE,
  type NOTHING_OPENED,
  type Opened,
  openedReference,
  shownPageId,
} from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { BINDER_OPEN, PAGE_OPEN, REFERENCE_OPEN } from "../pages"
import { FileIcon } from "../pages/FileIcon"
import { pageTypeIconOf } from "../pages/page-type-icon"
import { ReferenceIcon } from "../pages/ReferenceIcon"
import { referenceLook } from "../utils/reference-look"

// エントリ 1 つのタイプと名前（ページはそのタイプ、バインダは入れるページのタイプ。参照エントリは指す先の物。指す先の行が無ければ null）
function shownOf(e: LineupEntry, { pages, folders }: Library): ReturnType<typeof referenceLook> {
  if (e.kind === "page") return { kind: e.kind, type: e.type, title: e.title }
  if (e.kind === "binder") return { kind: e.kind, type: e.pageType, title: e.title }
  return referenceLook({ pages, folders }, e)
}

// エントリの見た目を出す関数: タイプのアイコン（参照エントリは参照の印を重ねる）と名前（指す先が無ければ「No Data」）
export function useEntryLook(): (e: LineupEntry) => { icon: ReactNode; title: string } {
  const pages = useMatomezuState(s => s.pages)
  const folders = useMatomezuState(s => s.folders)
  const { pageTypeIcons, binderTypeIcons } = useUiCatalog()
  const t = useMessages(kit)
  return e => {
    const look = shownOf(e, { pages, folders })
    const binderIcon = look?.kind === "binder" ? binderTypeIcons.get(look.type) : undefined
    const icon = binderIcon ?? (look ? pageTypeIconOf({ pageTypeIcons }, look.type) : <FileIcon />)
    return { icon: e.kind === "reference" ? <ReferenceIcon icon={icon} /> : icon, title: look?.title ?? t("No Data") }
  }
}

// エントリを押したときに呼ぶコマンドと引数: ページは page-open、バインダは binder-open、参照エントリは reference-open
export function openOf(
  e: LineupEntry,
):
  | { command: typeof PAGE_OPEN.id; args: string }
  | { command: typeof BINDER_OPEN.id; args: string }
  | { command: typeof REFERENCE_OPEN.id; args: { reference: string } } {
  if (e.kind === "page") return { command: PAGE_OPEN.id, args: e.id }
  if (e.kind === "binder") return { command: BINDER_OPEN.id, args: e.id }
  return { command: REFERENCE_OPEN.id, args: { reference: e.id } }
}

// 今開いているエントリか（ページタブの選ばれたタブと同じ物）
export function chosenIn(book: Book, opened: Opened | typeof NOTHING_OPENED): (e: LineupEntry) => boolean {
  const binder = binderOf(book, opened)
  const ref = openedReference(opened)
  const reference = ref === NO_REFERENCE ? NO_REFERENCE : ref.reference
  const shown = shownPageId(opened)
  return e => (e.kind === "page" ? e.id === shown : e.kind === "binder" ? e.id === binder : e.id === reference)
}
