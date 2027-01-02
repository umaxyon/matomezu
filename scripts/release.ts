// リリース（matomezu の版を npm に出し、GitHub Releases を作る）の git のタグを付ける。流すのは main_manager で、手順は規約の「作業の進め方」の「リリース」。
//   bun scripts/release.ts --draft
//     origin/main の先頭が次の版に入れるチケット（前の版のタグからの、Done: true の取り込みのチケット）と、次の版（前の版の Z を 1 上げた物）と、公開の npm の一番新しい SDK から消えた id と文言の鍵を出す。
//     配布中のデスクトップ版のうち、人の確認記録と違う物・記録が無い物・版が読めない物を出す
//     初めての版（前の版のタグが無い）はチケットを出さない（リリースの本文は初めての版の紹介だけ）
//   bun scripts/release.ts vX.Y.Z --notes-page <ページの id> [--raise-reason <訳>] [--accept-vuln <脆弱性の番号>=<訳>]...
//     ユーザーが確かめたリリースの本文のページ（main の worktree の開発の常駐のマークダウンのページ）の文で、origin/main の先頭に注釈付きのタグを付けて push する。
//     プラグイン API の版の上げ方が公開の npm の一番新しい SDK から 1 つだけでなければ止める。その SDK から名指してよい id が消えたのに壊す変更の上げ方でないときと、消えた文言の鍵が本文に載っていないときも止める。型が同じなのに上げた回（意味だけを変えた）は --raise-reason で訳を言うと通る。
//     配る物の既知の脆弱性（release/scan-vulns.ts）があるか、調べられなければ止める。開発だけに使う外のライブラリの物は知らせるだけ。ユーザーがその回のリリースで名指しで認めた物だけを --accept-vuln で通す（--draft でも調べて知らせる）
//     入れる・更新する・取り外すで利用者の pnpm・npm・bun の設定が変わるか、調べられなければ止める（settings-watch.ts。Linux でだけ調べられるので、WSL で流す。--draft でも調べて知らせる）
//     npm に出す README を作れなければ止める（npm-pack/readme.ts。--draft でも調べて知らせる）
//     デスクトップ版に人の確認記録と違う物・記録が無い物・版が読めない物があれば止める
//     GitHub の environment release に承認者が無ければ止める（release/environment.ts）
//     push で .github/workflows/release.yml が動く（npm に出す前に environment release でユーザーの承認を待つ）
//   bun scripts/release.ts --check <タグ> --main <ref> / --check-form <タグ>
//     release.yml の初めの段が流す（形・前の版より大きいか・main に入っているか / 形だけ）
import { join } from "node:path"
import { git, gitOk, mainWorktree } from "./git-main"
import { INTEGRATION_REF } from "./integration"
import { PLUGIN_SDK_NAME } from "./npm-pack/manifest"
import { buildNpmReadme, readmeRef } from "./npm-pack/readme"
import { npmAt, publishedSdk, publishedSdkVersions } from "./npm-pack/registry"
import { buildPluginSdk, pluginApiVersion, sdkDifferences } from "./plugin-sdk"
import { goneIds, messageKeysOfSdk, publicIdsOfSdk } from "./public-ids"
import { desktopProblem } from "./release/desktop-versions"
import { approvalProblem, readEnvironments } from "./release/environment"
import { readNotesPage } from "./release/notes-page"
import { scanVulns } from "./release/scan-vulns"
import { goneKeyLines, goneKeysProblem, latestVersion, sdkVersionProblem } from "./release/sdk-version"
import { settingsProblem, watchSettings } from "./release/settings"
import { tagRelease } from "./release/tag"
import { doneTicketsOf } from "./release/tickets"
import {
  isFullyTested,
  isOnMain,
  latestReleaseTag,
  nextPatchTag,
  parseReleaseTag,
  releaseTags,
  versionProblem,
} from "./release/version"
import { acceptedVulns, type Vuln, vulnLines, vulnProblem } from "./release/vulns"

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
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const repo = process.cwd()
const tellDevVulns = (dev: readonly Vuln[]) => {
  if (dev.length === 0) return
  console.log(
    `知らせ: 開発だけに使う外のライブラリに既知の脆弱性が ${dev.length} 件ある（リリースは止めない。チケットにする）`,
  )
  for (const l of vulnLines(dev)) console.log(l)
}

// 今の worktree の中身から npm に出す README を作れない訳（作れれば undefined）
const readmeProblem = (tag: string) => {
  try {
    buildNpmReadme(readmeRef(tag.slice(1)))
  } catch (e) {
    return errorText(e)
  }
}

const form = arg("--check-form")
if (form !== undefined) {
  if (!parseReleaseTag(form)) fail(`${form} is not a version: give vX.Y.Z (no -rc or other suffix)`)
  process.exit(0)
}

// 公開の npm に出ている一番新しいプラグインSDK と、この worktree の中身で組んだ物との違い（公開の npm にまだ無ければ undefined）
async function sdkChanges() {
  const npm = npmAt(NPM_REGISTRY)
  const latest = latestVersion(publishedSdkVersions(npm))
  if (latest === undefined) return undefined
  const published = publishedSdk(npm, latest)
  if (published === undefined) throw new Error(`${PLUGIN_SDK_NAME} ${latest} is listed but could not be fetched`)
  const built = join(published, "..", "built")
  const current = pluginApiVersion()
  await buildPluginSdk(built, current)
  const left = new Set(messageKeysOfSdk(built))
  return {
    current,
    latest,
    differ: sdkDifferences(published, built),
    gone: goneIds(publicIdsOfSdk(published), publicIdsOfSdk(built)),
    goneKeys: messageKeysOfSdk(published).filter(k => !left.has(k)),
  }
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
const untested = isFullyTested(repo, tip, INTEGRATION_REF)
  ? undefined
  : `${MAIN} の先頭 ${tip.slice(0, 8)} は、まだ全部のテストを通していない（テストの読まない md だけの頼みが先に入っている）。テスターが main を進めてから流し直す`

if (process.argv.includes("--draft")) {
  console.log(`${MAIN}: ${tip.slice(0, 8)}`)
  if (untested) console.log(`注意: ${untested}`)
  console.log(`前の版: ${previous ?? "無し（初めての版）"}`)
  console.log(`次の版（言われなければ）: ${nextPatchTag(previous)}`)
  console.log((await desktopProblem(repo, tip)) ?? "人の確認が必要なデスクトップ版: 無し")
  // 直しは integration とテスターを通るので、タグを付ける前より早く知らせる
  if (gitOk(repo, "diff", "--quiet", tip)) {
    const found = await scanVulns(repo, NPM_REGISTRY)
    const shipped = vulnProblem(found.shipped, new Map())
    for (const p of [shipped, ...found.failed]) if (p) console.log(`注意: ${p}`)
    if (!shipped && found.failed.length === 0)
      console.log("配る物の既知の脆弱性（Go・JS の外のライブラリ・third_party の Go の写し）: 無し")
    tellDevVulns(found.dev)
    const readme = readmeProblem(nextPatchTag(previous))
    if (readme) console.log(`注意: ${readme}`)
    const settings = settingsProblem(await watchSettings(repo))
    console.log(settings ? `注意: ${settings}` : "入れる・更新する・取り外すで変わる、利用者の設定: 無し")
    const sdk = await sdkChanges().catch((e: unknown) => {
      console.log(`注意: 消えた id と文言の鍵を調べられなかった: ${e instanceof Error ? e.message : String(e)}`)
      return undefined
    })
    if (sdk && sdk.gone.length > 0)
      console.log(
        `${PLUGIN_SDK_NAME} ${sdk.latest} から消えた、名指してよい id（壊す変更）:\n  ${sdk.gone.join("\n  ")}`,
      )
    if (sdk && sdk.goneKeys.length > 0)
      console.log(
        `${PLUGIN_SDK_NAME} ${sdk.latest} から消えた文言の鍵（リリースの本文に、このまま載せる）:\n${goneKeyLines(sdk.goneKeys)}`,
      )
  } else
    console.log(
      `注意: この worktree の中身が ${MAIN} と違うので、既知の脆弱性と、利用者の設定が変わるかと、消えた id と文言の鍵と、npm に出す README を調べていない`,
    )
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
  fail(
    "usage: bun scripts/release.ts --draft | vX.Y.Z --notes-page <page id> [--raise-reason <why>] [--accept-vuln <GO-..., CVE-... or GHSA-...>=<why>]...",
  )
const accepted = (() => {
  try {
    return acceptedVulns(process.argv.flatMap((a, i) => (a === "--accept-vuln" ? [process.argv[i + 1] ?? ""] : [])))
  } catch (e) {
    return fail(`--accept-vuln: ${errorText(e)}`)
  }
})()
const problem = versionProblem(tag as string, previous)
if (problem) fail(problem)
if (untested) fail(untested)
if (git(repo, "ls-remote", "--tags", "origin", `refs/tags/${tag}`) !== "") fail(`${tag} is already on origin`)
const approval = (() => {
  try {
    return approvalProblem(readEnvironments())
  } catch (e) {
    return errorText(e)
  }
})()
if (approval) fail(approval)

const main = mainWorktree(repo) ?? fail("main の worktree が無い（リリースの本文のページは main の開発の常駐から読む）")
const text = readNotesPage(join(main as string, ".dev-home"), page as string)

// 下で組むプラグインSDK はこの worktree の中身から作るので、タグを付ける origin/main の先頭と git が追うファイルが違えば止める（追わないファイルは見ない）
if (!gitOk(repo, "diff", "--quiet", tip))
  fail(`this worktree differs from ${MAIN} (${tip.slice(0, 8)}): check it out here first`)
const readme = readmeProblem(tag as string)
if (readme) fail(readme)

// プラグインSDK は npm で同じ版を出し直せず、タグを付けたあとではその版の番号を使い直せないので、プラグイン API の版の上げ方を、
// 公開の npm に出ている一番新しい SDK と比べて、git のタグを付ける前に確かめる（上げ方は規約の「プラグイン」の「プラグインどうしの関係」。公開の npm にまだ無ければ確かめない）
const sdk = await sdkChanges().catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)))
if (sdk !== undefined) {
  const sdkProblem =
    sdkVersionProblem({ ...sdk, raiseReason: arg("--raise-reason") }) ?? goneKeysProblem(sdk.goneKeys, text)
  if (sdkProblem) fail(`${PLUGIN_SDK_NAME}: ${sdkProblem}`)
}

const vulns = await scanVulns(repo, NPM_REGISTRY)
tellDevVulns(vulns.dev)
const vulnerable = [vulnProblem(vulns.shipped, accepted), ...vulns.failed].filter(p => p !== undefined)
if (vulnerable.length > 0) fail(vulnerable.join("\n"))
for (const v of vulns.shipped) console.log(`${v.id} は、ユーザーが認めたので通す: ${accepted.get(v.id)}`)

const settings = settingsProblem(await watchSettings(repo))
if (settings) fail(settings)

const desktops = await desktopProblem(repo, tip)
if (desktops) fail(desktops)

tagRelease(repo, tag as string, tip, text)
git(repo, "push", "origin", `refs/tags/${tag}`)
console.log(
  `${tag} を ${tip.slice(0, 8)} に付けて push した。GitHub Actions の release が npm に出す前に、environment release の承認を待つ`,
)
