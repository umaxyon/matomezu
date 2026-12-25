import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PLUGIN_SDK_DEPENDENCIES, PLUGIN_SDK_PEERS } from "../../scripts/npm-pack/manifest"
import { copiesOf, scanCopyVulns } from "../../scripts/release/copy-vulns"
import { reachedVulns } from "../../scripts/release/go-vulns"
import { auditedVulns, devOnly } from "../../scripts/release/js-vulns"
import { acceptedVulns, vulnProblem } from "../../scripts/release/vulns"

const ROOT = join(import.meta.dir, "..", "..")

// govulncheck -json の出力の形（字下げしたオブジェクトの並び）
const output = (...messages: unknown[]) => messages.map(m => `${JSON.stringify(m, null, 2)}\n`).join("")
const osv = (id: string, summary: string) => ({ osv: { id, summary } })
const finding = (id: string, module: string, fixed?: string, fn?: string) => ({
  finding: { osv: id, fixed_version: fixed, trace: [{ module, version: "v1.0.0", function: fn }, { module: "app" }] },
})

const outputs = {
  "linux-x64": output(
    { config: { scanner_name: "govulncheck" } },
    osv("GO-2026-0002", "Server crash"),
    osv("GO-2026-0001", "Not called"),
    finding("GO-2026-0001", "stdlib", "v1.27.2"),
    finding("GO-2026-0002", "stdlib", "v1.27.2", "Serve"),
    finding("GO-2026-0002", "stdlib", "v1.27.2", "Write"),
    finding("GO-2026-0002", "golang.org/x/net", "v0.64.0", "Serve"),
  ),
  "win32-x64": output(
    osv("GO-2026-0002", "Server crash"),
    osv("GO-2026-0003", "No fix yet"),
    finding("GO-2026-0002", "stdlib", "v1.27.2", "Serve"),
    finding("GO-2026-0003", "example.com/m", undefined, "Open"),
  ),
}

test("呼び出しの届く脆弱性だけを、直った版と届く配る先をまとめて読む", () => {
  expect(reachedVulns(outputs)).toEqual([
    {
      id: "GO-2026-0002",
      summary: "Server crash",
      about: "直った版: stdlib@v1.27.2・golang.org/x/net@v0.64.0。届く配る先: linux-x64・win32-x64",
    },
    { id: "GO-2026-0003", summary: "No fix yet", about: "直った版: まだ無い。届く配る先: win32-x64" },
  ])
})

test("届く物が無ければ出してよい", () => {
  const none = reachedVulns({ "linux-x64": output(finding("GO-2026-0001", "stdlib", "v1.27.2")) })
  expect(vulnProblem(none, new Map())).toBeUndefined()
})

test("ユーザーが名指しで認めた物だけを通し、残りがあれば止める", () => {
  const vulns = reachedVulns(outputs)
  const one = vulnProblem(vulns, acceptedVulns(["GO-2026-0002=LAN を開かない"]))
  expect(one).toContain("GO-2026-0003 No fix yet（直った版: まだ無い")
  expect(one).not.toContain("GO-2026-0002")
  expect(vulnProblem(vulns, acceptedVulns(["GO-2026-0002=a", "GO-2026-0003=b"]))).toBeUndefined()
  expect(vulnProblem(vulns, acceptedVulns(["GO-2026-0009=a"]))).toContain("2 件")
})

test("認める物は、番号と訳がそろっていなければ受けない", () => {
  const ids = ["GO-2026-0002", "CVE-2026-77299", "GHSA-834v-8h66-3h79"]
  expect([...acceptedVulns(ids.map(id => `${id}=x`)).keys()]).toEqual(ids)
  for (const bad of ["GHSA-834v=x", "GO-2026-0002", "GO-2026-0002=", "GO-2026-0002= ", "all=x"])
    expect(() => acceptedVulns([bad])).toThrow()
})

const advisory = (id: string, versions: string) => ({
  id: 1,
  url: `https://github.com/advisories/${id}`,
  title: `About ${id}`,
  severity: "high",
  vulnerable_versions: versions,
})

test("bun audit の答えを読み、配る物に入る物と開発だけに使う物に分ける", () => {
  const ws = { ws: [advisory("GHSA-aaaa-aaaa-aaaa", "<8.23.0")] }
  const shipped = auditedVulns(JSON.stringify(ws))
  const all = auditedVulns(JSON.stringify({ ...ws, knip: [advisory("GHSA-bbbb-bbbb-bbbb", "<7")] }))
  expect(shipped).toEqual([
    { id: "GHSA-aaaa-aaaa-aaaa", summary: "About GHSA-aaaa-aaaa-aaaa", about: "ws <8.23.0。重さ: high" },
  ])
  expect(devOnly(all, shipped).map(v => v.id)).toEqual(["GHSA-bbbb-bbbb-bbbb"])
  expect(auditedVulns("{}")).toEqual([])
})

test("bun audit が一覧に届かなければ、無しとせずに投げる", () => {
  expect(() => auditedVulns("", "ConnectionRefused")).toThrow("ConnectionRefused")
})

test("配る物に入る外のライブラリは、開発だけに使う物に入れない（プラグインSDK の依存・書体と絵文字の表の元）", () => {
  const depsOf = (file: string) =>
    Object.keys(
      (JSON.parse(readFileSync(file, "utf8")) as { dependencies?: Record<string, string> }).dependencies ?? {},
    )
  const direct = depsOf(join(ROOT, "package.json"))
  const shipped = new Set([...direct, ...direct.flatMap(n => depsOf(join(ROOT, "node_modules", n, "package.json")))])
  const { devDependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
  expect(Object.keys(devDependencies).filter(n => /^(@fontsource\/|emojibase)/.test(n))).toEqual([])
  expect([...PLUGIN_SDK_DEPENDENCIES, ...PLUGIN_SDK_PEERS].filter(n => !shipped.has(n))).toEqual([])
})

const GO_MOD = readFileSync(join(ROOT, "go.mod"), "utf8")

test("third_party の写しを go.mod の replace から読み、写しの説明と版が同じ", () => {
  const copies = copiesOf(GO_MOD)
  expect(copies.map(c => [c.dir, c.repo])).toEqual([["third_party/regexp2", "https://github.com/dlclark/regexp2"]])
  for (const c of copies) expect(readFileSync(join(ROOT, c.dir, "MATOMEZU.md"), "utf8")).toContain(` ${c.version}（`)
})

test("写しの元の版の脆弱性を読む。見つかるはずの物が返らなければ、無しとせずに投げる", async () => {
  const known = { vulns: [{ id: "CVE-2026-77299", summary: "Memory" }] }
  const commitOf = async () => "c0"
  const found = await scanCopyVulns(ROOT, { ask: async () => known, commitOf })
  expect(found).toEqual([
    { id: "CVE-2026-77299", summary: "Memory", about: `third_party/regexp2 の元の版 ${copiesOf(GO_MOD)[0]?.version}` },
  ])
  const onlyOld = async (q: { version?: string }) => (q.version === "v2.2.2" ? known : {})
  expect(await scanCopyVulns(ROOT, { ask: onlyOld, commitOf })).toEqual([])
  const byCommit = async (q: { version?: string; commit?: string }) =>
    q.commit === "c0" ? { vulns: [{ id: "CVE-1" }] } : onlyOld(q)
  expect((await scanCopyVulns(ROOT, { ask: byCommit, commitOf })).map(v => v.id)).toEqual(["CVE-1"])
  await expect(scanCopyVulns(ROOT, { ask: async () => ({}), commitOf })).rejects.toThrow("cannot be trusted")
  const part = async () => ({ ...known, next_page_token: "x" })
  await expect(scanCopyVulns(ROOT, { ask: part, commitOf })).rejects.toThrow("only a part")
})
