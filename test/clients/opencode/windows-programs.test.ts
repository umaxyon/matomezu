// Windows で、opencode のサーバーの今のフォルダ（利用者のプロジェクト）に置かれた cmd.exe・git.exe・node.exe を、本物の代わりに動かさない
import { afterEach, beforeEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { findMatomezu, type Matomezu, onPath } from "../../../clients/opencode/matomezu"

const windows = process.platform === "win32"
const plugin = resolve(import.meta.dir, "../../../clients/opencode/matomezu.ts")
let dir = ""

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "matomezu-programs-")))
  mkdirSync(join(dir, "planted"))
  if (!windows) return
  const other = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe")
  for (const name of ["cmd.exe", "git.exe", "node.exe"]) copyFileSync(other, join(dir, "planted", name))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

// found は、置かれたプログラムのあるフォルダを今のフォルダにしたプロセスで、式 expr（matomezu.ts の m を使う）の答え
const found = (expr: string, path = process.env.PATH ?? ""): Matomezu => {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: path }
  // 在ると、Windows が今のフォルダを探さない（ふだんは無い）
  delete env.NoDefaultCurrentDirectoryInExePath
  const code = `const m = await import(${JSON.stringify(plugin)}); console.log(JSON.stringify(await ${expr}))`
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { cwd: join(dir, "planted"), env, encoding: "utf8" }))
}

test.skipIf(!windows)("npm の入口 matomezu.cmd には、Windows の cmd.exe で聞く", () => {
  const npm = join(dir, "npm")
  mkdirSync(npm)
  const bin = join(npm, "real.exe")
  writeFileSync(bin, "")
  writeFileSync(join(npm, "matomezu.cmd"), `@echo off\r\necho ${bin}\r\n`)
  expect(found(`m.${onPath.name}()`, npm)).toEqual({ bin })
})

test.skipIf(!windows)("npm の入口が名前で起動する node は、PATH の物が動く", () => {
  const npm = join(dir, "npm")
  mkdirSync(npm)
  const bin = join(npm, "real.exe")
  writeFileSync(bin, "")
  writeFileSync(join(npm, "node.cmd"), `@echo off\r\necho ${bin}\r\n`)
  writeFileSync(join(npm, "matomezu.cmd"), "@echo off\r\ncall node\r\n")
  expect(found(`m.${onPath.name}()`, npm)).toEqual({ bin })
})

test.skipIf(!windows)("matomezu のリポジトリかは、PATH の git に聞く", () => {
  const repo = join(dir, "repo")
  mkdirSync(join(repo, ".dev-home"), { recursive: true })
  writeFileSync(join(repo, ".dev-home", "matomezu.exe"), "")
  execFileSync("git", ["init", "-q", repo])
  expect(found(`m.${findMatomezu.name}(${JSON.stringify(repo)})`).home).toBe(join(repo, ".dev-home"))
})
