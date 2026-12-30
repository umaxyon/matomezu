// 作り直しに効くファイルの表。main の常駐の作り直し（main-rebuild.ts の rebuildsFor。差分で見る）と、開発の常駐の追従（dev-follow.ts。中身の印で見る）が読む

// INSTALL_FILES は、変われば bun install をし直すファイル
export const INSTALL_FILES = ["package.json", "bun.lock"]

// WEB_SCRIPT_FILES は、変われば画面を作り直し、フォントと絵文字を写し直すファイル
export const WEB_SCRIPT_FILES = [
  "scripts/web-build.ts",
  "scripts/panel-build.ts",
  "scripts/fonts.ts",
  "scripts/emoji.ts",
]

// WEB_ASSET_DIRS は、変われば画面のビルドが写し直すフォルダ（手で直さない、外から持ってきた物か、スクリプトが書き出す物。/ で終わる）
export const WEB_ASSET_DIRS = ["third_party/gemoji/", "third_party/noto-emoji/", "web/src/plugins/base/files/"]

// WEB_SOURCE_DIR は画面のソースのフォルダ、WEB_OUT_DIR はその中の、ビルドが書き出すフォルダ（開発の常駐では watch が自分で拾う）
export const WEB_SOURCE_DIR = "web/"
export const WEB_OUT_DIR = "web/dist/"

// BUNDLED_DIR は、同梱プラグインのフォルダ（変われば、zip にまとめ直して Go の実行ファイルを作り直す。scripts/go-build.ts の packBundled）
export const BUNDLED_DIR = "bundled-plugins/"

// installs は、リポジトリからの相対のパス p が変われば bun install が要るか
export const installs = (p: string) => INSTALL_FILES.includes(p)

// rebuildsWeb は、p が変われば画面の作り直しが要るか（bun install が要れば、それでも作り直す）
export const rebuildsWeb = (p: string) =>
  installs(p) ||
  (p.startsWith(WEB_SOURCE_DIR) && !p.startsWith(WEB_OUT_DIR)) ||
  WEB_SCRIPT_FILES.includes(p) ||
  WEB_ASSET_DIRS.some(d => p.startsWith(d))
