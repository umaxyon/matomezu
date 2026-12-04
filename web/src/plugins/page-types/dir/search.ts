// ディレクトリ構成図のページの検索（base の検索の search）: 探すのは、根から上から下の行の順に、中身の名前と説明。閉じたフォルダの中は見えないので探さない。
// 検索単位の名前は「中身の id/フィールド」。替えるのは node-update（根も）
import { innerOfPiece, ownedPiece, ownerOfPiece, type SearchableDef, type SearchPiece } from "../../base"
import { NODE_UPDATE } from "./actions"
import { type DirFolder, dirRootOf } from "./node"

type DirNode = DirFolder | NonNullable<DirFolder["children"]>[number]

const piecesOfNode = (node: DirNode): SearchPiece[] => [
  { piece: ownedPiece(node.id, "name"), text: node.name, marks: "rich" },
  ...(node.description
    ? [{ piece: ownedPiece(node.id, "description"), text: node.description, marks: "rich" as const }]
    : []),
  ...(node.kind === "folder" && !node.closed ? (node.children ?? []).flatMap(piecesOfNode) : []),
]

export const DIR_SEARCH: SearchableDef = {
  byOwner: true,
  piecesOf: page => {
    const root = dirRootOf(page)
    return root ? piecesOfNode(root) : []
  },
  replaceIn: (_page, { piece, after }) => {
    return { action: NODE_UPDATE.id, args: { node: ownerOfPiece(piece), [innerOfPiece(piece)]: after } }
  },
}
