// ツリーのページの検索（base の検索の search）: 探すのは根のキャプションと本文、子の節のキャプション（根から深さ優先の順）。
// 検索単位の名前は「節の id/フィールド」。替えるのは、根は base の page-update（ページのフィールド root）、子は node-update
import { innerOfPiece, ownedPiece, ownerOfPiece, type SearchableDef, type SearchPiece } from "../../base"
import { NODE_UPDATE } from "./actions"
import { type TreeNode, treeRootOf } from "./node"

export const TREE_SEARCH: SearchableDef = {
  byOwner: true,
  piecesOf: page => {
    const root = treeRootOf(page)
    if (!root) return []
    const below = (nodes: readonly TreeNode[]): SearchPiece[] =>
      nodes.flatMap(n => [
        { piece: ownedPiece(n.id, "caption"), text: n.caption, marks: "rich" as const },
        ...below(n.children ?? []),
      ])
    return [
      { piece: ownedPiece(root.id, "caption"), text: root.caption, marks: "rich" },
      ...(root.body ? [{ piece: ownedPiece(root.id, "body"), text: root.body, marks: "rich-heads" as const }] : []),
      ...below(root.children ?? []),
    ]
  },
  replaceIn: (page, { piece, after }) => {
    const root = treeRootOf(page)
    const node = ownerOfPiece(piece)
    const field = innerOfPiece(piece)
    if (!root) return "none"
    if (node === root.id)
      return { action: "@matomezu/base:page-update", args: { fields: { root: { [field]: after } } } }
    return field === "caption" ? { action: NODE_UPDATE.id, args: { node, caption: after } } : "none"
  },
}
