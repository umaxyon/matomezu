// シーケンス図のページの設定の項目: 矢印に上から順の番号を振るか（既定は振らない）と、印刷の 2 枚目からも名前の箱を描くか（既定は描く）
import { z } from "zod"
import { kit } from "./kit"

export const NUMBERS = kit.defineSetting({
  id: "numbers",
  holder: "page",
  title: "Number the arrows",
  schema: z.boolean(),
  default: false,
})

export const REPEAT_NAMES = kit.defineSetting({
  id: "repeat-names",
  holder: "page",
  title: "Names on every sheet",
  schema: z.boolean(),
  default: true,
  print: true, // 印刷の項目（基本設定のダイアログの「印刷」の行に出る）
  help: kit.message("Names on every sheet help"),
})
