// ホストのエンジンの入口（常駐が呼ぶグローバル関数）のうち、レコードと郵便の物
import { expect, test } from "bun:test"
import "../../web/src/engine/engine"

const MAIL = "@matomezu/base:mail"
const engine = globalThis as unknown as {
  matomezuPerform(input: string): string
  matomezuActionNeeds(action: string, args: string): string
  matomezuAiRows(kind: string, records: string): string
}
const letter = (n: number, seen = false) => ({
  id: `m${n}`,
  mail: "@matomezu/base:letter",
  senderKind: "ai",
  from: "a",
  sentAt: "2026-11-12T00:00:00.000Z",
  props: { title: `t${n}`, body: "" },
  order: n,
  ...(seen ? { seenAt: "2026-11-12T00:00:00.000Z" } : {}),
})
// 200 通の郵便（m1 だけ見た）。AI が 1 通送ると、上限を守るために m1 が消える
const full = () => Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`m${i + 1}`, letter(i + 1, i === 0)]))
const send = (watchedRecords?: Record<string, string[]>) =>
  JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: [
          {
            action: "@matomezu/base:mail-send",
            args: { from: "a", title: "new" },
            ids: ["newmail001"],
            now: "2026-11-12T00:00:00.000Z",
          },
        ],
        settings: {},
        records: { [MAIL]: full() },
        counters: { [MAIL]: { mail: 201 } },
        actor: { kind: "ai", workroom: "room" },
        ...(watchedRecords ? { watchedRecords } : {}),
      }),
    ),
  )

test("エンジンは 1 回のアクションで変えたレコードの全部を records で返し、進めた番号を counters で返す", () => {
  const out = send()
  expect(out).toMatchObject({
    ok: true,
    records: [
      { subject: MAIL, id: "newmail001", record: { id: "newmail001", order: 201 } },
      { subject: MAIL, id: "m1", record: "removed" },
    ],
    counters: { [MAIL]: { mail: 202 } },
  })
})

test("エンジンの編集ロックは、変えるレコードの全部にかかる（宛先でない、消す郵便を利用者が直していても being-edited）", () => {
  expect(send({ [MAIL]: ["m1"] })).toEqual({ ok: false, reason: "being-edited", at: 0 })
  expect(send({ [MAIL]: ["m2"] })).toMatchObject({ ok: true })
})

test("ActionNeeds は対象の種類（ほかに読むレコードは、行う間に読み口から引く）と、readsLibrary が引数から答えた読む物の id（引数が合わなければ空）と、番号の表を渡す種類（対象と writes のうち番号を振る物）を返す", () => {
  const needs = (action: string, args: unknown) =>
    JSON.parse(engine.matomezuActionNeeds(action, args === undefined ? "" : JSON.stringify(args)))
  const proposal = { from: "a", title: "t", book: "b1", changes: [{ action: "x", args: {} }] }
  const mail = { subject: MAIL, names: false, counted: [MAIL] }
  expect(needs("@matomezu/base:proposal-send", proposal)).toEqual({ ...mail, entries: ["b1"] })
  expect(needs("@matomezu/base:proposal-send", { book: "b1" })).toEqual({ ...mail, entries: [] })
  // 上書きの移動を頼むときは、書庫の名前の全部と、動かす物の中身
  const change = { action: "@matomezu/base:entry-move-over", args: { entry: "p1", into: "f1", replaces: "p2" } }
  expect(needs("@matomezu/base:proposal-ask", { from: "a", title: "t", body: "b", change })).toEqual({
    ...mail,
    names: true,
    entries: ["p1"],
  })
  expect(needs("@matomezu/base:mail-seen", {})).toEqual({ ...mail, entries: [] })
  // アンサーシートを開くアクションは、writes に書いた郵便の番号の表も受ける
  expect(needs("@matomezu/base:answer-sheet-open", { book: "b1", binder: "q" })).toEqual({
    subject: "@matomezu/base:answer-sheet",
    entries: ["b1"],
    names: false,
    counted: [MAIL],
  })
  expect(needs("@matomezu/base:book-create", undefined)).toEqual({
    subject: null,
    entries: [],
    names: false,
    counted: [],
  })
  // 利用者の設定が対象のアクションは、書庫から名前だけを読む
  expect(needs("@matomezu/base:settings-set", { values: {} })).toEqual({
    subject: null,
    entries: [],
    names: true,
    counted: [],
  })
})

test("AiRows は受けた順のまま、郵便の一覧の行（種類が添えるフィールドと題。中身は見せない）を返す", () => {
  const records = [letter(3), { ...letter(1), seenAt: "t" }]
  const rows = JSON.parse(engine.matomezuAiRows(MAIL, JSON.stringify(records)))
  expect(rows.map((m: { id: string }) => m.id)).toEqual(["m3", "m1"])
  expect(rows[0]).toMatchObject({ mail: "@matomezu/base:letter", from: expect.any(String), brief: expect.any(String) })
  expect(rows[1].seenAt).toBe("t")
  expect(rows.some((m: object) => "props" in m)).toBe(false)
  expect(engine.matomezuAiRows("@ex/none:x", "[]")).toBe("null")
})

test("エンジンはブックを作ると、書庫ホームの行に置き場所を書いて返す（変わったブックと作った物には、書庫ホームを入れない）。書庫ホームの行が無ければ断る", () => {
  const home = { folderRole: "home", id: "library-home", lineup: [{ kind: "folder", id: "old" }] }
  const old = { folderRole: "folder", id: "old", title: "旧ブック", lineup: [] }
  const create = (folders: unknown[]) =>
    JSON.parse(
      engine.matomezuPerform(
        JSON.stringify({
          actions: [
            {
              action: "@matomezu/base:book-create",
              args: { title: "新", into: "library-home" },
              ids: ["newbook01"],
              now: "2026-11-12T00:00:00.000Z",
            },
          ],
          settings: {},
          pages: [],
          folders,
          actor: { kind: "user" },
        }),
      ),
    )
  const out = create([home, old])
  expect(out).toMatchObject({ ok: true, books: ["newbook01"], created: ["newbook01"] })
  expect(out.folders).toContainEqual({
    id: "library-home",
    row: { ...home, lineup: [{ kind: "book", id: "newbook01" }, ...home.lineup] },
  })
  expect(create([old])).toMatchObject({ ok: false })
})
