import { expect, test } from "bun:test"
import { join } from "node:path"
import { spanOf } from "../../scripts/relay-log/viewer"

const at = (file: string) => JSON.stringify(join(import.meta.dir, "../../scripts/relay-log", file))

// ビューワーは Bun の fetch と Response で動く。このプロセスでは happy-dom がそれを差し替えているので、子のプロセスで動かす。
// {port} は、待ち受けたポートに替えて送る
const scenario = `
import { openStore } from ${at("store.ts")}
import { startViewer } from ${at("viewer.ts")}
const viewer = startViewer({ store: openStore(":memory:"), port: 0 })
const got = []
for (const path of ["/", "/api/entries"]) {
  for (const host of process.argv.slice(1)) {
    const headers = { host: host.replace("{port}", String(viewer.port)) }
    got.push([path, host, (await fetch("http://127.0.0.1:" + viewer.port + path, { headers })).status])
  }
}
console.log(JSON.stringify(got))
viewer.stop(true)
`

test("ビューワーは、Host が自分のアドレスとポートのリクエストにだけ答える", async () => {
  const own = ["127.0.0.1:{port}", "localhost:{port}"]
  const others = ["evil.example:{port}", "evil.example", "localhost", "127.0.0.1:1"]
  const child = Bun.spawn([process.execPath, "-e", scenario, ...own, ...others], { stdout: "pipe", stderr: "inherit" })
  const got = JSON.parse(await new Response(child.stdout).text())
  const expected = ["/", "/api/entries"].flatMap(path => [
    ...own.map(host => [path, host, 200]),
    ...others.map(host => [path, host, 403]),
  ])
  expect(got).toEqual(expected)
})

test("/api/timeline の期間は、指定が無いか読めなければ、終わりは今、始まりは終わりの 3 時間前", () => {
  const now = Date.UTC(2026, 10, 16, 12)
  expect(spanOf(new URLSearchParams(), now)).toEqual({
    from: "2026-11-16T09:00:00.000Z",
    to: "2026-11-16T12:00:00.000Z",
  })
  expect(spanOf(new URLSearchParams({ from: "2026-11-16T00:00:00Z", to: "bad" }), now)).toEqual({
    from: "2026-11-16T00:00:00.000Z",
    to: "2026-11-16T12:00:00.000Z",
  })
})
