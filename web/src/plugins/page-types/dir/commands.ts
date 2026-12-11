// ディレクトリ構成図のコマンド: フォルダを開け閉めする（▸・▾ が呼ぶ。鉛筆でもハンドでも。編集のロックなどでアクションが止められていれば押せない）と、鉛筆の間のコマンド。
// 鉛筆の間は、↑・↓ で選ぶ行を替え、← で開いたフォルダを閉じ（ほかは親のフォルダを選び）、→ で閉じたフォルダを開き、Home で根を選び、Enter と F2 で選んでいる行の名前をその場で書き始める。
// d と f で、すぐ下に兄弟のフォルダとファイルを足し（根では根の中の末尾に）、その場で名前を書き始める。
// 選んでいる行の＋が、フォルダとファイルを足す（フォルダの行は中の末尾に。閉じていれば開く。ファイルの行はすぐ下に）。
// 行の右クリックのメニューで、ノードの設定のダイアログを開き、フォルダの直下を名前で並べ（昇順・降順）、消す（Delete・Backspace でも。根は消せない。消したら、すぐ上の行を選ぶ）。
// フォルダを選んで Tab を押すと、中に足す種類を選び始める（その場の編集の名前 KIND_PICK。選ぶ枠はビューが出す）。キーはディレクトリ構成図のプレゼンテーションの範囲

import type { CommandContext } from "../../../plugin-api"
import { NOT_EDITING } from "../../../plugin-api"
import { hasOpenedPage, refusalMessage, whenPerformed } from "../../base"
import { FOLDER_CLOSE, FOLDER_SORT, NODE_ADD, NODE_REMOVE, NODE_UPDATE } from "./actions"
import { DIR_KEY_SCOPE, NODE_SETTINGS_DIALOG } from "./dir"
import { type AddAt, addAfter, addInto, afterRemove, nodeOf, type Order, parentOf, rowFrom, selectedIn } from "./edit"
import { kit } from "./kit"
import { dirRootOf, type Kind } from "./node"
import { PENCIL_TOOL } from "./tools"

// 断られたわけを知らせるトースト（認可ステップが止めたのでなければ、断られるのは紙に入らないとき）
export const fitRefusal = (catalog: CommandContext["catalog"], done: Parameters<typeof refusalMessage>[1]) =>
  ({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) }) as const

// 開いているページと、その根（ディレクトリ構成図のページでなければ null）
export function dirAt(ctx: CommandContext) {
  if (!hasOpenedPage(ctx)) return null
  const page = ctx.page
  const root = dirRootOf(page)
  if (!root) return null
  return { page, root }
}

// フォルダ folder を開け閉めする（開いていれば閉じ、閉じていれば開く）。開くと紙に入らず断られたら、トーストで知らせる
export const FOLDER_TOGGLE = kit.defineCommand({
  id: "folder-toggle",
  shownToVisitors: true,
  performs: [FOLDER_CLOSE.id],
  permissionScope: "opened-page",
  title: "Open or close folder",
  run: (ctx, a, args: { folder: string }) => {
    const dir = dirAt(ctx)
    const folder = dir && nodeOf(dir.root, args.folder)
    if (!dir || folder?.kind !== "folder") return
    const closed = folder.closed !== true
    const done = a.perform(FOLDER_CLOSE.id, { folder: folder.id, closed }, { page: dir.page.id })
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: ctx => dirAt(ctx) !== null,
})

// コマンドが受け取る操作
type CommandActions = Parameters<typeof FOLDER_TOGGLE.run>[1]

// 鉛筆の間で、その場の編集中でない（ディレクトリ構成図のページを開いている）
const penciling = (ctx: CommandContext) =>
  ctx.stage.tool === PENCIL_TOOL.id && ctx.stage.editing === NOT_EDITING && dirAt(ctx) !== null

// 断られたわけをトーストで知らせる
const refused = (ctx: CommandContext, a: CommandActions, done: Parameters<typeof refusalMessage>[1]) =>
  a.showToast(fitRefusal(ctx.catalog, done))

// 足す所 at に、名前の空の kind を 1 つ足して選び、その場で名前を書き始める（閉じたフォルダの中なら先に開く。開けない・足せなければトーストで知らせる）
function addNode(ctx: CommandContext, a: CommandActions, at: AddAt, kind: Kind): void {
  const dir = dirAt(ctx)
  if (!dir) return
  const on = { page: dir.page.id }
  if (at.open) {
    const open = a.perform(FOLDER_CLOSE.id, { folder: at.open, closed: false }, on)
    if (!open.ok) {
      refused(ctx, a, open)
      return
    }
  }
  const done = a.perform(
    NODE_ADD.id,
    {
      parent: at.parent,
      ...(at.index === undefined ? {} : { index: at.index }),
      nodes: [{ kind, name: "" }],
    },
    on,
  )
  if (!done.ok) {
    refused(ctx, a, done)
    return
  }
  // 常駐へ送ったなら、常駐が足したあとで選ぶ
  whenPerformed(done, made => {
    const added = made?.nodes[0]?.id
    if (!added) return refused(ctx, a, { reason: "refused" })
    a.select([added])
    a.setEditing(ADDED_EDIT)
  })
}

// 選んでいる行
const selected = (ctx: CommandContext) => {
  const dir = dirAt(ctx)
  return dir ? { ...dir, id: selectedIn(dir.root, ctx.stage.selection) } : null
}

export const NODE_SELECT_MOVE = kit.defineCommand({
  id: "node-select-move",
  shownToVisitors: true,
  title: "Move selection",
  run: (ctx, a, args: { to: "up" | "down" }) => {
    const s = selected(ctx)
    if (s) a.select([rowFrom(s.root, s.id, args.to)])
  },
  when: penciling,
})

// 開いた中身のあるフォルダなら閉じ、ほかは親のフォルダを選ぶ（根ではそのまま）。閉じるアクションを行うので、ロックなどで止められていれば押せない
export const NODE_LEFT = kit.defineCommand({
  id: "node-close-or-parent",
  shownToVisitors: true,
  performs: [FOLDER_CLOSE.id],
  permissionScope: "opened-page",
  title: "Close or select parent",
  run: (ctx, a) => {
    const s = selected(ctx)
    if (!s) return
    const e = nodeOf(s.root, s.id)
    if (e?.kind === "folder" && !e.closed && (e.children?.length ?? 0) > 0)
      a.perform(FOLDER_CLOSE.id, { folder: s.id, closed: true }, { page: s.page.id })
    else a.select([parentOf(s.root, s.id)])
  },
  when: penciling,
})

// 閉じた中身のあるフォルダを選んでいれば開く（開くと紙に入らず断られたら、トーストで知らせる）
export const FOLDER_OPEN = kit.defineCommand({
  id: "folder-open",
  shownToVisitors: true,
  performs: [FOLDER_CLOSE.id],
  permissionScope: "opened-page",
  title: "Open folder",
  run: (ctx, a) => {
    const s = selected(ctx)
    if (!s) return
    const done = a.perform(FOLDER_CLOSE.id, { folder: s.id, closed: false }, { page: s.page.id })
    if (!done.ok) refused(ctx, a, done)
  },
  when: ctx => {
    const s = penciling(ctx) ? selected(ctx) : null
    const e = s && nodeOf(s.root, s.id)
    return e?.kind === "folder" && e.closed === true && (e.children?.length ?? 0) > 0
  },
})

export const NODE_SELECT_ROOT = kit.defineCommand({
  id: "node-select-root",
  shownToVisitors: true,
  title: "Select root",
  run: (ctx, a) => {
    const dir = dirAt(ctx)
    if (dir) a.select([dir.root.id])
  },
  when: penciling,
})

// 選んでいる行（根も）の名前を、その場で書き始める
export const NODE_RENAME = kit.defineCommand({
  id: "node-rename",
  performs: [NODE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Rename",
  run: (ctx, a) => {
    const s = selected(ctx)
    if (!s) return
    a.select([s.id])
    a.setEditing(NAME_EDIT)
  },
  when: penciling,
})

// すぐ下に兄弟の kind を足すコマンド（根では根の中の末尾に）
function addAfterCommand<const Id extends string>(id: Id, title: "Add folder below" | "Add file below", kind: Kind) {
  return kit.defineCommand({
    id,
    performs: [NODE_ADD.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const s = selected(ctx)
      const at = s && addAfter(s.root, s.id)
      if (at) addNode(ctx, a, at, kind)
    },
    when: penciling,
  })
}

export const FOLDER_ADD_BELOW = addAfterCommand("folder-add-below", "Add folder below", "folder")
export const FILE_ADD_BELOW = addAfterCommand("file-add-below", "Add file below", "file")

// 選んでいる行に kind を足すコマンド（フォルダの行は中の末尾に。閉じていれば開く。ファイルの行はすぐ下に。＋と同じ足し方）
function addIntoCommand<const Id extends string>(id: Id, title: "Add folder" | "Add file", kind: Kind) {
  return kit.defineCommand({
    id,
    performs: [NODE_ADD.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const s = selected(ctx)
      const at = s && addInto(s.root, s.id)
      if (at) addNode(ctx, a, at, kind)
    },
    when: penciling,
  })
}

export const FOLDER_ADD = addIntoCommand("folder-add", "Add folder", "folder")
export const FILE_ADD = addIntoCommand("file-add", "Add file", "file")

// その場の編集の名前: 選んでいるフォルダの中に足す種類を選んでいる
export const KIND_PICK = kit.name("kind-pick")
// その場の編集の名前: 選んでいる行の名前を書いている
export const NAME_EDIT = kit.name("name-edit")
// その場の編集の名前: 足した行の名前を書いている（終えるとき、書いたのを足した画面の履歴の段に続ける。足すのと書くのが 1 つの画面の履歴の段）
export const ADDED_EDIT = kit.name("added-edit")

// 選んでいるフォルダの中に足す種類を選び始める（フォルダを選んでいるときだけ出す）
export const NODE_KIND_PICK = kit.defineCommand({
  id: "node-kind-pick",
  performs: [NODE_ADD.id],
  permissionScope: "opened-page",
  title: "Add inside",
  run: (ctx, a) => {
    const s = selected(ctx)
    if (!s) return
    a.select([s.id])
    a.setEditing(KIND_PICK)
  },
  when: ctx => {
    const s = penciling(ctx) ? selected(ctx) : null
    return s !== null && nodeOf(s.root, s.id)?.kind === "folder"
  },
})

// 選んでいる行（根も）のノードの設定のダイアログ（名前・説明・色）を開く
export const NODE_SETTINGS = kit.defineCommand({
  id: "node-settings",
  performs: [NODE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Settings…",
  run: (ctx, a) => {
    const s = selected(ctx)
    if (s) a.openDialog(NODE_SETTINGS_DIALOG.id, { page: s.page.id, node: s.id })
  },
  when: penciling,
})

// 選んでいるフォルダの直下を名前で並べるコマンド（フォルダを選んでいるときだけ出す）
function sortCommand<const Id extends string>(id: Id, title: "Sort ascending" | "Sort descending", order: Order) {
  return kit.defineCommand({
    id,
    performs: [FOLDER_SORT.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const s = selected(ctx)
      if (s) a.perform(FOLDER_SORT.id, { folder: s.id, order }, { page: s.page.id })
    },
    when: ctx => {
      const s = penciling(ctx) ? selected(ctx) : null
      return s !== null && nodeOf(s.root, s.id)?.kind === "folder"
    },
  })
}

export const FOLDER_SORT_ASC = sortCommand("folder-sort-asc", "Sort ascending", "asc")
export const FOLDER_SORT_DESC = sortCommand("folder-sort-desc", "Sort descending", "desc")

// 選んでいる行を中身ごと消し、すぐ上の行を選ぶ（根を選んでいるときは出さない）
export const NODE_DELETE = kit.defineCommand({
  id: "node-delete",
  performs: [NODE_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete",
  run: (ctx, a) => {
    const s = selected(ctx)
    const next = s && afterRemove(s.root, s.id)
    if (!s || !next) return
    if (a.perform(NODE_REMOVE.id, { node: s.id }, { page: s.page.id }).ok) a.select([next])
  },
  when: ctx => {
    const s = penciling(ctx) ? selected(ctx) : null
    return s !== null && s.id !== s.root.id
  },
})

export const DIR_KEYS = [
  kit.defineKey({
    id: "node-select-up",
    title: "Move selection up",
    key: "ArrowUp",
    command: NODE_SELECT_MOVE.id,
    args: { to: "up" },
    scope: DIR_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "node-select-down",
    title: "Move selection down",
    key: "ArrowDown",
    command: NODE_SELECT_MOVE.id,
    args: { to: "down" },
    scope: DIR_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "node-close-or-parent-left",
    key: "ArrowLeft",
    command: NODE_LEFT.id,
    scope: DIR_KEY_SCOPE.id,
  }),
  kit.defineKey({ id: "folder-open-right", key: "ArrowRight", command: FOLDER_OPEN.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-select-root-home", key: "Home", command: NODE_SELECT_ROOT.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-rename-enter", key: "Enter", command: NODE_RENAME.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-rename-f2", key: "F2", command: NODE_RENAME.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "folder-add-below-d", key: "D", command: FOLDER_ADD_BELOW.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "file-add-below-f", key: "F", command: FILE_ADD_BELOW.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "folder-add-shift-d", key: "Shift+D", command: FOLDER_ADD.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "file-add-shift-f", key: "Shift+F", command: FILE_ADD.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-kind-pick-tab", key: "Tab", command: NODE_KIND_PICK.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-delete-delete", key: "Delete", command: NODE_DELETE.id, scope: DIR_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-delete-backspace", key: "Backspace", command: NODE_DELETE.id, scope: DIR_KEY_SCOPE.id }),
]
