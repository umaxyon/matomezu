// 2 台目のホスト: ワークルーム tester の AI がいて、ペアリングした 1 台目のホストの AI に送る。
// 本物の常駐どうしでつなぐので、届く行の頭（on host … と、利用者の頼みの印）は製品と同じ物になる
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Resident } from "../../drawing/tool/programs"
import { startResident } from "../../drawing/tool/resident"
import { User } from "./user"

const NEAR = "lab-near"
export const FAR = "lab-far"
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 試しの常駐が、利用者の LAN に出ず（127.0.0.1 だけで待つ）、mDNS で知らせもしないように、cmd/matomezu/hosts.go の 1 行だけを替えて作らせる（go build の -overlay。元のファイルは変えない）。
// 替える所が見つからなければ、作らずに止める
export function buildOnLoopback(repo: string, cache: string): void {
  const file = join(repo, "cmd/matomezu/hosts.go")
  const from = readFileSync(file, "utf8")
  const to = from.replace("Discover: true,", "Discover: false, Loopback: true,")
  if (to === from) throw new Error("cmd/matomezu/hosts.go の Discover: true が見つからない。eval/follow/tool/far.ts を直す")
  mkdirSync(cache, { recursive: true })
  writeFileSync(join(cache, "hosts.go"), to)
  writeFileSync(join(cache, "overlay.json"), JSON.stringify({ Replace: { [file]: join(cache, "hosts.go") } }))
  process.env.GOFLAGS = `-overlay=${join(cache, "overlay.json")}`
}

// 画面の窓を開いたままにする（窓の無いホストは、ほかのホストからの物を断るため）
function openWindow(r: Resident): () => void {
  const c = new AbortController()
  void (async () => {
    const res = await fetch(`${r.url}/api/events`, { headers: { Cookie: r.cookie }, signal: c.signal })
    for await (const _ of res.body as unknown as AsyncIterable<Uint8Array>);
  })().catch(() => {})
  return () => c.abort()
}

class Host extends User {
  constructor(private readonly at: Resident) {
    super(at)
  }
  // ほかのホストとつなぎ、入口が開いたらポートを答える
  async open(name: string): Promise<number> {
    await this.act("@matomezu/base:settings-set", {
      values: { "@matomezu/network:connect-hosts": true, "@matomezu/base:user-name": name, "@matomezu/network:host-name": name },
    })
    return this.until("入口が開く", async () => {
      const host = (await this.data()).host
      return host?.open ? (host.port as number) : undefined
    })
  }
  async pair(port: number): Promise<void> {
    const res = await fetch(`${this.at.url}/api/hosts/pair`, {
      method: "POST",
      headers: { Cookie: this.at.cookie, Origin: this.at.url, "Content-Type": "application/json" },
      body: JSON.stringify({ addr: `127.0.0.1:${port}`, manual: true }),
    })
    if (!res.ok) throw new Error(`pair: ${res.status} ${await res.text()}`)
  }
  async accept(): Promise<void> {
    const id = await this.until("ペアリングの頼みが届く", async () => Object.keys((await this.data()).records["@matomezu/network:pairing-request"] ?? {})[0])
    await this.act("@matomezu/network:pairing-accept", {}, { record: id })
  }
  // 相手のホストの AI の物を、利用者の頼みとして受ける（承認を待たない。承認した物と、AI に届く行は同じ）
  async takeAsUser(): Promise<void> {
    const id = await this.until("ペアリングしたホストが載る", async () => Object.keys((await this.data()).records["@matomezu/network:paired-host"] ?? {})[0])
    await this.act("@matomezu/network:paired-host-requests-set", { requests: "as-user" }, { record: id })
  }
  // ペアリングした相手の、このホストでの呼び名（ホストエイリアス）。無い名前あての断りが、今の呼び名を並べる
  async nameOfPaired(): Promise<string> {
    const said = await this.testerSays("?", "-").then(
      () => "",
      e => String(e),
    )
    const name = /the paired hosts are: ([^"]+)"/.exec(said)?.[1]
    if (!name) throw new Error(`相手のホストの呼び名が分からない: ${said}`)
    return name
  }
  private async until<T>(what: string, get: () => Promise<T | undefined>): Promise<T> {
    for (let i = 0; i < 150; i++) {
      const got = await get()
      if (got !== undefined) return got
      await sleep(200)
    }
    throw new Error(`${what}のを 30 秒待ったが、そうならない`)
  }
}

export interface Far {
  says: (text: string) => Promise<void>
  stop: () => Promise<void>
}

export async function startFar(dir: string, binary: string, near: Resident): Promise<Far> {
  const home = join(dir, "far")
  mkdirSync(home, { recursive: true })
  const resident = await startResident(home, binary, undefined, join(dir, "far.log"))
  const close = [openWindow(near), openWindow(resident)]
  const stop = async () => {
    for (const c of close) c()
    await resident.stop()
  }
  try {
    const [a, b] = [new Host(near), new Host(resident)]
    const port = await a.open(NEAR)
    await b.open(FAR)
    await b.pair(port)
    await a.accept()
    await a.takeAsUser()
    await b.takeAsUser()
    await b.addTester()
    const name = await b.nameOfPaired()
    return { says: text => b.testerSays(text, name), stop }
  } catch (e) {
    await stop()
    throw e
  }
}
