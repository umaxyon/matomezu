// AI の新しい版の見回りの結果から、知らせる事を選ぶ
import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { untold, updatesWatch, type WatchState } from "../../scripts/ai-updates"
import { ackResults, MANAGER, results } from "../../scripts/request-store"

type Found = NonNullable<WatchState["report"]>["found"][number]

const NOW = Date.parse("2027-01-10T00:00:00Z")
const HOUR = 60 * 60_000
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString()

const found = (over: Partial<Found> = {}): Found => ({
  id: "codex-terminal-linux",
  ai: "Codex",
  ui: "terminal",
  os: "linux",
  version: "0.181.0",
  state: "ok",
  namesMark: "a",
  since: ago(1),
  ...over,
})
const state = (list: Found[], over: Partial<WatchState> = {}): WatchState => ({
  tried: ago(2),
  since: ago(500),
  told: [],
  report: { at: ago(1), commit: "c", found: list },
  ...over,
})

test("通った物と、版だけを見る物は知らせない", () => {
  expect(untold(state([found(), found({ id: "b", state: "version" })]), NOW)).toEqual({ told: [] })
})

test("名前が消えたら 1 回だけ知らせ、版か消えた名前が変わればまた知らせる", () => {
  const gone = found({ state: "missing", missing: ["thread/queue/add"] })
  const first = untold(state([gone]), NOW)
  expect(first.text).toContain("Codex（端末版、Linux）0.181.0: 名前が見つからない: thread/queue/add")
  expect(untold(state([gone], { told: first.told }), NOW).text).toBeUndefined()
  for (const next of [{ version: "0.182.0" }, { missing: ["turn_trigger"] }])
    expect(untold(state([{ ...gone, ...next }], { told: first.told }), NOW).text).toBeDefined()
})

test("取れないのは、2 日続いたら 1 回だけ知らせる", () => {
  const lost = (hours: number) => found({ state: "unreadable", version: undefined, why: "503", since: ago(hours) })
  expect(untold(state([lost(47)]), NOW).text).toBeUndefined()
  const told = untold(state([lost(49)]), NOW)
  expect(told.text).toContain("503")
  expect(untold(state([lost(49)], { told: told.told }), NOW).text).toBeUndefined()
})

test("消えた名前を知らせたあと、1 日だけ取れなくても、戻ったときにまた知らせない", () => {
  const gone = found({ state: "missing", missing: ["turn_trigger"] })
  const first = untold(state([gone]), NOW)
  const lost = untold(state([found({ state: "unreadable" })], { told: first.told }), NOW)
  expect(lost.text).toBeUndefined()
  expect(untold(state([gone], { told: lost.told }), NOW).text).toBeUndefined()
  // 直れば印を忘れ、また消えたら知らせる
  expect(untold(state([found()], { told: first.told }), NOW).told).toEqual([])
})

test("確かめた版だけで働く所に、新しい版が出たら知らせる", () => {
  expect(untold(state([found({ known: "1.5.5" })]), NOW).text).toContain("1.5.5")
})

test("見回りが 3 日止まったら知らせる。始めたばかりで結果が無い間は待つ", () => {
  const old = { at: ago(73), commit: "c", found: [found()] }
  expect(untold(state([], { report: old }), NOW).text).toContain("ai-updates.yml")
  expect(untold(state([], { report: undefined, since: ago(71) }), NOW).text).toBeUndefined()
  expect(untold(state([], { report: undefined, since: ago(73) }), NOW).text).toBeDefined()
})

let common = ""
beforeEach(() => {
  common = mkdtempSync(join(tmpdir(), "ai-updates-test-"))
})
afterEach(() => rmSync(common, { recursive: true, force: true }))

test("1 時間に 1 度だけ読みに行き、知らせを main_manager 宛てに置く", async () => {
  const asked: (number | undefined)[] = []
  const report = { at: ago(1), commit: "c", found: [found({ state: "missing", missing: ["turn_trigger"] })] }
  const read = async (_: string, had?: WatchState) => {
    asked.push(had?.run)
    return had?.run === 7 ? {} : { run: 7, report }
  }
  await updatesWatch(common, "/main", [read], NOW)
  await updatesWatch(common, "/main", [read], NOW + HOUR / 2)
  await updatesWatch(common, "/main", [read], NOW + HOUR)
  expect(asked).toEqual([undefined, 7])
  expect(
    results(common)
      .map(r => r.to)
      .sort(),
  ).toEqual([MANAGER, "qa1_haiku"])
})

test("表を作れなくても、知らせた印を残し、同じ知らせを繰り返さない", async () => {
  const broken = {
    at: ago(1),
    commit: "c",
    found: [found({ state: "missing", missing: ["a"], ai: null as unknown as string })],
  }
  await expect(updatesWatch(common, "/main", [async () => ({ run: 1, report: broken })], NOW)).rejects.toThrow()
  await updatesWatch(common, "/main", [async () => ({})], NOW + 1)
  expect(results(common).map(r => r.to)).toEqual([MANAGER])
})

test("表の書き直しは、中身が変わったときだけ、いちばん新しい 1 つを頼む", async () => {
  const asks = () => results(common).filter(r => r.to === "qa1_haiku")
  let run = 0
  const patrol = (version: string, now: number) =>
    updatesWatch(
      common,
      "/main",
      [async () => ({ run: ++run, report: { at: ago(-run), commit: `c${run}`, found: [found({ version })] } })],
      now,
    )
  await patrol("1.0", NOW)
  const [first] = asks()
  await patrol("1.0", NOW + HOUR)
  expect(asks()).toEqual(first ? [first] : [])
  await patrol("2.0", NOW + 2 * HOUR)
  expect(asks()).toHaveLength(1)
  expect(asks()[0]?.id).not.toBe(first?.id)
  ackResults(
    common,
    asks().map(r => r.id),
  )
  await patrol("2.0", NOW + 3 * HOUR)
  expect(asks()).toEqual([])
})

test("読めなかった回も時刻を進め、続けて読みに行かない", async () => {
  let asked = 0
  const read = async () => {
    asked++
    throw new Error("gh が無い")
  }
  await expect(updatesWatch(common, "/main", [read], NOW)).rejects.toThrow("gh が無い")
  await updatesWatch(common, "/main", [read], NOW + 1)
  expect(asked).toBe(1)
  // 読めないままなら、止まったのと同じに知らせる
  await expect(updatesWatch(common, "/main", [read], NOW + 73 * HOUR)).rejects.toThrow()
  expect(results(common)).toHaveLength(1)
})

const windows = (over: Partial<Found> = {}) => found({ id: "codex-terminal-windows", os: "windows", ...over })
const ran = (failed: ("reopen" | "clear")[], version = "0.181.0") => ({
  "codex-terminal-windows": { version, failed, at: ago(1), commit: "abcdef0", mark: "a" },
})

test("GitHub での通しの不合格は、版か落ちた段が変わるまで 1 回だけ知らせる", () => {
  const first = untold(state([windows()], { runs: ran(["reopen"]) }), NOW)
  expect(first.text).toContain("「開き直しのあと」が不合格")
  const again = (runs: WatchState["runs"]) => untold(state([windows()], { runs, told: first.told }), NOW).text
  expect(again(ran(["reopen"]))).toBeUndefined()
  expect(again(ran(["clear"]))).toContain("クリアのあと")
  expect(again(ran([]))).toBeUndefined()
})

test("新しい版が出て 3 日たっても通しの結果が無ければ知らせる。待ち始めたばかりのときと、GitHub で流さない環境は知らせない", () => {
  const told = (since: number, waiting: number, over: Partial<WatchState> = {}) =>
    untold(state([windows({ since: ago(since) })], { runsSince: ago(waiting), ...over }), NOW).text
  expect(told(73, 500, { runs: ran([], "0.180.0") })).toContain("通しの結果が無い")
  expect(told(71, 500)).toBeUndefined()
  expect(told(500, 1)).toBeUndefined()
  expect(told(73, 500, { runs: ran([]) })).toBeUndefined()
  expect(untold(state([found({ since: ago(500) })], { runsSince: ago(500) }), NOW).text).toBeUndefined()
})

test("見回りの結果が読めなくても、通しの結果は残す", async () => {
  const broken = async () => {
    throw new Error("gh")
  }
  const good = async (_: string, had?: WatchState) => (had ? {} : { runsRun: 3, runs: ran([]) })
  await expect(updatesWatch(common, "/main", [broken, good], NOW)).rejects.toThrow("gh")
  const seen: (number | undefined)[] = []
  const look = async (_: string, had?: WatchState) => {
    seen.push(had?.runsRun)
    return {}
  }
  await updatesWatch(common, "/main", [look], NOW + HOUR)
  expect(seen).toEqual([3])
})

test("未対応の段が落ちても知らせず、通るようになったら 1 回だけ知らせる", () => {
  const with_ = (over: object) => ({ "codex-terminal-windows": { ...ran([])["codex-terminal-windows"], ...over } })
  expect(untold(state([windows()], { runs: with_({ unsupported: ["clear"] }) }), NOW).text).toBeUndefined()
  const first = untold(state([windows()], { runs: with_({ works: ["clear"] }) }), NOW)
  expect(first.text).toContain("未対応と見ていた「クリアのあと」が、通しで通った")
  expect(untold(state([windows()], { runs: with_({ works: ["clear"] }), told: first.told }), NOW).text).toBeUndefined()
  // そのあとの新しい版の結果が出なければ、それは知らせる
  const old = with_({ works: ["clear"], version: "0.180.0" })
  expect(
    untold(state([windows({ since: ago(73) })], { runsSince: ago(500), runs: old, told: first.told }), NOW).text,
  ).toContain("通しの結果が無い")
})
