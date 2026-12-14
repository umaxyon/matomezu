// プラグインSDK（プラグイン API の版）の上げ方の確かめ。scripts/release.ts が git のタグを付ける前に、公開の npm に出ている一番新しい版と比べる。
// 版の上げ方は規約の「プラグイン」の「プラグインどうしの関係」: 前に出した物から変わっていれば 1 つだけ上げる（0.x の間は壊す変更で minor・足すだけで patch、1.0 からは壊す変更で major・足すだけで minor）。
// 壊す変更か足す変更かは型からは見分けない（意味だけの変更は型に出ない）ので、上げた先が 1 つだけ上げた版のどれかであるかだけを見る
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

/** latest から 1 つだけ上げた版（patch・minor・major。0.x からの major の 1.0.0 は、ユーザーが 1.0 にすると決めたときだけ） */
export function nextSdkVersions(latest: string): string[] {
  const v = parseVersion(latest)
  if (!v) throw new Error(`${latest} is not a version`)
  const next = [
    { ...v, patch: v.patch + 1 },
    { ...v, minor: v.minor + 1, patch: 0 },
    { major: v.major + 1, minor: 0, patch: 0 },
  ]
  return next.map(text)
}

export type SdkVersionCheck = {
  /** 今のプラグイン API の版（internal/plugin/api-version.txt） */
  current: string
  /** 公開の npm に出ている一番新しい版 */
  latest: string
  /** 今の中身で組んだ SDK と、latest の SDK とで、作り手から見て違う物（sdkDifferences） */
  differ: readonly string[]
  /** 型が同じなのに上げる訳（意味だけを変えたとき。無ければ undefined） */
  raiseReason: string | undefined
}

/** 今の版で出してよいか（よければ undefined、だめならその訳） */
export function sdkVersionProblem({ current, latest, differ, raiseReason }: SdkVersionCheck): string | undefined {
  const next = nextSdkVersions(latest)
  const raise = `raise the plugin API version (internal/plugin/api-version.txt) to one of ${next.join(", ")}${latest.startsWith("0.") ? " (1.0.0 only when the user decides on 1.0)" : ""}`
  if (current === latest) {
    if (differ.length === 0) return undefined
    return `the plugin SDK differs from ${latest}, already published: ${raise}. Differ:\n  ${differ.join("\n  ")}`
  }
  if (!next.includes(current))
    return `the plugin API version ${current} is not one step from ${latest}, the last published: ${raise}`
  if (differ.length === 0 && raiseReason === undefined)
    return `the plugin SDK has the same types as ${latest}, but the plugin API version is raised to ${current}: put it back to ${latest}, or give --raise-reason <why> when a meaning changed without the types`
  return undefined
}
