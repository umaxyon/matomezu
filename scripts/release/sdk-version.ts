// プラグインSDK（プラグイン API の版）の上げ方の確かめ。scripts/release.ts が git のタグを付ける前に、公開の npm に出ている一番新しい版と比べる。
// 版の上げ方は規約の「プラグイン」の「プラグインどうしの関係」。
// 壊す変更か足す変更かは型からは見分けない（意味だけの変更は型に出ない）ので、上げた先が 1 つだけ上げた版のどれかであるかを見る。
// 名指してよい id が消えたかは一覧から分かるので、消えた物があれば、壊す変更の上げ方だけを通す
import { compareVersions, parseReleaseTag, type Version } from "./version"

/** X.Y.Z の版（-rc などの付いた版や形の違う物は undefined） */
const parseVersion = (s: string) => parseReleaseTag(`v${s}`)

const text = (v: Version) => `${v.major}.${v.minor}.${v.patch}`

/** 版の一覧 versions のうち、X.Y.Z の形で一番大きい物（無ければ undefined） */
export function latestVersion(versions: readonly string[]): string | undefined {
  let best: Version | undefined
  for (const s of versions) {
    const v = parseVersion(s)
    if (v && (!best || compareVersions(v, best) > 0)) best = v
  }
  return best && text(best)
}

/** latest から 1 つだけ上げた版（0.x からは patch・minor と、ユーザーが 1.0 にすると決めたときの 1.0.0。1.0 からは minor・major） */
export function nextSdkVersions(latest: string): string[] {
  const v = parseVersion(latest)
  if (!v) throw new Error(`${latest} is not a version`)
  const next = [
    ...(v.major === 0 ? [{ ...v, patch: v.patch + 1 }] : []),
    { ...v, minor: v.minor + 1, patch: 0 },
    { major: v.major + 1, minor: 0, patch: 0 },
  ]
  return next.map(text)
}

/** current が、latest からの壊す変更の上げ方か（0.x からは minor か 1.0.0、1.0 からは major） */
function isBreakingRaise(latest: string, current: string): boolean {
  const [from, to] = [parseVersion(latest), parseVersion(current)]
  if (!from || !to) throw new Error(`${latest} or ${current} is not a version`)
  return to.major > from.major || (from.major === 0 && to.major === 0 && to.minor > from.minor)
}

/** リリースの本文に載せる、消えた文言の鍵の行 */
export const goneKeyLines = (gone: readonly string[]): string => gone.map(k => `- \`${k}\``).join("\n")

/** 前の SDK から消えた文言の鍵 gone のうち、リリースの本文 notes に載っていない物があれば、その訳 */
export function goneKeysProblem(gone: readonly string[], notes: string): string | undefined {
  const untold = gone.filter(k => !notes.includes(`\`${k}\``))
  if (untold.length === 0) return undefined
  return `the release notes do not list these message keys, gone since the last published SDK:\n${goneKeyLines(untold)}`
}

export type SdkVersionCheck = {
  /** 今のプラグイン API の版（internal/plugin/api-version.txt） */
  current: string
  /** 公開の npm に出ている一番新しい版 */
  latest: string
  /** 今の中身で組んだ SDK と、latest の SDK とで、作り手から見て違う物（sdkDifferences） */
  differ: readonly string[]
  /** latest の SDK から消えた、名指してよい id（public-ids.ts の goneIds） */
  gone: readonly string[]
  /** 型が同じなのに上げる訳（意味だけを変えたとき。無ければ undefined） */
  raiseReason: string | undefined
}

/** 今の版で出してよいか（よければ undefined、だめならその訳） */
export function sdkVersionProblem({ current, latest, differ, gone, raiseReason }: SdkVersionCheck): string | undefined {
  const next = nextSdkVersions(latest)
  const raise = `raise the plugin API version (internal/plugin/api-version.txt) to one of ${next.join(", ")}${latest.startsWith("0.") ? " (1.0.0 only when the user decides on 1.0)" : ""}`
  if (current === latest) {
    if (differ.length === 0) return undefined
    return `the plugin SDK differs from ${latest}, already published: ${raise}. Differ:\n  ${differ.join("\n  ")}`
  }
  if (!next.includes(current))
    return `the plugin API version ${current} is not one step from ${latest}, the last published: ${raise}`
  if (gone.length > 0 && !isBreakingRaise(latest, current))
    return `ids plugins may name are gone since ${latest}, which is a breaking change, but ${current} is not a breaking raise: ${raise}, a breaking one. Gone:\n  ${gone.join("\n  ")}`
  if (differ.length === 0 && raiseReason === undefined)
    return `the plugin SDK has the same types as ${latest}, but the plugin API version is raised to ${current}: put it back to ${latest}, or give --raise-reason <why> when a meaning changed without the types`
  return undefined
}
