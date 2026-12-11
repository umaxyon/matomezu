// 書庫の画面のドラッグ（フック）: 行（ツリーの行・中身の一覧のアイコン。data-library-row と、それを持つフォルダ data-holder を名乗る）を掴んで、
// 行の間（その位置へ）・フォルダの行の上（中へ）・ゴミ箱の行（ゴミ箱へ）に落とす。4px 動かしてから始め、落とせる先でだけ aim を持つ。
// 中をしまっているツリーの行の上で少し待つと、中を出す。ツリーや中身の一覧の上か下の端へ寄せると、その向きへスクロールする（edge-scroll.tsx）。Escape で取り消す。先に同じ名前の物が在れば、離したときに確かめる（asking）
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import type { CoreCatalog } from "../../../core/core-catalog"
import { HOME_ID, type Library, TRASH_ID } from "../../../core/folders"
import { useCommand } from "../../../ui/commands"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { useActions, useAllowed, useAllowedOn } from "../../../ui/view-hooks"
import { DRAG_START } from "../utils"
import { entriesIn } from "../utils/entries-in"
import {
  clearsOutermostSettings,
  type Drop,
  draggable,
  droppable,
  indexBefore,
  type MoveClash,
  moveClashOf,
} from "./drop"
import { libraryEdgeScroller } from "./edge-scroll"
import { LIBRARY_ENTRY_MOVE } from "./entry-commands"
import { ENTRY_MOVE } from "./entry-move"
import { ENTRY_TRASH } from "./entry-trash"
import { useReadNaming } from "./hooks"
import { LIBRARY_TREE_SCOPE } from "./keys"

const ROW = "[data-library-row]"
const NO_ENTRY = "-" // ドラッグしていない間に問う、無いエントリ
const UNFOLD_AFTER = 700 // 行の上で待つと中を出すまでの ms

// 落とす所: ツリーか中身の一覧か zone（キーの範囲の名前）の、行 row の、上（中へ）・前・後ろ
export interface Aim {
  zone: string
  row: string
  where: "into" | "before" | "after"
  drop: Drop
}
// ドラッグ中の様子: 掴んだ物と、落とす所（落とせる先の上に無ければ null）
export interface LibraryDrag {
  id: string
  aim: Aim | null
}
// 名前が重なって、確かめている移動
export interface AskingMove {
  entry: string
  into: string
  index: number | undefined
  clash: MoveClash
  clears: boolean // 動かすと、設定の項目の値が消える
}

// 設定の項目の値が消えるので、確かめている移動
export interface ClearingMove {
  entry: string
  to: Drop & { to: "folder" }
}

// ポインタの下の行 over と、そこへ entry を落とせるなら落とす所 aim
function aimAt(
  root: HTMLElement,
  catalog: CoreCatalog,
  library: Library,
  entry: string,
  x: number,
  y: number,
): { over: { zone: string; row: string } | null; aim: Aim | null } {
  const under = document.elementFromPoint(x, y)?.closest<HTMLElement>(ROW)
  const zone = under?.closest<HTMLElement>("[data-key-scope]")?.dataset.keyScope
  const { libraryRow: row, holder } = under?.dataset ?? {}
  if (!under || !root.contains(under) || !zone || !row || !holder) return { over: null, aim: null }
  // 参照エントリの行（data-reference）は、落とす所にしない（並べ替えはページタブでする）
  if (under.dataset.reference !== undefined) return { over: null, aim: null }
  const box = under.getBoundingClientRect()
  const along = zone === LIBRARY_TREE_SCOPE ? (y - box.top) / box.height : (x - box.left) / box.width
  const inside: Drop = row === TRASH_ID ? { to: "trash" } : { to: "folder", into: row }
  const enters = row !== entry && droppable(catalog, library, entry, inside)
  // 中へ入れられる行は、端の 1/4 ずつが前・後ろ。入れられない行は、半分ずつ。一番上の行（書庫ホーム・ゴミ箱）には、前も後ろも無い
  const edge = enters ? 0.25 : 0.5
  const where = holder === row ? "into" : along < edge ? "before" : along >= 1 - edge ? "after" : "into"
  const over = { zone, row }
  if (where === "into") return { over, aim: enters ? { zone, row, where, drop: inside } : null }
  const beside = entriesIn(library.folders, holder)
  const next = beside[beside.findIndex(r => r.id === row) + 1]?.id
  const index = indexBefore(catalog, library, holder, entry, where === "before" ? row : next)
  const drop: Drop = { to: "folder", into: holder, index }
  return { over, aim: droppable(catalog, library, entry, drop) ? { zone, row, where, drop } : null }
}

const sameAim = (a: Aim | null, b: Aim | null): boolean =>
  a === b || (a !== null && b !== null && a.zone === b.zone && a.row === b.row && a.where === b.where)

// root は書庫の画面の根の要素。unfold は、ツリーの行 id の中を出す（もう出していれば何もしない）
export function useLibraryDrag(root: RefObject<HTMLElement | null>, unfold: (id: string) => void) {
  const read = useReadState()
  const catalog = useCatalog().core
  const naming = useReadNaming()
  const move = useCommand(LIBRARY_ENTRY_MOVE.id).run
  const { withContentsOf } = useActions()
  const [drag, setDrag] = useState<LibraryDrag | null>(null)
  const [asking, setAsking] = useState<AskingMove | null>(null)
  // 始める前に、動かす・ゴミ箱に入れるアクションを行えるか聞く（どちらも行えなければ、始めない）。落とす所ごとに、その引数で行えるか（ロックなど）も聞き、行えない所は落とす所にしない
  const movable = useAllowed(ENTRY_MOVE.id).ok
  const trashable = useAllowed(ENTRY_TRASH.id).ok
  const to = drag?.aim?.drop
  const entry = drag?.id ?? NO_ENTRY
  const moves = useAllowedOn(ENTRY_MOVE.id, {
    entry,
    into: to?.to === "folder" ? to.into : HOME_ID,
    index: to?.to === "folder" ? to.index : undefined,
  }).ok
  const trashes = useAllowedOn(ENTRY_TRASH.id, { entry }).ok
  const allowed = to !== undefined && (to.to === "trash" ? trashable && trashes : movable && moves)
  const live = useRef({ unfold, move, starts: movable || trashable, allowed })
  live.current = { unfold, move, starts: movable || trashable, allowed }
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const [clearing, setClearing] = useState<ClearingMove | null>(null)
  // 離した時点の書庫で、名前の重なりと、設定の項目の値が消えるかを読み直す。どちらかが在れば確かめる（両方なら、名前の重なりの確かめに値が消える事も出す）。
  // 値はページとバインダの中身に在るので、動かすのがページかバインダなら、その中身を持ってから読む（ブックとフォルダは、ブックやバインダの中へ入らない）
  const drop = (entry: string, to: Drop) => {
    if (to.to !== "folder") return live.current.move({ entry, to })
    const decide = () => {
      const clash = moveClashOf(read(), entry, to, naming())
      const clears = clearsOutermostSettings(read(), entry, to, naming())
      if (clash) setAsking({ entry, into: to.into, index: to.index, clash, clears })
      else if (clears) setClearing({ entry, to })
      else live.current.move({ entry, to })
    }
    const row = read().folders[entry]
    if (row === undefined || row.folderRole === "binder") withContentsOf([entry], decide)
    else decide()
  }

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const el = root.current
    const id = e.target instanceof Element ? e.target.closest<HTMLElement>(ROW)?.dataset.libraryRow : undefined
    if (!el || e.button !== 0 || !id || !live.current.starts || !draggable(read().folders, id)) return
    stop.current?.()
    const from = { x: e.clientX, y: e.clientY }
    let dragging = false
    let aim: Aim | null = null
    const edge = libraryEdgeScroller(el)
    let waiting: { row: string; timer: ReturnType<typeof setTimeout> } | null = null
    const wait = (row: string | null) => {
      if (waiting?.row === row) return
      if (waiting) clearTimeout(waiting.timer)
      waiting = row === null ? null : { row, timer: setTimeout(() => live.current.unfold(row), UNFOLD_AFTER) }
    }
    // ポインタの所 x, y で、落とす所を決め直す（スクロールして下の行が変わったときも）
    const follow = (x: number, y: number) => {
      const at = aimAt(el, catalog, read(), id, x, y)
      wait(at.over?.zone === LIBRARY_TREE_SCOPE && at.over.row !== id ? at.over.row : null)
      if (dragging && sameAim(aim, at.aim)) return
      dragging = true
      aim = at.aim
      setDrag({ id, aim })
    }
    const onMove = (m: globalThis.PointerEvent) => {
      if (!dragging && Math.hypot(m.clientX - from.x, m.clientY - from.y) < DRAG_START) return
      const { clientX: x, clientY: y } = m
      follow(x, y)
      edge.follow(x, y, () => follow(x, y))
    }
    // ドラッグのあとの click は、選ぶ・開く操作にしない
    const swallow = (c: MouseEvent) => {
      c.stopPropagation()
      c.preventDefault()
    }
    const end = () => {
      wait(null)
      edge.stop()
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", end)
      window.removeEventListener("keydown", onKey, true)
      stop.current = null
      if (!dragging) return
      setDrag(null)
      window.addEventListener("click", swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener("click", swallow, true))
    }
    const onUp = () => {
      const to = dragging && live.current.allowed ? aim : null
      end()
      if (to) drop(id, to.drop)
    }
    const onKey = (k: KeyboardEvent) => {
      if (k.key !== "Escape" || !dragging) return
      k.stopPropagation()
      end()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", end)
    window.addEventListener("keydown", onKey, true)
    stop.current = end
  }

  const shown = drag && !allowed && drag.aim ? { id: drag.id, aim: null } : drag
  // 設定の項目の値が消える移動の確かめに答えた（go なら動かす）
  const cleared = (go: boolean) => {
    const moving = clearing
    setClearing(null)
    if (go && moving) live.current.move(moving)
  }
  return { drag: shown, asking, clearing, onPointerDown, answered: () => setAsking(null), cleared }
}
