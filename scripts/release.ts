// 公開の git のタグを付ける: bun scripts/release.ts [vX.Y.Z]（版を言わなければ、前の版の Z を 1 上げる）。
// origin/main の先頭に、版に入ったチケットのリリースノートの行を文にした注釈付きのタグを付けて push する。push で .github/workflows/release.yml が動く。
// GitHub Actions の初めの段は --check <タグ> --main <ref>（形・前の版より大きいか・main に入っているか）と、手で起こす試しの --check-form <タグ>（形だけ）を流す
import { git } from "./git-main"
import { isOnMain, latestReleaseTag, parseReleaseTag, releaseTags, versionProblem } from "./release/version"

const arg = (name: string) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? undefined : process.argv[at + 1]
}
const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}
const repo = process.cwd()

const form = arg("--check-form")
if (form !== undefined) {
  if (!parseReleaseTag(form)) fail(`${form} is not a version: give vX.Y.Z (no -rc or other suffix)`)
  process.exit(0)
}

const checked = arg("--check")
if (checked !== undefined) {
  const mainRef = arg("--main") ?? "origin/main"
  const problem = versionProblem(checked, latestReleaseTag(releaseTags(repo, checked)))
  if (problem) fail(problem)
  if (!isOnMain(repo, git(repo, "rev-list", "-n", "1", checked), mainRef)) fail(`${checked} is not on ${mainRef}`)
  process.exit(0)
}

fail("tagging is not made yet")
