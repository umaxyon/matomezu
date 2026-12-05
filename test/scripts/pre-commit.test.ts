import { afterEach, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fastForward, git } from "../../scripts/merge-queue"

const hooks = join(import.meta.dir, "../../.githooks")
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// リポジトリの .githooks を効かせた一時のリポジトリ（初めのコミットとブランチの物はフックを通さずに作る）
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "pre-commit-"))
  dirs.push(dir)
  execFileSync("git", ["init", "-q", "-b", "main", dir])
  git(dir, "config", "user.name", "t")
  git(dir, "config", "user.email", "t@example.com")
  git(dir, "config", "core.hooksPath", hooks)
  writeFileSync(join(dir, "a.txt"), "a\n")
  git(dir, "add", "a.txt")
  git(dir, "commit", "-q", "--no-verify", "-m", "a")
  return dir
}

test("main へのコミットを断り、専用の worktree から merge-request.ts で入れる手順を出す", () => {
  const dir = repo()
  writeFileSync(join(dir, "b.txt"), "b\n")
  git(dir, "add", "b.txt")
  const r = spawnSync("git", ["commit", "-q", "-m", "b"], { cwd: dir, encoding: "utf8" })
  expect(r.status).not.toBe(0)
  expect(r.stderr).toContain("専用の worktree")
  expect(r.stderr).toContain("git worktree add -b <ブランチ> <置き場> integration")
  expect(r.stderr).toContain("bun scripts/merge-request.ts --ticket")
  expect(git(dir, "log", "--format=%s")).toBe("a")
})

test("テスターの main の fast-forward はコミットでないので、フックに断られない", () => {
  const dir = repo()
  const base = git(dir, "rev-parse", "HEAD")
  git(dir, "checkout", "-q", "-b", "b1")
  writeFileSync(join(dir, "b.txt"), "b\n")
  git(dir, "add", "b.txt")
  git(dir, "commit", "-q", "--no-verify", "-m", "b")
  const tip = git(dir, "rev-parse", "HEAD")
  git(dir, "checkout", "-q", "main")
  expect(fastForward(dir, base, tip)).toBe("done")
  expect(git(dir, "rev-parse", "main")).toBe(tip)
})
