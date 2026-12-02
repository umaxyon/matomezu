// ホストの読み口 hostSourceOrEmpty（engine/records.ts）: ホストが口を置いていればそこから引き、無ければレコードが 1 件も無い読み口

import { afterEach, expect, test } from "bun:test"
import { hostSourceOrEmpty } from "../../web/src/engine/records"

const host = globalThis as {
  matomezuHostRecord?: (subject: string, id: string) => string
  matomezuHostFind?: (subject: string, where: string, keysOnly: boolean) => string
}

afterEach(() => {
  delete host.matomezuHostRecord
  delete host.matomezuHostFind
})

test("ホストが口を置いていなければ、どのレコードも無い", () => {
  const source = hostSourceOrEmpty()
  expect(source.byId("s", "a")).toBeUndefined()
  expect(source.candidates("s", [])).toEqual({})
})

test("ホストが口を置いていれば、レコードをホストから引く", () => {
  host.matomezuHostRecord = (subject, id) => (subject === "s" && id === "a" ? JSON.stringify({ n: 1 }) : "")
  host.matomezuHostFind = () => JSON.stringify({ a: { record: { n: 1 } } })
  const source = hostSourceOrEmpty()
  expect(source.byId("s", "a")).toEqual({ n: 1 })
  expect(source.candidates("s", [])).toEqual({ a: { n: 1 } })
})
