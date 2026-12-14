import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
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
