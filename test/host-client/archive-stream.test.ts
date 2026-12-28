// プロジェクトのエクスポートとインポートの頼み（host-client/server-requests.ts と archive-stream.ts）: 進み具合の行・答え・やめる
import { expect, test } from "bun:test"
import { serverRequests } from "../../web/src/host-client/server-requests"
import type { ArchiveProgress } from "../../web/src/store/host-state"

const lines = (...rows: unknown[]) => rows.map(r => `${JSON.stringify(r)}\n`).join("")
const STEP: ArchiveProgress = { step: "checking", percent: 30 }

// 頼みに reply の HTTP レスポンスで答えるホスト（sent は頼まれた url と本文）
function hostOf(reply: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const sent: { url: string; body: unknown }[] = []
  const fetch = async (url: string, init?: RequestInit) => {
    sent.push({ url, body: init?.body })
    return reply(url, init)
  }
  const host = serverRequests({ fetch } as unknown as Parameters<typeof serverRequests>[0], {
    sendWrite: async () => null,
    sendWriteBody: (path, _type, body, signal) => fetch(path, { method: "POST", body, signal }).catch(() => null),
    updated: () => {},
    reloadWindow: () => {},
  })
  return { host, sent }
}

// 1 バイトずつ届く本文（行と、字の途中で切れても読める）
const byteByByte = (body: Uint8Array) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const b of body) c.enqueue(new Uint8Array([b]))
        c.close()
      },
    }),
  )

test("エクスポートは、進み具合の行を知らせ、答えの行の後ろをそのまま zip にする", async () => {
  const zip = new Uint8Array([80, 75, 10, 0, 255, 10])
  const head = new TextEncoder().encode(
    lines({ step: "exporting", percent: 0 }, { step: "exporting", percent: 90 }, { ok: true }),
  )
  const { host } = hostOf(() => byteByByte(new Uint8Array([...head, ...zip])))
  const told: ArchiveProgress[] = []
  const blob = await host.exportArchive("s", "i", { told: p => told.push(p) })
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(zip)
  expect(told.map(p => p.percent)).toEqual([0, 90])
})

test("答えの前に切れた返事・行えなかった答え・断られた頼みは、頼みごとの error にする", async () => {
  const cut = hostOf(() => new Response(lines(STEP)))
  await expect(cut.host.exportArchive("s", "i")).rejects.toMatchObject({ code: "E446" })
  await expect(cut.host.previewArchive(new Blob([]), {})).rejects.toMatchObject({ code: "E447" })
  await expect(cut.host.importArchive(new Blob([]), {}, false)).rejects.toMatchObject({ code: "E448" })
  const failed = hostOf(() => new Response(lines({ ok: false, error: "disk is full" })))
  await expect(failed.host.importArchive(new Blob([]), {}, false)).rejects.toMatchObject({
    code: "E448",
    params: { status: "disk is full" },
  })
  const refused = hostOf(() => new Response("", { status: 409 }))
  await expect(refused.host.exportArchive("s", "i")).rejects.toMatchObject({ code: "E446", params: { status: "409" } })
})

test("やめる頼みは同じ名前で送り、常駐が書き込みを始めていたら、インポートの答えを待つ", async () => {
  let answer = (_: string) => {}
  const { host, sent } = hostOf(url => {
    if (url === "api/archive/cancel") return new Response(JSON.stringify({ stopped: false }))
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(lines(STEP)))
          answer = text => {
            c.enqueue(new TextEncoder().encode(text))
            c.close()
          }
        },
      }),
    )
  })
  const cancel = new AbortController()
  const done = host.importArchive(new Blob([]), {}, true, { told: () => cancel.abort(), signal: cancel.signal })
  while (sent.length < 2) await new Promise(r => setTimeout(r, 0))
  const name = new URLSearchParams(sent[0]!.url.split("?")[1]).get("import")
  expect(name).toBeTruthy()
  expect(sent[1]).toEqual({ url: "api/archive/cancel", body: JSON.stringify({ import: name }) })
  // 書き込みを始めた後なら、入れ終えたと答える
  answer(lines({ ok: true }))
  expect(await done).toEqual({ ok: true })
})

test("常駐が止めたと答えたら、インポートの返事が届く前でも、送るのをやめて cancelled", async () => {
  const { host, sent } = hostOf((url, init) =>
    url === "api/archive/cancel"
      ? new Response(JSON.stringify({ stopped: true }))
      : new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
  )
  const cancel = new AbortController()
  const done = host.importArchive(new Blob([]), {}, false, { signal: cancel.signal })
  cancel.abort()
  expect(await done).toEqual({ ok: false, reason: "cancelled" })
  expect(sent.length).toBe(2)
})

test("zip の途中で切れたエクスポートは E446", async () => {
  const { host } = hostOf(
    () =>
      new Response(
        new ReadableStream({
          start: c => c.enqueue(new TextEncoder().encode(lines({ ok: true }))),
          pull: c => c.error(new Error("cut")),
        }),
      ),
  )
  await expect(host.exportArchive("s", "i")).rejects.toMatchObject({ code: "E446" })
})
