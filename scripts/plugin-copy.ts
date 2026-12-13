// プラグインの写しに入れる物の決め方（リリースの包みの npm-pack.ts と、開発のテスターの main-rebuild.ts が同じ物で写す）。
// clients/ の下の Go のパッケージ（.go のあるフォルダ）は本体の実行ファイルに組み込むので、プラグインの写しに入れない。
// Codex はプラグインのフォルダ全体の中身でフックの承認を覚えるので、写しに入れた物が変わると、利用者が承認し直すまで matomezu のフックが止まる
import { readdirSync, statSync } from "node:fs"

// notGoPackage は、cpSync の filter: Go のパッケージのフォルダを写さない
export const notGoPackage = (src: string) =>
  !statSync(src).isDirectory() || !readdirSync(src).some(name => name.endsWith(".go"))
