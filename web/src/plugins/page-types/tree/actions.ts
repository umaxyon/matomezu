// ツリーの節のアクション: 節を足す（id の無い入れ子で受け、全部に id を振って返す。色の無い節は親の色を写す）・子のキャプションと大きさの選び方と色を替える・
// 子孫ごと消す（根は消せない）・子孫ごとほかの親の下や兄弟の間へ移す（付け替え）。
// 根のキャプションと本文は、ページのフィールドの受け方（page-fields.ts）で base の page-update が替える。
// ページのフィールド root を書き換える。書き換えた木が紙に入らなければ断る。ツリーのプレゼンテーションについて来る
import { z } from "zod"
import type { CoreCatalog, Declined, ItemPage } from "../../../plugin-api"
import { ColorSchema, contentIdMaker, declined, growOf, pageContext } from "../../base"
import { addNodes, changeNode, moveNode, nodeOf, pathTo, removeNode } from "./edit"
import { treeFits } from "./fit"
import { kit } from "./kit"
import { captionText, giveIds, NewNodeSchema, SIDE_NAMES, type TreeRoot, treeRootOf } from "./node"
import { NODE_SIZES } from "./size"

const ON_TREES = { presentations: [kit.name("tree")] }

// ページ page の根と、根を替えたページを作る関数（ツリーのページでなければ断る。替えた木が紙に入らなければ断る）
function treeOf(page: ItemPage, catalog: CoreCatalog) {
  const root = treeRootOf(page)
  if (!root) return declined("the page is not a tree page")
  return {
    root,
    put: (next: TreeRoot): ItemPage | Declined => {
      const written = { ...page, root: next }
      const fits = treeFits(catalog, written, pageContext(catalog, written).setting, growOf(catalog, written), next)
      return fits ? written : { declined: "the tree would not fit on the paper" }
    },
  }
}

// 根でない節 id を扱えないわけ（根か、無い節）。doing は断ったこと（removed・moved）
const notChild = (root: TreeRoot, id: string, doing: string): string =>
  id === root.id ? `the root cannot be ${doing}` : `there is no node ${id} on the page`

// 節 id を節 parent の index の所へ移せないわけ（moveNode が断る場合）
function moveProblem(root: TreeRoot, id: string, parent: string, index: number | undefined): string {
  if (!nodeOf(root, id)) return notChild(root, id, "moved")
  if (id === parent || pathTo(root, parent)?.some(n => n.id === id)) return `${parent} is ${id} itself or under it`
  if (parent !== root.id && !nodeOf(root, parent)) return `there is no node ${parent} on the page`
  return `index ${index} is past the end of the children of ${parent} (counted without ${id})`
}

export const NODE_ADD = kit.defineAction({
  id: "node-add",
  attach: ON_TREES,
  aiDescription:
    "Add nodes to a tree page under the node parent (the root's id for its children), at index among its children (the end without it). nodes are nested (write no ids); every node gets an id, returned in nodes in the same nesting. A node without size follows the page's @matomezu/tree:node-size. A node without color takes its parent's. In a center tree, side tells which way a direct child of the root grows (right without it); it is not used elsewhere. Refused if the page is not a tree page, parent is not in it, or index is past the end.",
  title: "Add nodes",
  target: "page",
  args: z.strictObject({
    parent: z.string().min(1),
    index: z.number().int().min(0).optional(),
    nodes: z.array(NewNodeSchema).min(1),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const tree = treeOf(page, ctx.catalog)
    if ("declined" in tree) return tree
    const parent = args.parent === tree.root.id ? tree.root : nodeOf(tree.root, args.parent)
    const given = giveIds(args.nodes, contentIdMaker(page, ctx.newId), parent?.color)
    const next = addNodes(tree.root, args.parent, given.nodes, args.index)
    if (!next)
      return {
        declined: parent
          ? `index ${args.index} is past the end of the children of ${args.parent}`
          : `there is no node ${args.parent} on the page`,
      }
    const written = tree.put(next)
    return "declined" in written ? written : { next: written, result: { nodes: given.ids } }
  },
})

export const NODE_UPDATE = kit.defineAction({
  id: "node-update",
  attach: ON_TREES,
  aiDescription:
    "Change a child node of a tree page: its caption, its size (how it is sized; null follows the page's @matomezu/tree:node-size) and its color (a palette name or #rrggbb; null for the theme's fill). Only what is given changes. Returns nothing. Refused for the root (its caption, body and color are the page's field root: change them with @matomezu/base:page-update; the root's id is still the parent for @matomezu/tree:node-add and @matomezu/tree:node-move), a node not in the page, or when the tree would not fit on the paper.",
  title: "Update node",
  target: "page",
  args: z.strictObject({
    node: z.string().min(1),
    caption: captionText().optional(),
    size: z.enum(NODE_SIZES).nullable().optional(),
    color: ColorSchema.nullable().optional(),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const tree = treeOf(page, ctx.catalog)
    if ("declined" in tree) return tree
    const next = changeNode(tree.root, args.node, { caption: args.caption, size: args.size, color: args.color })
    if (!next)
      return {
        declined:
          args.node === tree.root.id
            ? "not for the root: change its caption, body and color with @matomezu/base:page-update"
            : `there is no node ${args.node} on the page`,
      }
    const written = tree.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const NODE_REMOVE = kit.defineAction({
  id: "node-remove",
  attach: ON_TREES,
  aiDescription:
    "Remove a child node of a tree page with all its descendants. Returns nothing. Refused for the root or a node not in the page.",
  title: "Remove node",
  target: "page",
  args: z.strictObject({ node: z.string().min(1) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const tree = treeOf(page, ctx.catalog)
    if ("declined" in tree) return tree
    const next = removeNode(tree.root, args.node)
    if (!next) return { declined: notChild(tree.root, args.node, "removed") }
    const written = tree.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const NODE_MOVE = kit.defineAction({
  id: "node-move",
  attach: ON_TREES,
  aiDescription:
    "Move a child node of a tree page, with all its descendants, under the node parent (the root's id for its children) at index among its children counted without the moved node (the end without it). Use it to reparent a node or reorder siblings. In a center tree, side tells which way it grows when it becomes a direct child of the root (right without it). Returns nothing. Refused for the root, a node or parent not in the page, a parent inside the moved node, index past the end, or when the tree would not fit on the paper.",
  title: "Move node",
  target: "page",
  args: z.strictObject({
    node: z.string().min(1),
    parent: z.string().min(1),
    index: z.number().int().min(0).optional(),
    side: z.enum(SIDE_NAMES).optional(),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const tree = treeOf(page, ctx.catalog)
    if ("declined" in tree) return tree
    const next = moveNode(tree.root, args.node, args.parent, args.index, args.side)
    if (!next) return { declined: moveProblem(tree.root, args.node, args.parent, args.index) }
    const written = tree.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})
