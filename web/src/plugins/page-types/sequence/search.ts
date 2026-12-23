// シーケンス図のページの検索（base の検索の search）: 探すのは、ライフラインの名前と、シーケンスステップと分岐の区切りの字。検索単位の名前は「id/caption」
import { ownedPiece, ownerOfPiece, type SearchableDef } from "../../base"
import { sequenceOf } from "./steps"
import { captionWrite, textedOf } from "./texts"

export const SEQUENCE_SEARCH: SearchableDef = {
  byOwner: true,
  piecesOf: page => {
    const data = sequenceOf(page)
    return data ? textedOf(data).map(x => ({ piece: ownedPiece(x.id, "caption"), text: x.caption, marks: "rich" })) : []
  },
  replaceIn: (page, { piece, after }) => {
    const data = sequenceOf(page)
    return data ? captionWrite(data, ownerOfPiece(piece), after) : "none"
  },
}
