import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CASES } from "../../scripts/settings-watch/cases"
import { changesOf, readFiles, shownChange, withoutMatomezu } from "../../scripts/settings-watch/files"

let home = ""
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "settings-watch-test-"))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const skipNothing = () => false

test("足された・消えた・変わったファイルを、変わった行と一緒に見せる", () => {
  mkdirSync(join(home, ".config/pnpm"), { recursive: true })
  writeFileSync(join(home, ".npmrc"), "# my note\nregistry=a\n")
  writeFileSync(join(home, ".config/pnpm/config.yaml"), "mine\n")
  const before = readFiles(home, skipNothing)
  expect(changesOf(before, readFiles(home, skipNothing))).toEqual([])
  writeFileSync(join(home, ".npmrc"), "# my note\nregistry=b\n")
  rmSync(join(home, ".config/pnpm/config.yaml"))
  symlinkSync("somewhere", join(home, "link"))
  expect(changesOf(before, readFiles(home, skipNothing)).map(shownChange)).toEqual([
    "removed: ~/.config/pnpm/config.yaml\n    - mine",
    "changed: ~/.npmrc\n    - registry=a\n    + registry=b",
    "added: ~/link\n    + -> somewhere",
  ])
})

test("入れた物の一覧は、matomezu の行だけを見ない", () => {
  const list = (dependencies: object) => withoutMatomezu(JSON.stringify({ dependencies }))
  expect(list({ other: "1.0.0", matomezu: "0.9.0" })).toBe(list({ other: "1.0.0" }))
  expect(list({ matomezu: "0.9.0" })).not.toBe(list({ other: "1.0.0" }))
})

// 道具が書く所として外した中に、利用者の設定が入ると、書き足しを見落とす
test("外す所に、利用者の設定のファイルは入らない", () => {
  const settings = [
    ".npmrc",
    ".bunfig.toml",
    ".config/pnpm/config.yaml",
    ".config/pnpm/rc",
    ".local/share/pnpm/global/5/pnpm-workspace.yaml",
    ".local/share/pnpm/global/v11/pnpm-workspace.yaml",
    ".local/share/pnpm/global/v11/14d11c-1a2cbd35584-f780a5db6532dc12/pnpm-workspace.yaml",
  ]
  for (const { tool, settings: written, later } of CASES)
    for (const path of [...settings, ...Object.keys({ ...written, ...later })])
      for (let p = path; p !== "."; p = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".")
        expect(tool.own.some(own => own.test(p))).toBe(false)
})
