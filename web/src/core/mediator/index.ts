// メディエーター: プラグインが宣言で結ぶ、プラグインをまたぐ決まり（認可ステップ・ノーマライズステップ・フォローステップ・結び付くレコード・戻せないタイプ・
// 書かせる種類・作らせるバックヤード）を効かせる・見せる所。土台（core・store）と常駐のエンジンは、またぐ決まりの宣言を読まず、ここの関数を呼ぶ
// （台帳アセンブルの入口は assemble.ts。宣言の表は table.ts）。新しいまたぐ決まりは、ここにモジュールを足し、今ある関数に乗せる
//
// 関数（いつ効くか）:
// - 行う前に問う: permissionSteps・centerAllowsSubject・centerAllowsWrites（inspect.ts。認可ステップと、コントロールセンターの subjects の段）
// - ページを整える: normalized・normalizedPage（perform）
// - レコードの変わりに応じる: followChanges（perform）
// - 消えたエントリに連れて消す: boundRemovals（perform・常駐が読めない物を完全に消す書き込み）
// - 行った後に確かめる: broken・brokenPage・brokenRecord・brokenPlace・followedOnly（perform）
// - 書いてよいかを見る: makesBookIn（perform）
// - 画面の履歴に入れるかを見る: irreversibleRowsIn（store の画面の履歴）
// - 断った訳を見せる: refusalOf（常駐が AI に返す断り）
// - 台帳アセンブルで確かめる: assemble.ts
export { makesBookIn } from "./backyard"
export { boundRemovals } from "./bound-entry"
export { centerAllowsSubject, centerAllowsWrites } from "./center"
export { type Followed, followChanges } from "./follow"
export { irreversibleRowsIn } from "./history"
export { normalized, normalizedPage } from "./normalize"
export { broken, brokenPage, brokenPlace, brokenRecord, followedOnly, permissionSteps, refusalOf } from "./permission"
