// matomezu の版（git のタグ vX.Y.Z）の確かめ。scripts/release.ts（タグを付ける手元）と、.github/workflows/release.yml の初めの段（release.ts --check）の両方が使う。
// 版は vX.Y.Z の形だけで、-rc などの後ろは付けない。前の版より大きい物だけを付ける
import { git, gitOk } from "../git-main"

export type Version = { major: number; minor: number; patch: number }

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

/** タグ tag の版（vX.Y.Z の形でなければ undefined） */
export function parseReleaseTag(tag: string): Version | undefined {
  const m = TAG.exec(tag)
  if (!m) return undefined
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) }
}

const tagOf = (v: Version) => `v${v.major}.${v.minor}.${v.patch}`

/** a が b より大きければ正、同じなら 0、小さければ負 */
export const compareVersions = (a: Version, b: Version) => a.major - b.major || a.minor - b.minor || a.patch - b.patch

/** タグの一覧 tags のうち、版の形の物で一番大きい物（無ければ undefined） */
export function latestReleaseTag(tags: readonly string[]): string | undefined {
  let best: { tag: string; v: Version } | undefined
  for (const tag of tags) {
    const v = parseReleaseTag(tag)
    if (v && (!best || compareVersions(v, best.v) > 0)) best = { tag, v }
  }
  return best?.tag
}

/** 版を言われなかったときの次の版: 前の版の Z を 1 上げる（前が無ければ 0.1.0） */
export function nextPatchTag(previous: string | undefined): string {
  const v = previous === undefined ? undefined : parseReleaseTag(previous)
  return v === undefined ? "v0.1.0" : tagOf({ ...v, patch: v.patch + 1 })
}

/** 付けようとする版 tag が、前の版 previous に続けて付けられるか（付けられれば undefined、付けられなければその訳） */
export function versionProblem(tag: string, previous: string | undefined): string | undefined {
  const v = parseReleaseTag(tag)
  if (!v) return `${tag} is not a version: give vX.Y.Z (no -rc or other suffix)`
  if (previous === undefined) return undefined
  const p = parseReleaseTag(previous)
  if (p && compareVersions(v, p) <= 0) return `${tag} is not newer than the last version ${previous}`
  return undefined
}

/** リポジトリ dir の版のタグ（except は数えない。CI で今のタグを除くため） */
export const releaseTags = (dir: string, except?: string) =>
  git(dir, "tag", "--list", "v*")
    .split("\n")
    .filter(t => t !== "" && t !== except && parseReleaseTag(t) !== undefined)

/**
 * main の先頭 tip が、テスターが全部のテストを通した地点か。integration の first-parent の並びに無ければ、
 * 全部のテストの前に main に置いた物（merge-request.ts の enterDirect）が乗っている
 */
export const isFullyTested = (dir: string, tip: string, integration: string) =>
  git(dir, "rev-list", "--first-parent", integration).split("\n").includes(tip)

/** コミット commit が、main の ref（origin/main など）に入っているか */
export const isOnMain = (dir: string, commit: string, mainRef: string) =>
  gitOk(dir, "merge-base", "--is-ancestor", commit, mainRef)
