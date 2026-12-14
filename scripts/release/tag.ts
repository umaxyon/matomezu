// リリースの git のタグを付ける所: 本文 text を、一字も変えずに注釈付きのタグの文にする（既定の git tag は # で始まる行を消すので --cleanup=verbatim）。
// リリースの本文（GitHub Releases の本文）は、このタグの文（release.yml の gh release create --notes-from-tag）
import { spawnSync } from "node:child_process"
import { git } from "../git-main"

/** リポジトリ dir のコミット commit に、文 text の注釈付きのタグ tag を付ける */
export function tagRelease(dir: string, tag: string, commit: string, text: string) {
  const r = spawnSync("git", ["tag", "-a", "--cleanup=verbatim", "-F", "-", tag, commit], {
    cwd: dir,
    input: text,
    encoding: "utf8",
  })
  if (r.status !== 0) throw new Error(`git tag ${tag} failed:\n${r.stderr}`)
}

/** タグ tag の文 */
export const tagText = (dir: string, tag: string) => git(dir, "tag", "-l", "--format=%(contents)", tag)
