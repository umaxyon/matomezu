// ツリーのコマンド: 上下左右のキーで、選んでいる節を動かす（伸びる向きのキーで最初の子へ、逆向きで親へ、横向きで隣の兄弟へ）と、
// Home で根を選び、F2 で、選んでいる節のキャプションをその場で書き始める。Tab で子を、Enter ですぐ後ろの兄弟を足して、その場で書き始める（根に兄弟は足せない）。Delete（Backspace）と節の右クリックのメニューで、選んでいる節を子孫ごと消す（根は消せない。
// 消したら、前の兄弟、無ければ親を選ぶ）。節の右クリックのメニューで、節の色と、子の節の大きさのダイアログを開く。編集の道具の間だけ。キーはツリーのプレゼンテーションの範囲（ステージの範囲より先に探す）

import type { CommandContext } from "../../../plugin-api"
import { NOT_EDITING } from "../../../plugin-api"
import { hasOpenedPage, refusalMessage, settingValue, whenPerformed } from "../../base"
import { NODE_ADD, NODE_REMOVE, NODE_UPDATE } from "./actions"
import {
  ADDED_EDIT,
  type Arrow,
  addArgs,
  afterRemove,
  CAPTION_EDIT,
  keyPlus,
  moveFrom,
  NODE_COLOR_PICK,
  selectedIn,
} from "./edit"
import { GROW } from "./grow"
import { kit } from "./kit"
import { type NewNode, treeRootOf } from "./node"
import { EDIT_TOOL } from "./tools"
import { NODE_SIZE_DIALOG, ROOT_EDIT_DIALOG, TREE_KEY_SCOPE } from "./tree"
import { PAGE_UPDATE } from "./write"

// 開いているページと、その根と伸びる向き（ツリーのページでなければ null）
export function treeAt(ctx: CommandContext) {
  if (!hasOpenedPage(ctx)) return null
  const page = ctx.page
  const root = treeRootOf(page)
  if (!root) return null
  return { page, root, grow: settingValue(ctx.catalog, page, GROW) }
}

export const editingTree = (ctx: CommandContext) => ctx.stage.tool === EDIT_TOOL.id && hasOpenedPage(ctx)

export const NODE_SELECT_MOVE = kit.defineCommand({
  id: "node-select-move",
  shownToVisitors: true,
  title: "Move selection",
  run: (ctx, a, args: { to: Arrow }) => {
    const tree = treeAt(ctx)
    if (!tree) return
    a.select([moveFrom(tree.root, tree.grow, selectedIn(tree.root, ctx.stage.selection), args.to)])
  },
  when: editingTree,
})

// 根を選ぶ
export const NODE_SELECT_ROOT = kit.defineCommand({
  id: "node-select-root",
  shownToVisitors: true,
  title: "Select root",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    if (tree) a.select([tree.root.id])
  },
  when: editingTree,
})

// 選んでいる節（何も選んでいなければ根）を編集し始める。子はその場で、根は根の編集のダイアログで
export const NODE_EDIT = kit.defineCommand({
  id: "node-edit",
  performs: [NODE_UPDATE.id, PAGE_UPDATE],
  permissionScope: "opened-page",
  title: "Edit caption",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    if (!tree) return
    const node = selectedIn(tree.root, ctx.stage.selection)
    if (node === tree.root.id) return a.openDialog(ROOT_EDIT_DIALOG.id, { page: tree.page.id })
    a.select([node])
    a.setEditing(CAPTION_EDIT)
  },
  when: editingTree,
})

type CommandOps = Parameters<(typeof NODE_EDIT)["run"]>[1]
// 断られたわけを知らせるトースト（認可ステップが止めたのでなければ、断られるのは紙に入らないとき）
export const fitRefusal = (catalog: CommandContext["catalog"], done: Parameters<typeof refusalMessage>[1]) =>
  ({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) }) as const

type OpenedTree = NonNullable<ReturnType<typeof treeAt>>

// 開いているツリーに、アクション node-add で節を足し、足した最初の節 added を受ける（常駐へ送ったなら、常駐が足したあとで）。紙に入らず断られたら、トーストで知らせる
export function addNodesTo(
  ctx: CommandContext,
  a: CommandOps,
  tree: OpenedTree,
  args: { parent: string; index?: number; nodes: NewNode[] },
  then: (added: string) => void,
): void {
  const done = a.perform(NODE_ADD.id, args, { page: tree.page.id })
  const cannot = (why: { reason: string; permission?: string }) => {
    a.showToast(fitRefusal(ctx.catalog, why))
  }
  if (!done.ok) {
    cannot(done)
    return
  }
  whenPerformed(done, made => {
    const added = made.nodes[0]?.id
    if (added) then(added)
    else cannot({ reason: "refused" })
  })
}

// 選んでいる節を子孫ごと消し、前の兄弟（無ければ親）を選ぶ（根なら何もしない）。消せたか
export function removeSelected(ctx: CommandContext, a: CommandOps, tree: OpenedTree): boolean {
  const node = selectedIn(tree.root, ctx.stage.selection)
  const next = afterRemove(tree.root, tree.grow, node)
  if (!next || !a.perform(NODE_REMOVE.id, { node }, { page: tree.page.id }).ok) return false
  a.select([next])
  return true
}

// その場の編集中でなく、選んでいる節が根でない（根を選んでいるときは出さないコマンドの when）
export const childSelected = (ctx: CommandContext) => {
  const tree = editingTree(ctx) && ctx.stage.editing === NOT_EDITING ? treeAt(ctx) : null
  return tree !== null && selectedIn(tree.root, ctx.stage.selection) !== tree.root.id
}

// 選んでいる節に、空の子（kind child）か、すぐ後ろの兄弟（kind after）を足して選び、その場で書き始めるコマンド
function addCommand<const Id extends string>(
  id: Id,
  title: "Add child" | "Add sibling after",
  kind: "child" | "after",
  when: (ctx: CommandContext) => boolean,
) {
  return kit.defineCommand({
    id,
    performs: [NODE_ADD.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const tree = treeAt(ctx)
      if (!tree) return
      const plus = keyPlus(tree.root, tree.grow, selectedIn(tree.root, ctx.stage.selection), kind)
      if (!plus) return
      addNodesTo(ctx, a, tree, addArgs(plus), added => {
        a.select([added])
        a.setEditing(ADDED_EDIT)
      })
    },
    when,
  })
}

export const NODE_ADD_CHILD = addCommand(
  "node-add-child",
  "Add child",
  "child",
  ctx => editingTree(ctx) && ctx.stage.editing === NOT_EDITING && treeAt(ctx) !== null,
)

// 根を選んでいるときは出さない
export const NODE_ADD_SIBLING = addCommand("node-add-sibling", "Add sibling after", "after", childSelected)

// 選んでいる節を子孫ごと消し、前の兄弟（無ければ親）を選ぶ（根を選んでいるときと、その場の編集中は出さない）
export const NODE_DELETE = kit.defineCommand({
  id: "node-delete",
  performs: [NODE_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    if (tree) removeSelected(ctx, a, tree)
  },
  when: childSelected,
})

// 選んでいる子の節の大きさの選び方を変えるダイアログを開く（根を選んでいるときと、その場の編集中は出さない。根はページの設定で変える）
export const NODE_SIZE_EDIT = kit.defineCommand({
  id: "node-size-edit",
  performs: [NODE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Node size…",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    if (!tree) return
    a.openDialog(NODE_SIZE_DIALOG.id, {
      page: tree.page.id,
      node: selectedIn(tree.root, ctx.stage.selection),
    })
  },
  when: childSelected,
})

// 選んでいる節（根も）の色を選び始める（その場の編集 NODE_COLOR_PICK。節のそばに出す色のスタンドはビューが出す。その場の編集中は出さない）
export const NODE_COLOR_EDIT = kit.defineCommand({
  id: "node-color-edit",
  performs: [NODE_UPDATE.id, PAGE_UPDATE],
  permissionScope: "opened-page",
  title: "Node color",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    if (!tree) return
    a.select([selectedIn(tree.root, ctx.stage.selection)])
    a.setEditing(NODE_COLOR_PICK)
  },
  when: ctx => editingTree(ctx) && ctx.stage.editing === NOT_EDITING && treeAt(ctx) !== null,
})

export const TREE_KEYS = [
  kit.defineKey({ id: "node-select-root-home", key: "Home", command: NODE_SELECT_ROOT.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-delete-delete", key: "Delete", command: NODE_DELETE.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-delete-backspace", key: "Backspace", command: NODE_DELETE.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-edit-f2", key: "F2", command: NODE_EDIT.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-add-child-tab", key: "Tab", command: NODE_ADD_CHILD.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-add-sibling-enter", key: "Enter", command: NODE_ADD_SIBLING.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({
    id: "node-select-up",
    title: "Move selection up",
    key: "ArrowUp",
    command: NODE_SELECT_MOVE.id,
    args: { to: "up" },
    scope: TREE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "node-select-down",
    title: "Move selection down",
    key: "ArrowDown",
    command: NODE_SELECT_MOVE.id,
    args: { to: "down" },
    scope: TREE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "node-select-left",
    title: "Move selection left",
    key: "ArrowLeft",
    command: NODE_SELECT_MOVE.id,
    args: { to: "left" },
    scope: TREE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "node-select-right",
    title: "Move selection right",
    key: "ArrowRight",
    command: NODE_SELECT_MOVE.id,
    args: { to: "right" },
    scope: TREE_KEY_SCOPE.id,
  }),
]
