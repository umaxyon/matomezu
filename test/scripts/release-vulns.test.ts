import { expect, test } from "bun:test"
import { acceptedVulns, reachedVulns, vulnProblem } from "../../scripts/release/vulns"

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
      fixed: ["stdlib@v1.27.2", "golang.org/x/net@v0.64.0"],
      targets: ["linux-x64", "win32-x64"],
    },
    { id: "GO-2026-0003", summary: "No fix yet", fixed: [], targets: ["win32-x64"] },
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
  for (const bad of ["GO-2026-0002", "GO-2026-0002=", "GO-2026-0002= ", "all=x"])
    expect(() => acceptedVulns([bad])).toThrow()
})
