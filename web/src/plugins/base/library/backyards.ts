// バックヤード: base の tickets-history（AI の作業の資料のブックを、作業ごとに 1 冊ずつ置く所。チケットの全文で AI に見せる）。足りない行を足すのは、core の読む関数（core/library-settle.ts の settleLibrary）

import { kit } from "../kit"

// 中のブック（ワーカーブック）は、ほかのプラグインのアクションも作れる（クエスチョンの question-ask など。base の withWorkerBook で作る。止めるのは認可ステップ worker-book）
export const TICKETS_HISTORY = kit.defineBackyard({
  id: "tickets-history",
  aiShown: true,
  othersMakeBooks: true,
  shownToVisitors: true,
})
