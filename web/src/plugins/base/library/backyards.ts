// バックヤード: base の worker-books（AI の作業の資料のブックを、作業ごとに 1 冊ずつ置く所。作業のレコードの全文で AI に見せる）。足りない行を足すのは、core の読む関数（core/library-settle.ts の settleLibrary）

import { kit } from "../kit"

// 中のブック（ワーカーブック）は、ほかのプラグインのアクションも作れる（クエスチョンの question-ask など。base の withWorkerBook で作る。止めるのは認可ステップ worker-book）
export const WORKER_BOOKS = kit.defineBackyard({
  id: "worker-books",
  aiShown: true,
  othersMakeBooks: true,
  shownToVisitors: true,
})
