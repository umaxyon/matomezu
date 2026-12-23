// 常駐とつなぐホストクライアント（server.ts）: 窓が訳を持たない言語に変わったら、常駐に確かめてから窓を読み直す
import { expect, test } from "bun:test"
import type { newStore } from "../support"
import { connected, fakeServer, flush } from "./fake-server"

const LANG = "@matomezu/base:lang"
const KO = "@matomezu/language-ko:ko"
const settingsOf = (lang: string, mark: { client?: string; seq?: number } = {}) => ({
  books: [],
  pages: [],
  folders: [],
  settings: { [LANG]: lang },
  ...mark,
})

async function opened() {
  const server = await connected(fakeServer(), { lang: "ja" })
  server.stop()
  server.host.connect(server.store, lang => lang === "ko")
  return server
}
const choose = (store: ReturnType<typeof newStore>, lang: string) =>
  store.actions.perform("@matomezu/base:settings-set", { values: { [LANG]: lang } })

test("この窓で言語を変えると、常駐が確かめてから 1 回だけ読み直す", async () => {
  const { store, emit, reloads } = await opened()
  choose(store, KO)
  await flush()
  expect(store.state.getState().lang).toBe("ko")
  expect(reloads()).toBe(0)
  emit("changed", settingsOf(KO, { client: "c1", seq: 1 }))
  emit("ack", { seq: 1, ok: true, reason: "" })
  expect(reloads()).toBe(1)
})

test("常駐が断れば、言語が戻り、読み直さない", async () => {
  const { store, emit, reloads } = await opened()
  choose(store, KO)
  await flush()
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  await flush()
  expect(store.state.getState().lang).toBe("ja")
  expect(reloads()).toBe(0)
})

test("ほかの窓が変えた言語でも読み直す。訳を持つ言語なら読み直さない", async () => {
  const { emit, reloads } = await opened()
  emit("changed", settingsOf("matomezu:en", { client: "c2", seq: 1 }))
  expect(reloads()).toBe(0)
  emit("changed", settingsOf(KO, { client: "c2", seq: 2 }))
  expect(reloads()).toBe(1)
})

test("窓の中だけの書き込みの間は読み直さず、終わってから読み直す", async () => {
  const { store, emit, reloads } = await opened()
  store.startWindowOnly()
  emit("changed", settingsOf(KO, { client: "c2", seq: 1 }))
  expect(reloads()).toBe(0)
  store.dropWindowOnly()
  expect(reloads()).toBe(1)
})
