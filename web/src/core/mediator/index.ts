// メディエーター: プラグインが宣言で結ぶ、プラグインをまたぐ決まり（認可ステップ・ノーマライズステップ・フォローステップ・結び付くレコード・戻せないタイプ・
// 書かせる種類・作らせるバックヤード・隠しページにできるタイプ・レシーバーに送らせるプラグイン・送り先のワークルーム）を効かせる・見せる所。土台（core・store・ui）・ホストクライアント・ホストのエンジンは、またぐ決まりの宣言を読まず、ここの関数を呼ぶ
// （台帳アセンブルの入口は assemble.ts。宣言の表は table.ts と、定義のフィールドの fields.ts）。新しいまたぐ決まりは、ここに置き、下の関数（効かせる時点ごと）に乗せる
//
// 関数（いつ効くか）:
// - 行う前に問う: permissionSteps（inspect.ts の認可ステップ）
// - ページを整える: normalized・normalizedPage（perform）
// - レコード・ブック・ページの変わりに応じる: entryChangesOf・followChanges・followedInBackyard（フォローステップがバックヤードの中に行う事を当てる）（perform）・importRetitles（プロジェクトのインポートで元のレコードを直したときの、ブックの名前）
// - 消えたエントリに連れて消す: boundRemovals（perform・常駐が読めない物を完全に消す書き込み）
// - 消えたレコードを指す値を直す（消えた先の片付け）: boundRecordChanges（perform）・withoutMissing（プロジェクトのインポート）
// - 送り先のワークルームに結び付ける: sentAnnotations（keepsRecipient の確かめに渡す物）・awaitingEnded（待たなくなった物。フォローステップと常駐に渡す）・newlyAwaiting（起こす送り先を見る。常駐）・workroomsGone・workroomRemovals（消えたワークルームに連れて消す。perform）・recipientOf（送り先を読む。AI に見せる物と、種類が機能台帳に戻ったときに常駐が消す物）
// - 行った後に確かめる: broken・brokenPage・brokenRecord・brokenPlace・brokenRecipient・followedOnly・brokenHiding（perform）
// - 書いてよいかを見る: makesBookIn・receivesFromPlugin（perform）
// - 画面の履歴に入れるかを見る: isIrreversible・anyIrreversible（画面の履歴の irreversibleRowsIn）
// - 断った訳を見せる: refusalOf（常駐が AI に返す断り）
// - 台帳アセンブルで確かめる: assemble.ts
export { makesBookIn } from "./backyard"
export { backyardRemovals } from "./bound-backyard"
export { boundEntryKeyOf, boundEntryOf, boundRemovals } from "./bound-entry"
export { boundRecordChanges, entryGoneChanges, withoutMissing } from "./bound-records"
export {
  type Awaited,
  type AwaitedAt,
  awaitingEnded,
  newlyAwaiting,
  recipientOf,
  sentAnnotations,
  workroomRemovals,
  workroomsGone,
} from "./bound-workroom"
export { followChanges } from "./follow"
export { followedInBackyard } from "./follow-backyard"
export { entryChangesOf } from "./follow-entries"
export { importRetitles } from "./follow-import"
export { bornHiddenIn, brokenHiding } from "./hiding"
export { anyIrreversible, type IrreversibleTable, isIrreversible } from "./irreversible"
export { normalized, normalizedPage } from "./normalize"
export {
  broken,
  brokenPage,
  brokenPlace,
  brokenRecipient,
  brokenRecord,
  followedOnly,
  type PageCheck,
  permissionSteps,
  refusalOf,
} from "./permission"
export { receivesFromPlugin } from "./receiver"
