// npm に出す前の承認（GitHub の environment「release」）が用意してあるか。environment が無いと、release.yml は承認を待たずに npm に出す段へ進む。
// release.ts が git のタグを push する前に確かめる
import { REPOSITORY } from "../npm-pack/manifest"

/** release.yml の publish の job が名指す environment */
export const RELEASE_ENVIRONMENT = "release"

/** GitHub の API（environments の一覧）の答えのうち、使う所 */
export type Environments = {
  environments?: { name: string; protection_rules?: { type: string; reviewers?: unknown[] }[] }[]
}

/** 承認者の付いた environment「release」があるか（よければ undefined、だめならその訳） */
export function approvalProblem({ environments = [] }: Environments): string | undefined {
  const found = environments.find(e => e.name === RELEASE_ENVIRONMENT)
  const todo = "（GitHub のリポジトリの Settings → Environments で、ユーザーが用意する）"
  if (found === undefined)
    return `GitHub に environment「${RELEASE_ENVIRONMENT}」が無いので、承認を待たずに npm に出す段へ進んでしまう${todo}`
  const asks = found.protection_rules?.some(r => r.type === "required_reviewers" && (r.reviewers ?? []).length > 0)
  if (!asks)
    return `GitHub の environment「${RELEASE_ENVIRONMENT}」に承認者（Required reviewers）が無いので、承認を待たずに npm に出す段へ進んでしまう${todo}`
  return undefined
}

/** GitHub から environments の一覧を読む（読めなければ止まる） */
export function readEnvironments(): Environments {
  const repo = REPOSITORY.url.replace(/^git\+https:\/\/github\.com\//, "").replace(/\.git$/, "")
  const r = Bun.spawnSync(["gh", "api", `repos/${repo}/environments?per_page=100`])
  if (r.exitCode !== 0) throw new Error(`could not read the environments of ${repo}:\n${r.stderr.toString()}`)
  return JSON.parse(r.stdout.toString()) as Environments
}
