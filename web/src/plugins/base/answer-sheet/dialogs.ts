// アンサーシートのダイアログの定義: 控えのダイアログ（ReceiptDialog.tsx）
import { kit } from "../kit"

// 控え receipt（アンサー控えの id）を読むだけに見せる
export const RECEIPT_DIALOG = kit.defineDialogWith<{ receipt: string }>()({
  id: "answer-receipt",
  title: "Answer receipt",
})
