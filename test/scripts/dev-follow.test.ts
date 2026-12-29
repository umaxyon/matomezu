import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { followFor, printsOf, sameBytes } from "../../scripts/dev-follow"
import { rebuildsFor } from "../../scripts/main-rebuild"
import { INSTALL_FILES, WEB_ASSET_DIRS, WEB_SCRIPT_FILES } from "../../scripts/rebuild-files"

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "dev-follow-"))
  for (const f of [...INSTALL_FILES, ...WEB_SCRIPT_FILES]) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), f)
  }
  return dir
}

// HEAD が動いても作り直しに効くファイルが同じなら何もしない。package.json・bun.lock が変われば bun install と画面の watch の立て直し、画面のビルドのスクリプトだけなら watch の立て直しだけ
test("followFor follows the files that changed", () => {
  const dir = repo()
  const before = printsOf(dir)
  expect(followFor(before, printsOf(dir))).toEqual({ install: false, rewatch: false })
  writeFileSync(join(dir, "scripts/fonts.ts"), "changed")
  const fonts = printsOf(dir)
  expect(followFor(before, fonts)).toEqual({ install: false, rewatch: true })
  writeFileSync(join(dir, "bun.lock"), "changed")
  expect(followFor(fonts, printsOf(dir))).toEqual({ install: true, rewatch: true })
})

// 消えたファイルも変わりとして数える
test("printsOf counts a removed file as a change", () => {
  const dir = repo()
  const before = printsOf(dir)
  rmSync(join(dir, "package.json"))
  expect(printsOf(dir).install).not.toBe(before.install)
})

// 作り直した実行ファイルが今の物と同じなら常駐を立て直さない（どちらかが無ければ違うとみなす）
test("sameBytes compares the contents", () => {
  const dir = repo()
  const a = join(dir, "a")
  const b = join(dir, "b")
  writeFileSync(a, "x")
  writeFileSync(b, "x")
  expect(sameBytes(a, b)).toBe(true)
  writeFileSync(b, "y")
  expect(sameBytes(a, b)).toBe(false)
  expect(sameBytes(a, join(dir, "none"))).toBe(false)
})

const git = (dir: string, ...args: string[]) =>
  expect(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir }).status).toBe(0)

// 外から持ってきたフォルダ（絵文字の画像）は、コミットが変われば画面を作り直す
test("printsOf follows the committed asset folders", () => {
  const dir = repo()
  const [assets = ""] = WEB_ASSET_DIRS
  const file = join(dir, assets, "a.svg")
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, "a")
  git(dir, "init", "-q")
  git(dir, "add", ".")
  git(dir, "commit", "-q", "-m", "a")
  const before = printsOf(dir)
  writeFileSync(file, "b")
  git(dir, "commit", "-q", "-am", "b")
  expect(followFor(before, printsOf(dir))).toEqual({ install: false, rewatch: true })
})

// main の常駐の作り直し（rebuildsFor）と開発の常駐の追従（printsOf）は、同じ表のどれが変わっても作り直す
test("rebuildsFor and printsOf rebuild on the same files", () => {
  const none = new Set<string>()
  for (const f of INSTALL_FILES) expect(rebuildsFor([f], none)).toMatchObject({ install: true, web: true })
  for (const f of [...WEB_SCRIPT_FILES, ...WEB_ASSET_DIRS.map(d => `${d}x`)])
    expect(rebuildsFor([f], none)).toMatchObject({ install: false, web: true })
  const dir = repo()
  for (const f of [...INSTALL_FILES, ...WEB_SCRIPT_FILES]) {
    const before = printsOf(dir)
    writeFileSync(join(dir, f), `${f} changed`)
    expect(followFor(before, printsOf(dir)).rewatch).toBe(true)
  }
})

// 画面のビルドが読み込む・起こす scripts のファイルは、どれも WEB_SCRIPT_FILES にある（無いと、それだけを変えたときに画面を作り直さない）
test("WEB_SCRIPT_FILES has every script the web build uses", () => {
  const root = join(import.meta.dir, "../..")
  const used = new Set(["scripts/web-build.ts"])
  for (const file of used) {
    const code = readFileSync(join(root, file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    for (const [, name] of code.matchAll(/["'`](?:\.\/|scripts\/)([\w-]+)(?:\.ts)?["'`]/g))
      if (existsSync(join(root, `scripts/${name}.ts`))) used.add(`scripts/${name}.ts`)
  }
  expect([...used].sort()).toEqual([...WEB_SCRIPT_FILES].sort())
})
