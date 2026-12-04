// ディレクトリ構成図のページの検索（base の検索の search）: 探すのは、根から上から下の行の順に、中身の名前と説明。閉じたフォルダの中は見えないので探さない。
// 切れ端の名前は「中身の id/フィールド」。替えるのは node-update（根も）
import type { SearchableDef, SearchPiece } from "../../base"
import { NODE_UPDATE } from "./actions"
import { type DirFolder, dirRootOf } from "./node"

// 切れ端の名前の中身の id
export const nodeOfPiece = (piece: string): string => piece.slice(0, piece.lastIndexOf("/"))

type DirNode = DirFolder | NonNullable<DirFolder["children"]>[number]

const piecesOfNode = (node: DirNode): SearchPiece[] => [
  { piece: `${node.id}/name`, text: node.name, marks: "rich" },
  ...(node.description ? [{ piece: `${node.id}/description`, text: node.description, marks: "rich" as const }] : []),
  ...(node.kind === "folder" && !node.closed ? (node.children ?? []).flatMap(piecesOfNode) : []),
]

export const DIR_SEARCH: SearchableDef = {
  piecesOf: page => {
    const root = dirRootOf(page)
    return root ? piecesOfNode(root) : []
  },
  replaceIn: (_page, { piece, after }) => {
    const node = nodeOfPiece(piece)
    return { action: NODE_UPDATE.id, args: { node, [piece.slice(node.length + 1)]: after } }
  },
}
