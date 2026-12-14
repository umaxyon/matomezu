// ブラウザの窓に頼む物（host-client/window-io.ts）: 画面と同じ所のファイルだけを読み、読めなければ投げる
import { afterEach, beforeEach, expect, test } from "bun:test"
import { browserWindowIo } from "../../web/src/host-client/window-io"

const realFetch = globalThis.fetch
const dom = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM
beforeEach(() => dom.setURL("http://localhost/"))
afterEach(() => {
  globalThis.fetch = realFetch
  dom.setURL("about:blank")
})

test("readFile は画面と同じ所の url を読み、別の所は読まずに断り（E451）、読めなければ投げる（E450）", async () => {
  const asked: string[] = []
  globalThis.fetch = (async (url: URL) => {
    asked.push(url.pathname)
    return url.pathname === "/api/assets/a1" ? new Response("png", { status: 200 }) : new Response("", { status: 404 })
  }) as unknown as typeof fetch
  const io = browserWindowIo()
  const readFile = (url: string) => io.readFile?.(url) ?? Promise.reject(new Error("no readFile"))
  expect(await (await readFile(`${location.origin}/api/assets/a1`)).text()).toBe("png")
  await expect(readFile("https://example.com/x.png")).rejects.toThrow(/E451/)
  await expect(readFile(`${location.origin}/api/assets/none`)).rejects.toThrow(/E450/)
  expect(asked).toEqual(["/api/assets/a1", "/api/assets/none"])
})
