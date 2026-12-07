// 認可ステップ one-glossary: 1 冊のブックに、見えている用語集のページは 1 枚だけ。
// 守らせることに渡るブックは隠しページを除いた形なので、Off（隠しページ）の用語集は数えない（隠しページと見えるページの 2 枚は、これでは止まらない）。
// 2 枚目を作らない守りは、ほかに次が受け持つ:
// - 書庫やブックから足す: タイプが page-add を除くので、page-add も page-create も断る
// - ページの複製（page-duplicate・entry-duplicate）: タイプが複製を名乗らないので断る
// - ブックの複製: プロジェクト情報のブックはバックヤードのブックなので断る
// - プロジェクトを作る・リリースノートを書く書き込みが足すとき（withBackyardPages）: 隠しページも在ると数え、足さない
// - On・Off（glossary-switch）: 名乗った 1 枚の hidden を変えるだけで、ページを増やさない
import { pagesOf } from "../../../plugin-api"
import { isGlossaryPage } from "./glossary"
import { kit } from "./kit"

export const ONE_GLOSSARY = kit.definePermission({
  id: "one-glossary",
  title: "One project glossary in a book",
  aiDescription: "a book has at most one project glossary page",
  denies: () => false,
  keeps: c =>
    c.kind !== "folder" ||
    c.after === undefined ||
    (pagesOf(c.after) as readonly { type?: unknown }[]).filter(isGlossaryPage).length <= 1,
})
