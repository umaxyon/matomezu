// AI の新しい版の見回り: 名前の一覧がコードと合っているか、名前が消えた・取れない・変わらないを分けるか
import { afterEach, beforeEach, expect, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Found, look } from "../../eval/environments/updates/check"
import { tgz } from "../../eval/environments/updates/open"
import { Search } from "../../eval/environments/updates/search"
import { TARGETS, type Target } from "../../eval/environments/updates/targets"

const REPO = resolve(import.meta.dir, "../..")

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "updates-test-"))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("探す名前は、どれも matomezu のコードに今も在る", () => {
  const gone = TARGETS.flatMap(t =>
    t.depends.flatMap(d => {
      const code = readFileSync(join(REPO, d.file), "utf8")
      return d.names.filter(n => !code.includes(n)).map(n => `${t.id}: ${d.file} に ${n} が無い`)
    }),
  )
  expect([...new Set(gone)]).toEqual([])
})

test("見に行く所の id は重ならず、開く物には探す名前が在る", () => {
  expect(new Set(TARGETS.map(t => t.id)).size).toBe(TARGETS.length)
  for (const t of TARGETS) expect([t.id, t.open ? t.depends.length > 0 : Boolean(t.why)]).toEqual([t.id, true])
})

test("確かめた版をコードから読める", () => {
  const known = TARGETS.filter(t => t.known).map(t => t.known?.(REPO))
  expect(known.length).toBeGreaterThan(0)
  for (const v of known) expect(v).toMatch(/^\d+\.\d+\.\d+-R[\d.]+$/)
})

// 偽の配布物。bin/tool に names を書く
function pack(names: string[], file = "bin/tool"): string {
  const from = mkdtempSync(join(dir, "pack-"))
  mkdirSync(join(from, "bin"))
  writeFileSync(join(from, file), `\0${names.join("\0")}\0`)
  const out = `${from}.tgz`
  expect(Bun.spawnSync(["tar", "-czf", out, "-C", from, "bin"]).success).toBe(true)
  return out
}

const target = (over: Partial<Target> = {}): Target => ({
  id: "fake-terminal-linux",
  ai: "Fake",
  ui: "terminal",
  os: "linux",
  release: async () => ({ version: "2", url: "https://example.invalid/2" }),
  open: tgz("*/tool"),
  depends: [{ file: "a.go", names: ["thread/queue/add", "turn_trigger"] }],
  ...over,
})
const from = (file: string) => async (_: string, to: string) => cpSync(file, to)

test("名前が全部在れば ok、1 つ消えれば、その名前を挙げる", async () => {
  const all = await look(target(), undefined, "t1", REPO, from(pack(["thread/queue/add", "turn_trigger"])))
  expect(all).toMatchObject({ state: "ok", version: "2", since: "t1" })
  const one = await look(target(), undefined, "t1", REPO, from(pack(["thread/queue/add"])))
  expect(one).toMatchObject({ state: "missing", missing: ["turn_trigger"] })
})

test("目当てのファイルが無い・開けない・版を読めないのは、名前が無いのと分ける", async () => {
  const moved = await look(target(), undefined, "t1", REPO, from(pack(["turn_trigger"], "bin/other")))
  expect(moved.state).toBe("unreadable")
  expect(moved.missing).toBeUndefined()
  const broken = join(dir, "broken")
  writeFileSync(broken, "not an archive")
  expect((await look(target(), undefined, "t1", REPO, from(broken))).state).toBe("unreadable")
  const release = async () => {
    throw new Error("503")
  }
  const silent = await look(target({ release }), undefined, "t1", REPO)
  expect(silent).toMatchObject({ state: "unreadable", why: expect.stringContaining("503") })
  expect(silent.version).toBeUndefined()
})

test("途中で切れた配布物は、名前が消えたと見ない", async () => {
  // 縮まない中身にして、切れても前の方は読める大きさにする
  const from1 = mkdtempSync(join(dir, "big-"))
  mkdirSync(join(from1, "bin"))
  writeFileSync(
    join(from1, "bin/tool"),
    Buffer.concat([crypto.getRandomValues(Buffer.alloc(60_000)), Buffer.from("turn_trigger")]),
  )
  const whole = `${from1}.tgz`
  expect(Bun.spawnSync(["tar", "-czf", whole, "-C", from1, "bin"]).success).toBe(true)
  const cut = join(dir, "cut.tgz")
  writeFileSync(cut, readFileSync(whole).subarray(0, 40_000))
  const f = await look(target(), undefined, "t1", REPO, from(cut))
  expect(f).toMatchObject({ state: "unreadable", why: expect.stringContaining("終わりまで読めない") })
})

test("版が替わりながら取れない日が続けば、取れなくなった時刻を引き継ぐ", async () => {
  const get = async () => {
    throw new Error("404")
  }
  const at = (version: string) => target({ release: async () => ({ version, url: "x" }) })
  const first = await look(at("1"), undefined, "t1", REPO, get)
  expect(await look(at("2"), first, "t2", REPO, get)).toMatchObject({ state: "unreadable", version: "2", since: "t1" })
})

test("版も名前の一覧も同じなら取り直さず、取れなかった物・変わった物は取り直す", async () => {
  const good = pack(["thread/queue/add", "turn_trigger"])
  let got = 0
  const get = async (_: string, to: string) => {
    got++
    cpSync(good, to)
  }
  const first = await look(target(), undefined, "t1", REPO, get)
  expect(await look(target(), first, "t2", REPO, get)).toEqual(first)
  expect(got).toBe(1)
  const failed: Found = { ...first, state: "unreadable" }
  expect(await look(target(), failed, "t2", REPO, get)).toMatchObject({ state: "ok", since: "t2" })
  await look(target({ depends: [{ file: "a.go", names: ["turn_trigger"] }] }), first, "t2", REPO, get)
  await look(target({ release: async () => ({ version: "3", url: "x" }) }), first, "t2", REPO, get)
  expect(got).toBe(4)
})

test("版だけを見る物と、確かめた版と違う物", async () => {
  const only = await look(target({ open: undefined, why: "開けない", depends: [] }), undefined, "t1", REPO)
  expect(only).toMatchObject({ state: "version", version: "2", why: "開けない" })
  const good = from(pack(["thread/queue/add", "turn_trigger"]))
  expect((await look(target({ known: () => "1" }), undefined, "t1", REPO, good)).known).toBe("1")
  expect((await look(target({ known: () => "2" }), undefined, "t1", REPO, good)).known).toBeUndefined()
})

test("ASCII でない名前も、塊のどこで切れても見つける", () => {
  const all = Buffer.from("xxCompacting…yy")
  for (let at = 1; at < all.length; at++) {
    const s = new Search(["Compacting…"])
    s.push(all.subarray(0, at))
    s.push(all.subarray(at))
    expect([at, ...s.missing]).toEqual([at])
  }
})

test("塊の境目にまたがる名前を見つけ、別のファイルとはつなげない", () => {
  const s = new Search(["turn_trigger"])
  s.push(Buffer.from("xxturn_"))
  s.push(Buffer.from("trigger"))
  expect([...s.missing]).toEqual([])
  const two = new Search(["turn_trigger"])
  two.push(Buffer.from("turn_"))
  two.cut()
  two.push(Buffer.from("trigger"))
  expect([...two.missing]).toEqual(["turn_trigger"])
})
