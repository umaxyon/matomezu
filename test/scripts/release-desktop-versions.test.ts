import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Target } from "../../eval/environments/updates/targets"
import { git } from "../../scripts/git-main"
import { desktopProblem, uncheckedDesktops } from "../../scripts/release/desktop-versions"

const target = (id: string, version?: string): Target => ({
  id,
  ai: id,
  ui: "desktop",
  os: "linux",
  depends: [],
  release: async () => {
    if (version === undefined) throw new Error("offline")
    return { version }
  },
})

test("配布版を人の記録と照合し、失敗した環境があっても残りを調べる", async () => {
  const targets: Target[] = [
    target("一致", "1"),
    target("不通"),
    target("空", " "),
    target("更新", "2"),
    target("新規", "3"),
    { ...target("端末"), ui: "terminal" },
    { ...target("先行"), ahead: true },
  ]
  expect(await uncheckedDesktops(targets, { 一致: "1", 更新: "1", 不通: "3" })).toEqual([
    "不通 (linux)  配布中: 版が読めない  人の確認: 3",
    "空 (linux)  配布中: 版が読めない  人の確認: 記録なし",
    "更新 (linux)  配布中: 2  人の確認: 1",
    "新規 (linux)  配布中: 3  人の確認: 記録なし",
  ])
})

test("タグの対象の記録だけを使い、配布版が変われば再照合で止める", async () => {
  const repo = mkdtempSync(join(tmpdir(), "desktop-versions-"))
  try {
    git(repo, "init", "-q")
    const dir = join(repo, "eval/environments/updates")
    mkdirSync(dir, { recursive: true })
    const file = join(dir, "checked.json")
    writeFileSync(file, '{"app":"1"}')
    git(repo, "add", "eval")
    const tree = git(repo, "write-tree")
    writeFileSync(file, '{"app":"2"}')
    expect(await desktopProblem(repo, tree, [target("app", "1")])).toBeUndefined()
    expect(await desktopProblem(repo, tree, [target("app", "2")])).toContain("人の確認: 1")
    expect(await desktopProblem(repo, tree, [target("new", "1")])).toContain("記録なし")
    expect(await desktopProblem(repo, tree, [target("app")])).toContain("版が読めない")
    expect(await desktopProblem(repo, "missing", [target("app", "1")])).toContain("確認記録が読めない")
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
