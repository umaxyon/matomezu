// ペアリングのアクション: 頼みを載せる・受け入れる（頼みを消し、ペアリングしたホストを同じ書き込みで載せる）・断る・ペアリングしたホストを載せる・解く・つながったと記す。
// どれも利用者だけが行え、同じホスト id の物は 2 つ載らない。常駐が行う役は、役ごとに 1 つのアクションが名乗る
import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, USER } from "../../../web/src/core/actor"
import { checkCoreCatalog } from "../../../web/src/core/core-catalog-check"
import { hostActions } from "../../../web/src/core/hosts"
import { type PerformedIn, performIn, type World } from "../../../web/src/core/perform-world"
import { withCounters, withRecords } from "../../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PAIRED_HOST, PAIRING_REQUEST } from "../../../web/src/plugins/network"
import { cappedRallyLimitText } from "../../../web/src/plugins/network/pairing"
import { BUILTIN_PARTS, CORE_CATALOG } from "../../support"

const N = (id: string) => `@matomezu/network:${id}`
type Done = { ok: boolean; reason?: string; detail?: string; result?: Record<string, string> }
const AI: Actor = { kind: "ai", workroom: { id: "r1" } }
const B = "b".repeat(64)

function host() {
  let w: World = { pages: {}, folders: {}, settings: {}, annotations: {}, records: {}, counters: {} }
  let n = 0
  let now = "2026-11-23T00:00:00.000Z"
  const act = (actor: Actor, action: string, args: unknown, on?: { record: string }) => {
    const done = performIn(w, N(action), args, on, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now,
      today: "2026-11-23",
      actor,
    }) as PerformedIn
    if (done.ok)
      w = {
        ...w,
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done as unknown as Done
  }
  const all = (kind: typeof PAIRED_HOST.id | typeof PAIRING_REQUEST.id) =>
    Object.values(w.records[kind] ?? {}) as Record<string, string | number>[]
  const later = (at: string) => {
    now = at
  }
  return { act, all, later }
}

const request = { hostId: B, name: "win-lan", userName: "taro", addr: "192.168.11.20:7240", code: "482913" }

test("受け入れると、頼みが消えて、頼みの名前のままペアリングしたホストが載る", () => {
  const h = host()
  const put = h.act(USER, "pairing-request-add", request)
  expect(put.ok).toBe(true)
  expect(h.act(USER, "pairing-request-add", request).detail).toContain("waiting")
  const done = h.act(USER, "pairing-accept", {}, { record: put.result?.request as string })
  expect(done.ok).toBe(true)
  expect(h.all(PAIRING_REQUEST.id)).toEqual([])
  expect(h.all(PAIRED_HOST.id)).toEqual([
    {
      id: done.result?.pairedHost as string,
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
      pairedAt: "2026-11-23T00:00:00.000Z",
      lastConnectedAt: "2026-11-23T00:00:00.000Z",
      requests: "ask-user",
      listed: "listed",
      rallyLimit: 15,
      receiverPayloads: "not-accepted",
    },
  ])
})

test("ペアリング済みのホストからの頼みは受け入れられず、断ると頼みだけが消える", () => {
  const h = host()
  expect(h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" }).ok).toBe(true)
  expect(h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" }).ok).toBe(false)
  const put = h.act(USER, "pairing-request-add", request)
  const on = { record: put.result?.request as string }
  expect(h.act(USER, "pairing-accept", {}, on).detail).toContain("paired already")
  expect(h.act(USER, "pairing-decline", {}, on).ok).toBe(true)
  expect(h.all(PAIRING_REQUEST.id)).toEqual([])
  expect(h.all(PAIRED_HOST.id)).toHaveLength(1)
})

test("ペアリングを解くと消える。AI はどのアクションも行えない", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  for (const [action, args] of [
    ["pairing-request-add", request],
    ["paired-host-add", { hostId: "c".repeat(64), name: "w", userName: "", addr: "" }],
  ] as const)
    expect(h.act(AI, action, args).ok).toBe(false)
  expect(h.act(AI, "paired-host-remove", {}, { record: put.result?.pairedHost as string }).ok).toBe(false)
  expect(h.act(USER, "paired-host-remove", {}, { record: put.result?.pairedHost as string }).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)).toEqual([])
})

test("requests は既定で ask-user で、利用者だけが替えられる", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const on = { record: put.result?.pairedHost as string }
  expect(h.all(PAIRED_HOST.id)[0]?.requests).toBe("ask-user")
  expect(h.act(AI, "paired-host-requests-set", { requests: "as-user" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-requests-set", { requests: "other" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-requests-set", { requests: "as-user" }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)[0]?.requests).toBe("as-user")
})

test("receiverPayloads は既定で not-accepted で、利用者だけが替えられる", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const on = { record: put.result?.pairedHost as string }
  expect(h.all(PAIRED_HOST.id)[0]?.receiverPayloads).toBe("not-accepted")
  expect(h.act(AI, "paired-host-receiver-payloads-set", { receiverPayloads: "accepted" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-receiver-payloads-set", { receiverPayloads: "other" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-receiver-payloads-set", { receiverPayloads: "accepted" }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)[0]?.receiverPayloads).toBe("accepted")
})

test("listed は既定で listed で、利用者だけが替えられる", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const on = { record: put.result?.pairedHost as string }
  expect(h.all(PAIRED_HOST.id)[0]?.listed).toBe("listed")
  expect(h.act(AI, "paired-host-listed-set", { listed: "hidden" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-listed-set", { listed: "other" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-listed-set", { listed: "hidden" }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)[0]?.listed).toBe("hidden")
})

test("rallyLimit は既定で 15 で、利用者だけが 1 から 50 までに替えられる", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const on = { record: put.result?.pairedHost as string }
  expect(h.all(PAIRED_HOST.id)[0]?.rallyLimit).toBe(15)
  expect(h.act(AI, "paired-host-rally-limit-set", { rallyLimit: 3 }, on).ok).toBe(false)
  for (const bad of [0, 51, 2.5])
    expect(h.act(USER, "paired-host-rally-limit-set", { rallyLimit: bad }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-rally-limit-set", { rallyLimit: 50 }, on).ok).toBe(true)
  expect(h.act(USER, "paired-host-rally-limit-set", { rallyLimit: 1 }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)[0]?.rallyLimit).toBe(1)
})

test("つながったと記すと、最後につながった時刻だけが今になる。AI は行えない", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const id = put.result?.pairedHost as string
  h.later("2026-11-29T09:00:00.000Z")
  expect(h.act(AI, "paired-host-connected-mark", {}, { record: id }).ok).toBe(false)
  expect(h.act(USER, "paired-host-connected-mark", {}, { record: id }).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)).toMatchObject([
    { pairedAt: "2026-11-23T00:00:00.000Z", lastConnectedAt: "2026-11-29T09:00:00.000Z" },
  ])
})

test("つながったと記すとき、聞いた名前とアバターを書き直す。アバターの空は、アバターを外す", () => {
  const h = host()
  const put = h.act(USER, "paired-host-add", { hostId: B, name: "w", userName: "", addr: "" })
  const on = { record: put.result?.pairedHost as string }
  const avatar = "c".repeat(64)
  expect(h.act(USER, "paired-host-connected-mark", { name: "w2", userName: "taro", avatar }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)).toMatchObject([{ name: "w2", userName: "taro", avatar }])
  expect(h.act(USER, "paired-host-connected-mark", {}, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)).toMatchObject([{ name: "w2", userName: "taro", avatar }])
  expect(h.act(USER, "paired-host-connected-mark", { avatar: "not an asset" }, on).ok).toBe(false)
  expect(h.act(USER, "paired-host-connected-mark", { avatar: "" }, on).ok).toBe(true)
  expect(h.all(PAIRED_HOST.id)[0]).not.toHaveProperty("avatar")
})

test("常駐が行う役は、5 つとも network のアクションが名乗る", () => {
  expect(hostActions(CORE_CATALOG)).toEqual({
    "add-pairing-request": N("pairing-request-add"),
    "remove-pairing-request": N("pairing-decline"),
    "add-paired-host": N("paired-host-add"),
    "remove-paired-host": N("paired-host-remove"),
    "mark-paired-host-connected": N("paired-host-connected-mark"),
  })
})

test("役 paired-hosts の種類の requests は、常駐が読む値（ask-user・as-user）をちょうど受ける（違えば E130）", () => {
  const owner = BUILTIN_PARTS.subjects.find(s => s.role === "paired-hosts")
  if (!owner) throw new Error("役 paired-hosts の種類が無い")
  const codesWith = (requests: z.ZodType) =>
    checkCoreCatalog({
      ...BUILTIN_PARTS,
      subjects: BUILTIN_PARTS.subjects.map(s =>
        s === owner ? { ...s, record: z.strictObject({ ...s.record.shape, requests }) } : s,
      ),
    }).map(p => p.code)
  expect(checkCoreCatalog(BUILTIN_PARTS).map(p => p.code)).not.toContain("E130")
  expect(codesWith(z.enum(["ask-user"]))).toContain("E130")
  expect(codesWith(z.string())).toContain("E130")
})

test("AI ラリーの回数を打っている途中の字は、上限を超える数だけ上限の数の字になる", () => {
  expect(cappedRallyLimitText("60")).toBe("50")
  for (const text of ["50", "6", "0", ""]) expect(cappedRallyLimitText(text)).toBe(text)
})
