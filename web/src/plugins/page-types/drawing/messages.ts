// 図面のプラグインの文言（ページのタイプの名前）
import { defineMessages } from "../../../plugin-api"

export const DRAWING_MESSAGES = defineMessages({
  "How a system is built": { en: "How a system is built", ja: "仕組みの構成" },
  "To show what a system is made of and what passes between its parts": {
    en: "To show what a system is made of and what passes between its parts",
    ja: "仕組みが何でできていて、部品のあいだで何をやり取りするかを見せるとき",
  },
  User: { en: "User", ja: "使う人" },
  Browser: { en: "Browser", ja: "ブラウザ" },
  Server: { en: "Server", ja: "サーバー" },
  Database: { en: "Database", ja: "データベース" },
  Uses: { en: "Uses", ja: "使う" },
  Asks: { en: "Asks", ja: "問い合わせる" },
  "Reads and writes": { en: "Reads and writes", ja: "読み書きする" },
  Drawing: { en: "Drawing", ja: "図面" },
})
