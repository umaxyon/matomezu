// リリース（matomezu の版を npm に出し、GitHub Releases を作る）の git のタグを付ける。流すのは main_manager で、手順は規約の「作業の進め方」の「リリース」。
//   bun scripts/release.ts --draft
//     origin/main の先頭が次の版に入れるチケット（前の版のタグからの、Done: true の取り込みのチケット）と、次の版（前の版の Z を 1 上げた物）を出す。
//     初めての版（前の版のタグが無い）はチケットを出さない（リリースの本文は初めての版の紹介だけ）
//   bun scripts/release.ts vX.Y.Z --notes-page <ページの id>
//     ユーザーが確かめたリリースの本文のページ（main の worktree の開発の常駐のマークダウンのページ）の文で、origin/main の先頭に注釈付きのタグを付けて push する。
//     push で .github/workflows/release.yml が動く（npm に出す前に environment release でユーザーの承認を待つ）
//   bun scripts/release.ts --check <タグ> --main <ref> / --check-form <タグ>
//     release.yml の初めの段が流す（形・前の版より大きいか・main に入っているか / 形だけ）
import { join } from "node:path"
import { git, gitOk, mainWorktree } from "./git-main"
import { PLUGIN_SDK_NAME } from "./npm-pack/manifest"
import { npmAt, publishedSdk } from "./npm-pack/registry"
import { buildPluginSdk, pluginApiVersion, sdkDifferences } from "./plugin-sdk"
import { readNotesPage } from "./release/notes-page"
import { tagRelease } from "./release/tag"
import { doneTicketsOf } from "./release/tickets"
import {
  isOnMain,
  latestReleaseTag,
  nextPatchTag,
  parseReleaseTag,
  releaseTags,
  versionProblem,
} from "./release/version"

const NPM_REGISTRY = "https://registry.npmjs.org/"
const MAIN = "origin/main"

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
  const mainRef = arg("--main") ?? MAIN
  const problem = versionProblem(checked, latestReleaseTag(releaseTags(repo, checked)))
  if (problem) fail(problem)
  if (!isOnMain(repo, git(repo, "rev-list", "-n", "1", checked), mainRef)) fail(`${checked} is not on ${mainRef}`)
  process.exit(0)
}

git(repo, "fetch", "--quiet", "--tags", "origin", "main")
const tip = git(repo, "rev-parse", MAIN)
const previous = latestReleaseTag(releaseTags(repo))

if (process.argv.includes("--draft")) {
  console.log(`${MAIN}: ${tip.slice(0, 8)}`)
  console.log(`前の版: ${previous ?? "無し（初めての版）"}`)
  console.log(`次の版（言われなければ）: ${nextPatchTag(previous)}`)
  if (previous === undefined) {
    console.log("初めての版なので、リリースの本文は初めての版の紹介だけにする（チケットの行は載せない）")
    process.exit(0)
  }
  const log = git(repo, "log", "--reverse", "--format=%H%x00%B%x01", `${previous}..${tip}`)
  const commits = log
    .split("\x01")
    .map(s => s.trim())
    .filter(s => s !== "")
    .map(s => {
      const [sha = "", message = ""] = s.split("\x00")
      return { sha, message }
    })
  const tickets = doneTicketsOf(commits)
  console.log(`版に入るチケット（${tickets.length} 件）: ${tickets.join(" ")}`)
  process.exit(0)
}

const tag = process.argv[2]
const page = arg("--notes-page")
if (tag === undefined || tag.startsWith("--") || page === undefined)
  fail("usage: bun scripts/release.ts --draft | vX.Y.Z --notes-page <page id>")
const problem = versionProblem(tag as string, previous)
if (problem) fail(problem)
if (git(repo, "ls-remote", "--tags", "origin", `refs/tags/${tag}`) !== "") fail(`${tag} is already on origin`)

const main = mainWorktree(repo) ?? fail("main の worktree が無い（リリースの本文のページは main の開発の常駐から読む）")
const text = readNotesPage(join(main as string, ".dev-home"), page as string)

// 下で組むプラグインSDK はこの worktree の中身から作るので、タグを付ける origin/main の先頭と git が追うファイルが違えば止める（追わないファイルは見ない）
if (!gitOk(repo, "diff", "--quiet", tip))
  fail(`this worktree differs from ${MAIN} (${tip.slice(0, 8)}): check it out here first`)

// プラグインSDK は npm で同じ版を出し直せないので、同じ版で型が違えば、git のタグを付ける前に止める（版の上げ方は規約の「プラグイン」の「プラグインどうしの関係」）
const sdkVersion = pluginApiVersion()
const published = publishedSdk(npmAt(NPM_REGISTRY), sdkVersion)
if (published) {
  const built = join(published, "..", "built")
  await buildPluginSdk(built, sdkVersion)
  const differ = sdkDifferences(published, built)
  if (differ.length > 0)
    fail(
      `${PLUGIN_SDK_NAME} ${sdkVersion} is already published with other types: raise the plugin API version (internal/plugin/api-version.txt). Differ:\n  ${differ.join("\n  ")}`,
    )
}

tagRelease(repo, tag as string, tip, text)
git(repo, "push", "origin", `refs/tags/${tag}`)
console.log(
  `${tag} を ${tip.slice(0, 8)} に付けて push した。GitHub Actions の release が npm に出す前に、environment release の承認を待つ`,
)
