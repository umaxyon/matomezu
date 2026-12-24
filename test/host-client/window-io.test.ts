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
    return url.pathname === "/api/assets/a1"
      ? new Response("png", { status: 200, headers: { "content-type": "image/png" } })
      : new Response("", { status: 404 })
  }) as unknown as typeof fetch
  const io = browserWindowIo()
  const readFile = (url: string) => io.readFile?.(url) ?? Promise.reject(new Error("no readFile"))
  expect(await (await readFile(`${location.origin}/api/assets/a1`)).text()).toBe("png")
  await expect(readFile("https://example.com/x.png")).rejects.toThrow(/E451/)
  await expect(readFile(`${location.origin}/api/assets/none`)).rejects.toThrow(/E450/)
  expect(asked).toEqual(["/api/assets/a1", "/api/assets/none"])
})

test("readFile は、アセット・追加プラグインのファイル・画面の静的なファイルだけを求め、API は形を変えて書いても求めない", async () => {
  const asked: string[] = []
  globalThis.fetch = (async (url: URL) => {
    asked.push(url.pathname)
    return new Response("x", { headers: { "content-type": "font/woff2" } })
  }) as unknown as typeof fetch
  const read = (path: string) => browserWindowIo().readFile?.(`${location.origin}${path}`)
  const files = [
    "/bird-x1.png",
    "/fonts/a.woff2",
    "/files/image/a.png",
    "/api/assets/a1",
    "/api/plugins/%40a%2Fb/files/img/a.png",
  ]
  for (const path of files) await read(path)
  const blob = `blob:${location.origin}/b1`
  expect(await (await browserWindowIo().readFile?.(blob))?.text()).toBe("x")
  expect(asked.pop()).toBe(new URL(blob).pathname)
  expect(asked).toEqual(files)
  for (const path of [
    "/api/data",
    "/cookie",
    "/draw",
    "/other/a.png",
    "/%61pi/data",
    "//api/data",
    "/x/..%2fapi/data",
    "/fonts%2f..%2fapi/data",
    "/api/assets/..%2fdata",
    "/api/assets/a1/x",
    "/api/plugins",
    "/api/plugins/a/ui.js",
    "/api/plugins/..%2f..%2fdata/files/x",
    "/api/developer-log",
    "/%zz",
  ])
    await expect(browserWindowIo().readFile?.(`${location.origin}${path}`)).rejects.toThrow(/E451/)
  expect(asked).toEqual(files)
})

test("readFile は、画像か字でない答えを渡さず、ほかへ移す答えを追わない", async () => {
  const redirects: unknown[] = []
  globalThis.fetch = (async (_: URL, init: RequestInit) => {
    redirects.push(init.redirect)
    return new Response("{}", { headers: { "content-type": "application/json" } })
  }) as unknown as typeof fetch
  await expect(browserWindowIo().readFile?.(`${location.origin}/x.png`)).rejects.toThrow(/E451/)
  expect(redirects).toEqual(["error"])
})
