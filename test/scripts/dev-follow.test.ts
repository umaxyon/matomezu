import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { followFor, INSTALL_FILES, printsOf, sameBytes, WEB_SCRIPT_FILES } from "../../scripts/dev-follow"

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
