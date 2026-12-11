// 図面のプラグインの文言（ページのタイプの名前）
import { defineMessages } from "../../../plugin-api"

export const DRAWING_MESSAGES = defineMessages({
  "How a system is built": { en: "How a system is built", ja: "仕組みの構成" },
  "To show what a system is made of and what passes between its parts": {
    en: "To show what a system is made of and what passes between its parts",
    ja: "仕組みが何でできていて、部品のあいだで何をやり取りするかを見せるとき",
  },
  Company: { en: "Company", ja: "会社" },
  Cloud: { en: "Cloud", ja: "クラウド" },
  Staff: { en: "Staff", ja: "社員" },
  Browser: { en: "Browser", ja: "ブラウザ" },
  "Web server": { en: "Web server", ja: "Web サーバー" },
  Database: { en: "Database", ja: "データベース" },
  Uses: { en: "Uses", ja: "使う" },
  Asks: { en: "Asks", ja: "問い合わせる" },
  "Reads and writes": { en: "Reads and writes", ja: "読み書きする" },
  "What can be done and by whom": { en: "What can be done and by whom", ja: "できる事と使う人" },
  "To show what a system lets people do, and who does each": {
    en: "To show what a system lets people do, and who does each",
    ja: "仕組みで何ができ、それぞれを誰がするかを見せるとき",
  },
  "Online shop": { en: "Online shop", ja: "ネットショップ" },
  Customer: { en: "Customer", ja: "お客様" },
  Clerk: { en: "Clerk", ja: "店員" },
  "Find items": { en: "Find items", ja: "商品を探す" },
  Order: { en: "Order", ja: "注文する" },
  Pay: { en: "Pay", ja: "支払う" },
  "Check orders": { en: "Check orders", ja: "注文を確かめる" },
  Ship: { en: "Ship", ja: "発送する" },
  Drawing: { en: "Drawing", ja: "図面" },
  "Drawing settings…": { en: "Drawing settings…", ja: "図面設定…" },
  "Lines row": { en: "Lines", ja: "線" },
  "How classes relate": { en: "How classes relate", ja: "クラスの関係" },
  "To show the classes of a program, what each holds and does, and how they relate": {
    en: "To show the classes of a program, what each holds and does, and how they relate",
    ja: "プログラムのクラスと、それぞれが持つ物・する事、クラスどうしの関係を見せるとき",
  },
  "1  places  *": { en: "1  places  *", ja: "1  注文する  *" },
  "1  has  1..*": { en: "1  has  1..*", ja: "1  持つ  1..*" },
  "pays with": { en: "pays with", ja: "支払う" },
  "How tables link by keys": { en: "How tables link by keys", ja: "テーブルとキーのつながり" },
  "To show the tables of a database, their columns and keys, and which tables point at which": {
    en: "To show the tables of a database, their columns and keys, and which tables point at which",
    ja: "データベースのテーブルと、その列とキー、どのテーブルがどれを指すかを見せるとき",
  },
})
