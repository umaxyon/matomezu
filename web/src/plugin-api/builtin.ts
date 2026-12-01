// ビルトインプラグインだけが使う名前: ビルトインプラグインを書く入口 defineBuiltin（ビルトインだけが書ける部品も型で通す。ビルトインかは、台帳アセンブルにどちらで渡したかで決まり、印は付けない）と、台帳アセンブルのときの確かめ（checks）を書くための型と問題・warning の作り方と、
// ビルトインが土台と同じ判定で決める所の判定。
// plugin-entry は出さないので、追加プラグインからは使えない

// 形がつなげる形か（土台が、つなぐものの定義の関係の決まりを確かめるときの判定。線を引く items/line が使う）
export { isConnectable } from "../core/placed"
// ダイアログの表のうち、渡す値がちょうど A のダイアログの id（形の定義が名指すダイアログを、受ける値の型で引く paper が使う）
export type { DialogTaking } from "../store/dialogs"
export { type CatalogCheckDef, defineBuiltin, problem, warning, writtenValues } from "../store/plugin"
