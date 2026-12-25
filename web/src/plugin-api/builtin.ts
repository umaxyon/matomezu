// ビルトインプラグインだけが使う名前: ビルトインプラグインを書く入口 defineBuiltin（ビルトインだけが書ける部品も型で通す。ビルトインかは、台帳アセンブルにどちらで渡したかで決まり、印は付けない）と、台帳アセンブルのときの確かめ（checks）を書くための型と問題・warning の作り方と、
// ビルトインが土台と同じ判定で決める所の判定。
// plugin-entry は出さないので、追加プラグインからは使えない

export { pageAssets } from "../core/assets"
// ページのタイプが slide に置いた形を中身ごと拡大して描くときの拡大率（slide の形の大きさと確かめを決める items/slide が使う）
export { slideScaledOf } from "../core/def/page-type"
// ペアリングしたホストへ運ぶ物が、1 通に収まる大きさか（ホストのエンジンに TextEncoder は無い）
export { jsonOver } from "../core/limits"
// 書き込み時と同じ方法でページの依存先を調べる
export { drawnOn } from "../core/perform-world-refs"
// 形がつなげる形か（土台が、つなぐものの定義の関係の決まりを確かめるときの判定。線を引く items/line が使う）
export { isConnectable } from "../core/placed"
export { type CatalogCheckDef, defineBuiltin, problem, warning, writtenValues } from "../store/plugin"
