import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { tagRelease, tagText } from "../../scripts/release/tag"

test("タグの文は、# で始まる見出しも空の行も一字も変えずに残す（Releases の本文になる）", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-tag-"))
  try {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
        cwd: dir,
        encoding: "utf8",
      }).trim()
    git("init", "-q")
    git("commit", "-q", "--allow-empty", "-m", "first")
    const text = "## English\n\n- One\n\n\n## 日本語\n\n- 一つ\n# 見出し\n"
    tagRelease(dir, "v0.1.0", git("rev-parse", "HEAD"), text)
    expect(tagText(dir, "v0.1.0")).toBe(text.trimEnd())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("release.yml の Releases を作る段は、タグの文を読む前に、注釈付きのタグを手元に取る", () => {
  const job = readFileSync(".github/workflows/release.yml", "utf8").split("\n  release:\n")[1] ?? ""
  const at = ["uses: actions/checkout@", "git fetch --force", "--notes-from-tag --title"].map(s => job.indexOf(s))
  expect(at.every(i => i >= 0)).toBe(true)
  expect(at).toEqual([...at].sort((a, b) => a - b))
})
