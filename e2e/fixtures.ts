// e2e の test: ワーカーごとに常駐（ビルドタグ e2e の matomezu serve。空の matomezu 保管庫フォルダ）を 1 つ立て、テストごとに、テストの用意の口で
// 常駐を空にしてから books（既定は SAMPLE_BOOKS）を置く。画面と実行ファイルは global-setup.ts が 1 度だけ作る。
// ポートは常駐が空いている物を選ぶ（同時に流れているほかの e2e の常駐につながない）
import { spawn } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { resolve } from "node:path"
import { type BrowserContext, test as base, type Page } from "@playwright/test"
import { SAMPLE_BOOKS } from "../test/sample-books"
import { throttleCPU, watchStoppedViews } from "./helpers/watch"

// test のほか（expect・Page など）は Playwright のまま
export * from "@playwright/test"

// ワーカーの常駐（画面を開く URL）
type Host = { url: string }

// ワーカーの常駐の matomezu 保管庫フォルダ
const homeOf = (worker: number) => resolve(`e2e/.home-${worker}`)

// 常駐が matomezu 保管庫フォルダに書いた、つなぎ方（無ければ undefined）
const serverIn = (home: string): { url: string; token: string; pid: number } | undefined => {
  try {
    return JSON.parse(readFileSync(`${home}/server.json`, "utf8"))
  } catch {
    return undefined
  }
}

// AI と CLI の入口に付ける合言葉（いま流れているテストのワーカーの常駐が、matomezu 保管庫フォルダに書いたもの）
export const aiAuth = () => ({
  Authorization: `Bearer ${serverIn(homeOf(test.info().workerIndex))!.token}`,
})

// 参加が確定してワークルームに入っている AI の合言葉と参加の id のヘッダ（AI はアクションを — ブックを変える・郵便を送るなども — 参加が確定してワークルームに入るまで使えない）。
// 常駐の用意の口で参加者を 1 人置く（郵便は送らない）
export const joinedAiAuth = async () => {
  const server = serverIn(homeOf(test.info().workerIndex))!
  const made = await fetch(`${server.url}/api/joined-ai-for-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  if (!made.ok) throw new Error(`joined-ai-for-test: ${made.status} ${await made.text()}`)
  const { participant } = (await made.json()) as { participant: string }
  return { ...aiAuth(), "X-Matomezu-Participant": participant }
}

// ワーカーごとの Playwright の option（playwright.config.ts の use で渡す）
export type HostOptions = { hostArgs: string[] }
// テストごとの Playwright の option
export type TestOptions = { enabledPlugins: readonly string[]; settings: Readonly<Record<string, unknown>> }

// 常駐 host の画面 cookie を受け取るコード（テストの用意の口でもらう。本物の /cookie に渡すと、1 度だけ画面 cookie を受け取れる）
export const cookieCode = async (host: Host): Promise<string> => {
  const made = await fetch(`${host.url}/api/cookie-code-for-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  if (!made.ok) throw new Error(`cookie-code-for-test: ${made.status} ${await made.text()}`)
  return ((await made.json()) as { code: string }).code
}

// ブラウザ（context）を常駐の画面 cookie を持たせる（コードをもらい、本物の /cookie を通って cookie を受け取る）
const giveCookie = async (host: Host, context: BrowserContext) => {
  const done = await context.request.get(`${host.url}/cookie?code=${await cookieCode(host)}`)
  if (!done.ok()) throw new Error(`cookie: ${done.status()}`)
}

export const test = base.extend<
  {
    books: readonly object[]
    outsidePages: readonly object[]
    enabledPlugins: readonly string[]
    settings: Readonly<Record<string, unknown>>
    reset: undefined
    withCookie: undefined
    newPage: () => Promise<Page>
    newVisitorPage: () => Promise<Page>
  },
  HostOptions & { host: Host }
>({
  // 常駐の serve に足す引数（追加プラグインのフォルダを入れる --plugin など）
  hostArgs: [[], { option: true, scope: "worker" }],
  // 有効にしておく追加プラグインの id（足した追加プラグインは、利用者が有効にするまで無効）
  enabledPlugins: [[], { option: true }],
  // テストが始まるときの利用者の設定（有効の並びは enabledPlugins で置く）
  settings: [{}, { option: true }],
  host: [
    async ({ hostArgs }, use, info) => {
      const home = homeOf(info.workerIndex)
      rmSync(home, { recursive: true, force: true })
      const serve = spawn(resolve("e2e/.matomezu"), ["serve", "--port", "0", "--web", "e2e/.dist", ...hostArgs], {
        env: { ...process.env, MATOMEZU_HOME: home },
        stdio: ["ignore", "ignore", "inherit"],
      })
      // 立てた serve が自分のフォルダに書いたつなぎ方を待つ（pid で、ほかの常駐の物でないと確かめる）
      // 画面の入口は画面 cookie を持つブラウザにしか答えないので、合言葉の入口（/api/ping）で確かめる
      const answering = async (url: string, token: string) =>
        fetch(`${url}/api/ping`, { headers: { Authorization: `Bearer ${token}` } }).then(
          r => r.ok,
          () => false,
        )
      for (;;) {
        if (serve.exitCode !== null) throw new Error(`matomezu serve stopped (${serve.exitCode})`)
        const server = serverIn(home)
        const url = server && server.pid === serve.pid ? server.url.replace(/\/$/, "") : undefined
        if (url && server && (await answering(url, server.token))) {
          await use({ url })
          break
        }
        await new Promise(r => setTimeout(r, 50))
      }
      serve.kill()
    },
    // 常駐を立てる時間は、ワーカーの最初のテストの持ち時間（30 秒）に数えず、別に持つ（重いときは、立つだけで 30 秒を超えることがある）
    { scope: "worker", timeout: 60_000 },
  ],
  baseURL: async ({ host }, use) => use(host.url),
  // テストが始まるときに常駐に置くブック
  books: [SAMPLE_BOOKS, { option: true }],
  // テストが始まるときに常駐の書庫ホームに置く、ブックの外のページ
  outsidePages: [[], { option: true }],
  // テストごとのブラウザ（context）を、常駐の画面 cookie を持たせる
  withCookie: [
    async ({ host, context }, use) => {
      await giveCookie(host, context)
      await use(undefined)
    },
    { auto: true },
  ],
  // 別のブラウザ（画面 cookie を持つ新しい窓）を開く。複数の窓を使うテストが、browser.newPage() の代わりに使う
  newPage: async ({ host, browser }, use) => {
    const watched: (() => void)[] = []
    await use(async () => {
      const context = await browser.newContext()
      await giveCookie(host, context)
      const page = await context.newPage()
      watched.push(watchStoppedViews(page))
      await throttleCPU(page)
      return page
    })
    for (const check of watched) check()
  },
  // ビジターの画面 cookie を持つ別のブラウザで、ビジターの窓を開く
  newVisitorPage: async ({ host, browser }, use) => {
    const watched: (() => void)[] = []
    await use(async () => {
      const context = await browser.newContext()
      const done = await context.request.get(`${host.url}/api/visitor-cookie-for-test`)
      if (!done.ok()) throw new Error(`visitor-cookie-for-test: ${done.status()}`)
      const page = await context.newPage()
      watched.push(watchStoppedViews(page))
      await throttleCPU(page)
      return page
    })
    for (const check of watched) check()
  },
  page: async ({ page }, use) => {
    const check = watchStoppedViews(page)
    await throttleCPU(page)
    await use(page)
    check()
  },
  reset: [
    async ({ host, books, outsidePages, settings, enabledPlugins }, use, info) => {
      // バックアップの設定はデータベースの外にあり、reset-for-test では消えない
      rmSync(resolve(homeOf(info.workerIndex), "backup.json"), { force: true })
      const done = await fetch(`${host.url}/api/reset-for-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ books, outsidePages, settings, enabledPlugins }),
      })
      if (!done.ok) throw new Error(`reset-for-test: ${done.status} ${await done.text()}`)
      await use(undefined)
    },
    { auto: true },
  ],
})
