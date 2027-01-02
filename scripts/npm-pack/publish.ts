// 作ったパッケージをレジストリに出し、全部が届いてから latest を動かす手順（npm-pack.ts の --publish）。
// 公開の npm は、publish が終わっても、版の情報や tgz を取れるまでに数十分かかることがあり、届く順も出した順にならない
import { PLUGIN_SDK_NAME } from "./manifest"
import { arrival, isAlreadyPublishedError, isPublished, type Npm, publishedSdk } from "./registry"

/** 出すパッケージ（作ったフォルダと、名前と版） */
export type Package = { dir: string; name: string; version: string }

/** 届くのを待つ間隔と上限と、時計 */
type Wait = { intervalMs: number; limitMs: number; now: () => number; sleep: (ms: number) => Promise<unknown> }

/** 公開の npm は、届くまで 30 分近くかかることがあるので、上限はそれより長く取る */
export const WAIT: Wait = { intervalMs: 20_000, limitMs: 60 * 60_000, now: Date.now, sleep: ms => Bun.sleep(ms) }

const spec = (p: Package) => `${p.name}@${p.version}`

/** packages が全部レジストリから取れるまで待つ。上限を過ぎたら、届いていない物と最後の失敗を書いて止まる */
async function waitForArrival(npm: Npm, packages: Package[], wait: Wait, log: (line: string) => void) {
  const end = wait.now() + wait.limitMs
  let missing = packages.map(p => ({ spec: spec(p), err: "" }))
  for (;;) {
    missing = missing.flatMap(m => {
      const r = arrival(npm, m.spec)
      return r.ok ? [] : [{ spec: m.spec, err: r.err }]
    })
    if (missing.length === 0) return
    if (wait.now() + wait.intervalMs > end) break
    log(`waiting until the registry serves ${missing.map(m => m.spec).join(", ")}`)
    await wait.sleep(wait.intervalMs)
  }
  throw new Error(
    `the registry does not serve these yet, so latest is not moved. Run the same command again later:\n${missing.map(m => `  ${m.spec}\n${m.err}`).join("\n")}`,
  )
}

type PublishAll = {
  npm: Npm
  /** npm publish を流す。err は npm が stderr に出した文 */
  publish: (dir: string) => Promise<{ ok: boolean; err: string }>
  /** 名前@版 を latest にする。できたら true */
  moveLatest: (spec: string) => Promise<boolean>
  sdk: Package
  /** プラグインSDK のほかの、出す順に並べたパッケージ */
  packages: Package[]
  /** 出ている SDK（開いたフォルダ）と作った SDK の違い */
  sdkDifferences: (published: string, built: string) => string[]
  /** latest を動かすか */
  latest: boolean
  wait: Wait
  log: (line: string) => void
}

export async function publishAll(o: PublishAll) {
  // 同じ版がもうある物は出さずに進む（npm は同じ版を出し直せない。途中で落ちた回を、同じ版で流し直せる）。出したら true
  const publish = async (p: Package) => {
    if (!isPublished(o.npm, spec(p))) {
      const r = await o.publish(p.dir)
      if (r.ok) return true
      if (!isAlreadyPublishedError(r.err)) throw new Error(`npm publish of ${spec(p)} failed`)
    }
    o.log(`${spec(p)} is already published, so it is not published again`)
    return false
  }
  // プラグインSDK を先に出す。同じ版がもうあれば、型が同じなら進み、違えばほかを出さずに止める
  if (!(await publish(o.sdk))) {
    await waitForArrival(o.npm, [o.sdk], o.wait, o.log)
    const published = publishedSdk(o.npm, o.sdk.version)
    if (!published) throw new Error(`could not read ${spec(o.sdk)} from the registry`)
    const differ = o.sdkDifferences(published, o.sdk.dir)
    if (differ.length > 0)
      throw new Error(
        `${PLUGIN_SDK_NAME} ${o.sdk.version} is already published with other types or ids: raise the plugin API version (internal/plugin/api-version.txt). Differ:\n  ${differ.join("\n  ")}`,
      )
  }
  for (const p of o.packages) await publish(p)
  if (!o.latest) return
  const all = [o.sdk, ...o.packages]
  await waitForArrival(o.npm, all, o.wait, o.log)
  // 本体を最後に動かす: 途中で落ちても、本体の latest が、ほかのパッケージより先に新しくならない
  const main = (p: Package) => p.name === "matomezu"
  for (const p of [...all.filter(p => !main(p)), ...all.filter(main)]) {
    if (!(await o.moveLatest(spec(p)))) throw new Error(`npm dist-tag add ${spec(p)} latest failed`)
  }
}
