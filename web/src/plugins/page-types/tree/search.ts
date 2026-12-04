// ツリーのページの検索（base の検索の search）: 探すのは根のキャプションと本文、子の節のキャプション（根から深さ優先の順）。
// 切れ端の名前は「節の id/フィールド」。替えるのは、根は base の page-update（ページのフィールド root）、子は node-update
import type { SearchableDef, SearchPiece } from "../../base"
import { NODE_UPDATE } from "./actions"
import { type TreeNode, treeRootOf } from "./node"

const pieceName = (node: string, field: "caption" | "body") => `${node}/${field}`

// 切れ端の名前の節の id
export const nodeOfPiece = (piece: string): string => piece.slice(0, piece.lastIndexOf("/"))

export const TREE_SEARCH: SearchableDef = {
  piecesOf: page => {
    const root = treeRootOf(page)
    if (!root) return []
    const below = (nodes: readonly TreeNode[]): SearchPiece[] =>
      nodes.flatMap(n => [
        { piece: pieceName(n.id, "caption"), text: n.caption, marks: "rich" as const },
        ...below(n.children ?? []),
      ])
    return [
      { piece: pieceName(root.id, "caption"), text: root.caption, marks: "rich" },
      ...(root.body ? [{ piece: pieceName(root.id, "body"), text: root.body, marks: "rich" as const }] : []),
      ...below(root.children ?? []),
    ]
  },
  replaceIn: (page, { piece, after }) => {
    const root = treeRootOf(page)
    const node = nodeOfPiece(piece)
    const field = piece.slice(node.length + 1)
    if (!root) return "none"
    if (node === root.id)
      return { action: "@matomezu/base:page-update", args: { fields: { root: { [field]: after } } } }
    return field === "caption" ? { action: NODE_UPDATE.id, args: { node, caption: after } } : "none"
  },
}
