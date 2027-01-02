// npm のレジストリを見る部品: パッケージの版がもう出ているか、出ているプラグインSDK を取って開く所。npm-pack.ts（出す回）と release.ts（git のタグを付ける前の確かめ）が使う
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PLUGIN_SDK_NAME } from "./manifest"

export type Npm = (cmd: string[], cwd?: string) => { ok: boolean; out: string; err: string }

/** レジストリ registry に userconfig（無ければ既定の .npmrc）で npm を流す口 */
export const npmAt =
  (registry: string, userconfig?: string): Npm =>
  (cmd, cwd) => {
    const config = userconfig === undefined ? [] : ["--userconfig", userconfig]
    const r = Bun.spawnSync(["npm", ...cmd, ...config, "--registry", registry], { cwd })
    return { ok: r.exitCode === 0, out: r.stdout.toString().trim(), err: r.stderr.toString() }
  }

/** レジストリにもう spec（名前@版）があるか（ほかの失敗では止まる） */
export function isPublished(npm: Npm, spec: string): boolean {
  const view = npm(["view", spec, "version"])
  if (!view.ok && view.err.includes("E404")) return false
  if (!view.ok) throw new Error(`npm view ${spec} failed:\n${view.err}`)
  return view.out !== ""
}

/** spec（名前@版）がレジストリから取れるか。版の情報が見えても tgz がまだ無いことがあるので、実際に取ってみる */
export function arrival(npm: Npm, spec: string): { ok: boolean; err: string } {
  const dir = mkdtempSync(join(tmpdir(), "npm-arrival-"))
  try {
    const { ok, err } = npm(["pack", spec, "--pack-destination", dir])
    return { ok, err }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** npm publish が、同じ版がもうあるために断られたか。番号（403・409）では、権限の無いときや処理の途中のときと見分けられないので、文で見る
 * （npm とその公開のレジストリは publish over、Verdaccio は already present） */
export const isAlreadyPublishedError = (err: string) =>
  /cannot publish over|EPUBLISHCONFLICT|this package is already present/i.test(err)

/** レジストリにある、版 version のプラグインSDK を取って開いたフォルダ（無ければ undefined。ほかの失敗では止まる） */
export function publishedSdk(npm: Npm, version: string): string | undefined {
  const spec = `${PLUGIN_SDK_NAME}@${version}`
  if (!isPublished(npm, spec)) return undefined
  const dir = mkdtempSync(join(tmpdir(), "plugin-sdk-published-"))
  const pack = npm(["pack", spec, "--pack-destination", dir])
  if (!pack.ok) throw new Error(`npm pack ${spec} failed:\n${pack.err}`)
  const tgz = readdirSync(dir).find(f => f.endsWith(".tgz"))
  if (!tgz || Bun.spawnSync(["tar", "xzf", tgz], { cwd: dir }).exitCode !== 0) throw new Error(`could not open ${spec}`)
  return join(dir, "package")
}

/** レジストリに出ているプラグインSDK の版の一覧（1 つも無ければ空。ほかの失敗では止まる） */
export function publishedSdkVersions(npm: Npm): string[] {
  const view = npm(["view", PLUGIN_SDK_NAME, "versions", "--json"])
  if (!view.ok && view.err.includes("E404")) return []
  if (!view.ok) throw new Error(`npm view ${PLUGIN_SDK_NAME} versions failed:\n${view.err}`)
  const versions = JSON.parse(view.out) as string | string[]
  return typeof versions === "string" ? [versions] : versions
}
