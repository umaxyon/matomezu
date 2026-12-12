import { pageItemsOf } from "../../plugin-api"
import {
  itemAiBrokenWords,
  itemAiColors,
  itemAiOverlaps,
  itemAiPlaced,
  itemAiTruncated,
  itemMinimapMarks,
  itemsSearch,
} from "../base"
import { kit } from "./kit"
import { seenOnPaper } from "./seen"
// 紙のプレゼンテーション: ページごとに紙を置き、その上に形を置いて、選ぶ・動かす・大きさを変える・置く・消す。つなぐもの（線など）は、そのビューで形の並びを包み、手前に描く

export const PAPER = kit.definePresentation({
  id: "paper",
  minimap: itemMinimapMarks, // ミニマップには、置いたアイテムの絵を描く
  aiPlaced: itemAiPlaced, // AI には、置いたアイテムの描いた位置と大きさを見せる
  aiTruncated: itemAiTruncated, // 置いたアイテムの、文字が全部は出ない所も
  aiBrokenWords: itemAiBrokenWords, // 置いたアイテムの、語の途中で折り返した所も
  aiColors: itemAiColors, // 置いたアイテムと紙の描いた色も
  aiOverlaps: itemAiOverlaps, // 置いたアイテムの、重なった物も
  seen: seenOnPaper, // AI とほかの窓の変更は、変えた形の頭が見えたら見えたとする
  // 置いた形とつなぐものの文字を探す（base の検索。項目は item-update で替える）。背景（slide）は探さない
  search: itemsSearch(pageItemsOf, (item, props) => ({ action: kit.name("item-update"), args: { item, props } })),
})

// 紙のビューが開く右クリックのメニュー: 紙の画面と、置いたアイテム（このプラグインの ui で core/catalog.ts に書き足す）
export const PAPER_CONTEXT = kit.name("paper-context")
export const ITEM_CONTEXT = kit.name("item-context")
