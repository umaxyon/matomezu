// npm で配るパッケージの中身を決める（作る・publish するのは scripts/npm-pack.ts）。
// 本体の matomezu は、OS と CPU ごとの実行ファイルのパッケージ（@matomezu/cli-<os>-<cpu>）を optionalDependencies に持ち、入口の bin/matomezu.js が合う物を探して動かす。
// Claude Code のプラグイン（clients/claude-code）は、実行ファイルと同じ版で配るため本体の plugin/ に入れる。
// opencode のプラグイン（clients/opencode）は、opencode が npm のパッケージとして入れるので、別のパッケージ matomezu-opencode にして本体と同じ版で配る。

/** 実行ファイルを作る先 1 つ。os・cpu は npm（process.platform・process.arch）の呼び名、goos・goarch は Go の呼び名 */
export type Target = { os: string; cpu: string; goos: string; goarch: string }

export const TARGETS: Target[] = [
  { os: "linux", cpu: "x64", goos: "linux", goarch: "amd64" },
  { os: "linux", cpu: "arm64", goos: "linux", goarch: "arm64" },
  { os: "darwin", cpu: "x64", goos: "darwin", goarch: "amd64" },
  { os: "darwin", cpu: "arm64", goos: "darwin", goarch: "arm64" },
  { os: "win32", cpu: "x64", goos: "windows", goarch: "amd64" },
]

export const platformPackageName = (t: Target) => `@matomezu/cli-${t.os}-${t.cpu}`

/** --target に書いた名前（linux-x64 など）の作る先。何も書かなければ全部。知らない名前は止める（黙って外すと、実行ファイルの無い版が出て、同じ版は出し直せない） */
export function selectTargets(names: string[]): Target[] {
  const nameOf = (t: Target) => `${t.os}-${t.cpu}`
  const unknown = names.filter(n => !TARGETS.some(t => nameOf(t) === n))
  if (unknown.length > 0)
    throw new Error(`unknown --target ${unknown.join(", ")} (one of ${TARGETS.map(nameOf).join(", ")})`)
  return names.length === 0 ? TARGETS : TARGETS.filter(t => names.includes(nameOf(t)))
}

export const exeName = (t: Target) => (t.os === "win32" ? "matomezu.exe" : "matomezu")

/** どのパッケージの package.json にも書く、ソースの在り処。npm の Trusted Publishing は、出す元の GitHub のリポジトリとちょうど合う事を求める（大文字と小文字も見る） */
export const REPOSITORY = { type: "git", url: "git+https://github.com/umaxyon/matomezu.git" }

const labStamp = (now: Date) => now.toISOString().replace(/\D/g, "").slice(2, 14)

/** 利用者向けの版（0.1.0 など）と区別できる、内部の npm レジストリで試す版。時刻から決めるので、publish のたびに新しくなる */
export const labVersion = (now: Date) => `0.0.0-lab.${labStamp(now)}`

/** 内部の npm レジストリで試す回の @matomezu/plugin-sdk の版: プラグイン API の版の小さな桁を、本体の試しの版と同じ時刻にする。
 * 雛形の範囲（^<API の版>）に入り、publish のたびに新しくなる */
export const labPluginSdkVersion = (apiVersion: string, now: Date) => {
  const [major, minor] = apiVersion.split(".")
  return `${major}.${minor}.${labStamp(now)}`
}

/** publish するときの dist-tag。全部の OS と CPU を出すときだけ、別の dist-tag（試しの回は lab、版を決めて出す回は next）で全部を出し、全部が届いてから latest をその版にする
 * （latest は全部のパッケージで揃って動く。install.ps1 と matomezu update は latest を見る）。
 * 一部だけ（--target で絞った）のときは partial で出して latest を動かさない（動かすと、出していない OS では latest が入らなくなる） */
export const publishTags = (targets: Target[], release: boolean) => {
  const all = TARGETS.every(t => targets.some(x => x.os === t.os && x.cpu === t.cpu))
  if (!all) return { tag: "partial", latest: false }
  return { tag: release ? "next" : "lab", latest: true }
}

/** 本体のパッケージに入れる、AI のプラグインのフォルダ。Windows の実行ファイルのパッケージにも入れる（install.ps1 は npm を使わず、そのパッケージだけを取る。Go の側の aiClients の packageFolder と同じ） */
export const PLUGIN_DIRS = ["plugin", "codex-plugin", "antigravity-plugin", "grok-plugin", "muse-plugin"]

export const LICENSE_FILES = ["LICENSE", "NOTICE"]

/** executableSize は、中の実行ファイルの大きさ。入口（binEntry）が、入れる途中で止まって途中までしか無い物を見分ける */
export const platformPackageJson = (t: Target, version: string, executableSize: number) => ({
  name: platformPackageName(t),
  version,
  license: "Apache-2.0",
  repository: REPOSITORY,
  description: `matomezu executable (${t.os} ${t.cpu})`,
  os: [t.os],
  cpu: [t.cpu],
  files: ["bin", ...(t.os === "win32" ? PLUGIN_DIRS : []), ...LICENSE_FILES, "THIRD-PARTY.txt"],
  preferUnplugged: true,
  executableSize,
})

export const mainPackageJson = (version: string, targets: Target[] = TARGETS) => ({
  name: "matomezu",
  version,
  license: "Apache-2.0",
  repository: REPOSITORY,
  description:
    "A multi-agent development tool for giving work to several AIs at once and following their progress on one screen.",
  bin: { matomezu: "bin/matomezu.js" },
  files: ["bin", ...PLUGIN_DIRS, ...LICENSE_FILES],
  optionalDependencies: Object.fromEntries(targets.map(t => [platformPackageName(t), version])),
})

/** opencode のプラグインのパッケージに入れるファイル（clients/opencode の中。サーバーの入口 index.ts、TUI の入口 tui.ts、デスクトップ版の画面の入口 gui/plugin.toml と、それらが読む物） */
export const OPENCODE_FILES = [
  "clear.ts",
  "clearable.ts",
  "gui/clear.ts",
  "gui/init.ts",
  "gui/plugin.toml",
  "index.ts",
  "matomezu.ts",
  "names.ts",
  "offscreen.ts",
  "replaced.ts",
  "tui.ts",
]

/** opencode が入口を探す名前。clients/opencode の package.json と同じ（テストが見張る） */
const OPENCODE_EXPORTS = {
  ".": "./index.ts",
  "./tui": "./tui.ts",
  "./gui-experimental": "./gui/plugin.toml",
}

export const opencodePackageJson = (version: string) => ({
  name: "matomezu-opencode",
  version,
  license: "Apache-2.0",
  repository: REPOSITORY,
  description:
    "matomezu for opencode: the MCP tools, the hooks that tell matomezu the user talked to AI, and the wake notices",
  type: "module",
  main: "index.ts",
  exports: OPENCODE_EXPORTS,
  files: [...OPENCODE_FILES, ...LICENSE_FILES],
})

/** 開発者プロジェクトに型と matomezu/testing を配るパッケージ。作り手は "matomezu": "npm:@matomezu/plugin-sdk@^<版>" の別名で入れ、
 * import の名前（matomezu・matomezu/ui など）のまま読む。版はプラグイン API の版（internal/plugin/api-version.txt） */
export const PLUGIN_SDK_NAME = "@matomezu/plugin-sdk"

/** パッケージが出す名前と、それぞれの型（types/ の下）と実物（js/ の下）。web/src からの入口のパス（拡張子なし） */
export const PLUGIN_SDK_ENTRIES = {
  ".": "plugin-entry/index",
  "./ui": "plugin-entry/ui",
  "./catalog": "core/catalog",
  "./testing": "testing/index",
  "./testing/preload": "testing/preload",
} as const

/** 中に入れず、作り手の node_modules から読む物。版はこのリポジトリが入れている版に固定し、型と実物を同じ写しにする。
 * react・react-dom・@types/react は作り手のプラグインと 1 つの写しを使うので peer。csstype は @types/react の型が読み、厳しい入れ方（pnpm）でも解けるように直に持つ。
 * @happy-dom/global-registrator は matomezu/testing/preload が DOM を用意するのに読む */
export const PLUGIN_SDK_DEPENDENCIES = ["zod", "zustand", "csstype", "@happy-dom/global-registrator"]
export const PLUGIN_SDK_PEERS = ["react", "react-dom", "@types/react"]

export const pluginSdkPackageJson = (version: string, installed: Record<string, string>) => {
  const pinned = (names: string[]) =>
    Object.fromEntries(
      names.map(n => {
        const v = installed[n]
        if (!v) throw new Error(`the version of ${n} is not known`)
        return [n, v]
      }),
    )
  const peerRange = (names: string[]) => Object.fromEntries(Object.entries(pinned(names)).map(([n, v]) => [n, `^${v}`]))
  return {
    name: PLUGIN_SDK_NAME,
    version,
    license: "Apache-2.0",
    repository: REPOSITORY,
    description: "Types and matomezu/testing for a developer project of a matomezu plugin (install it as matomezu)",
    type: "module",
    files: ["types", "js", "GUIDE.md", "docs", "message-keys.txt", "examples", ...LICENSE_FILES, "THIRD-PARTY.txt"],
    exports: Object.fromEntries(
      Object.entries(PLUGIN_SDK_ENTRIES).map(([name, entry]) => [
        name,
        { types: `./types/${entry}.d.ts`, default: `./js/${entry}.js` },
      ]),
    ),
    dependencies: pinned(PLUGIN_SDK_DEPENDENCIES),
    peerDependencies: peerRange(PLUGIN_SDK_PEERS),
  }
}

/** プラグインの plugin.json の版を、本体の版に合わせる（版が同じままだと、入れ済みのプラグインに更新が届かないため。Codex の物は中身から決める: plugin-stamp.ts の withContentVersion） */
export const withPluginVersion = (pluginJson: string, version: string) => {
  const j = JSON.parse(pluginJson) as { version?: string }
  j.version = version
  return `${JSON.stringify(j, null, 2)}\n`
}

/** 写した実行ファイルの置き場（ホームの下。保管庫フォルダの場所 MATOMEZU_HOME には左右されない）。Go の側の home.BinDir と同じ */
export const BIN_DIR = [".matomezu", "bin"]
/** 置き場の中の、今入っている版の印のファイル。Go の側の home.InstalledName と同じ */
export const INSTALLED_NAME = "installed.json"

/** 本体の入口: OS と CPU に合うパッケージの実行ファイルを、版ごとの置き場（BIN_DIR/<版>/）に写して、そこから動かす。写せないときは、パッケージの物をそのまま動かす。
 * 写した物が途中までなら写し直す。そろった実行ファイルがどこにも無ければ、動かさずに、入れ直すコマンドを見せる。
 * 写した物と版を印（INSTALLED_NAME）に書き、常駐はその版で立てる。
 * 実行ファイルは親をたどって AI のプログラムを探すので、飛ばしてよい入口の node として自分のプロセス id を伝える。
 * 本体のパッケージのフォルダ（AI のプラグインの置き場所。node の入れ方で場所が変わる）も伝える */
export const binEntry = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const pkg = \`@matomezu/cli-\${process.platform}-\${process.arch}\`
const exe = process.platform === "win32" ? "matomezu.exe" : "matomezu"
const me = require(path.join(__dirname, "..", "package.json"))
// 止まった npm の残り（npm は入れ替える間、前の物を .matomezu-<英数字> に改名しておく。残っていると、次に入れるのを断る npm がある）
const leftovers = () => {
  const dir = path.join(__dirname, "..", "..")
  try {
    return fs.readdirSync(dir).filter(n => n.startsWith(".matomezu-")).map(n => path.join(dir, n))
  } catch {
    return []
  }
}
// 打たせるコマンドは版を名指しする（latest だと、待ち時間を決めている人には古い版が入る）
const stop = (text, version = me.version) => {
  const again = \`npm install -g matomezu@\${version}\`
  const left = leftovers()
  if (left.length > 0) {
    console.error("matomezu: a stopped npm install left a folder that blocks the next one. To repair it:")
    for (const dir of left) console.error(\`  1. Delete this folder: \${dir}\`)
    console.error(\`  2. Run: \${again}\`)
  } else console.error(\`matomezu: \${text}: \${again}\`)
  process.exit(1)
}
let bin
try {
  bin = require.resolve(\`\${pkg}/bin/\${exe}\`)
} catch {
  // 入った版の optionalDependencies にこの OS と CPU のパッケージが無ければ、その版にはこの OS の実行ファイルが無い（一部の OS だけで出した版か、この OS か CPU を配っていない）
  if (pkg in (me.optionalDependencies || {})) {
    console.error(\`matomezu: \${pkg} is not installed (optional dependencies were skipped, or it failed to install)\`)
    console.error(\`If you set a waiting time for new versions, exclude \${pkg} from it as well as matomezu.\`)
    stop("install it again with")
  }
  console.error(\`matomezu: matomezu \${me.version} has no executable for \${process.platform}-\${process.arch} (\${pkg} is not in this version: it was published for other OSes only, or this OS or CPU is not supported)\`)
  // この版を入れ直しても直らないので、名指しできない
  stop("install the newest version again with", "latest")
}
// 実行ファイルのパッケージの package.json が無いか、版が本体と違えば、入れる途中で止まっている。大きさ（executableSize）が違う実行ファイルは、途中までしか無い
let cli
try {
  cli = JSON.parse(fs.readFileSync(path.join(path.dirname(bin), "..", "package.json"), "utf8"))
} catch {}
const placed = cli?.version === me.version
const whole = file => !placed || cli.executableSize === undefined || fs.statSync(file).size === cli.executableSize
const usable = placed && whole(bin)
// 一時の名前に書いてから改名する（同時に何本動いても、半分だけ書かれた物を動かさない）
const put = (to, write) => {
  const tmp = \`\${to}.\${process.pid}.tmp\`
  write(tmp)
  try {
    fs.renameSync(tmp, to)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    if (!fs.existsSync(to)) throw e
  }
}
const copied = () => {
  const version = me.version
  const dir = path.join(os.homedir(), ${JSON.stringify(BIN_DIR[0])}, ${JSON.stringify(BIN_DIR[1])})
  const to = path.join(dir, version, exe)
  if (!fs.existsSync(to) || !whole(to)) {
    if (!usable) return undefined
    // 本体より先に保管庫フォルダを作ることがあるので、本人だけの権限で作る
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 })
    put(to, tmp => {
      fs.copyFileSync(bin, tmp)
      fs.chmodSync(tmp, 0o755)
    })
    if (!whole(to)) throw new Error(\`\${to} is incomplete and could not be replaced\`)
  }
  const mark = path.join(dir, ${JSON.stringify(INSTALLED_NAME)})
  const text = JSON.stringify({ version, exe: to })
  let was = ""
  try {
    was = fs.readFileSync(mark, "utf8")
  } catch {}
  if (was !== text) put(mark, tmp => fs.writeFileSync(tmp, text))
  return to
}
try {
  bin = copied()
} catch (e) {
  if (!usable) bin = undefined
  else console.error(\`matomezu: could not copy the executable out of the package, so it runs from there: \${e.message}\`)
}
if (!bin) stop("the installation is incomplete. To repair it, run")
// Ctrl+C は子にも届く。受け手が無いと、子が片付けている間に node だけが先に終わる
process.on("SIGINT", () => {})
const r = spawnSync(bin, process.argv.slice(2), { stdio: "inherit", env: { ...process.env, MATOMEZU_ENTRY_PID: String(process.pid), MATOMEZU_PACKAGE_DIR: path.join(__dirname, "..") } })
if (r.error) console.error(\`matomezu: could not start \${bin}: \${r.error.message}\`)
process.exit(r.status ?? (r.signal ? 128 + os.constants.signals[r.signal] : 1))
`
