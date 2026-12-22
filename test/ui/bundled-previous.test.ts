// 同梱プラグインの 1 つ前の版（.pack-mark の版が今と違う、いちばん新しいコミットの中身）を、今の matomezu で組めるか。
// 前に入れた追加プラグインが、matomezu の版を上げただけで開けなくなる変更（台帳アセンブルの確かめを足す・強める）に、取り込む前に気づく
import { afterAll, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import type { Plugin } from "../../web/src/store/plugin"
import { placeAdded, shownLayout } from "../../web/src/ui/layout"
import { assembleUi } from "../../web/src/ui/plugin"

const ROOT = join(import.meta.dir, "../..")
const BUNDLED = "bundled-plugins"
// 写す先は、リポジトリの node_modules の下（写した物が react などを、リポジトリの node_modules から読めるように）
const work = mkdtempSync(join(ROOT, "node_modules", ".bundled-previous-"))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" })
const versionIn = (mark: string) => (JSON.parse(mark) as { version: string }).version

// 同梱プラグイン name の 1 つ前の版のコミット（無ければ undefined）
function previousCommit(name: string): string | undefined {
  const mark = `${BUNDLED}/${name}/.pack-mark`
  const now = versionIn(readFileSync(join(ROOT, mark), "utf8"))
  return git("log", "--format=%H", "--", mark)
    .split("\n")
    .filter(c => c !== "")
    .find(c => versionIn(git("show", `${c}:${mark}`)) !== now)
}

// コミット commit の同梱プラグイン name を写したフォルダ（プラグイン API は今の作業ツリーの物を読む）
function checkout(name: string, commit: string): string {
  const archive = execFileSync("git", ["archive", commit, `${BUNDLED}/${name}`], { cwd: ROOT, maxBuffer: Infinity })
  // 写す先は -C でなく cwd で渡す（Git for Windows の tar は、-C の Windows の道を読めない）
  execFileSync("tar", ["-x"], { cwd: work, input: archive })
  const dir = join(work, BUNDLED, name)
  const entry = (path: string) => [join(ROOT, "web/src", path)]
  const paths = {
    matomezu: entry("plugin-entry/index.ts"),
    "matomezu/ui": entry("plugin-entry/ui.ts"),
    "matomezu/catalog": entry("core/catalog.ts"),
  }
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx", paths } }))
  return dir
}

const names = readdirSync(join(ROOT, BUNDLED), { withFileTypes: true })
  .filter(e => e.isDirectory())
  .map(e => e.name)

for (const name of names)
  test(`同梱プラグイン ${name} の 1 つ前の版を、今の matomezu で組める`, async () => {
    const commit = previousCommit(name)
    if (commit === undefined) return
    const dir = checkout(name, commit)
    const manifest = JSON.parse(readFileSync(join(dir, "matomezu.json"), "utf8")) as { ui: string }
    const plugin = (await import(join(dir, manifest.ui))).default as Plugin
    const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
    expect(() =>
      store.use([plugin], (builtin, added) => {
        const all = [...builtin, ...added]
        shownLayout(placeAdded(DEFAULT_LAYOUT, all), all, assembleUi(builtin, added))
      }),
    ).not.toThrow()
  })
