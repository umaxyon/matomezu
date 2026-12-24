// 配る実行ファイルに届く既知の脆弱性の確かめ。scripts/release.ts が git のタグを付ける前に、配る先（npm-pack/manifest.ts の TARGETS）ごとに govulncheck で調べる。
// 見るのは、Go の標準ライブラリと取り寄せた Go のモジュールのうち、本体から呼び出しの届く物。リポジトリに写して持つ物（third_party）と、画面の JS の依存は見ない
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TARGETS } from "../npm-pack/manifest"

// go.mod の tool に足すと配る物の依存の版が動きうるので、ここで版を決めて一時フォルダに入れる
const TOOL = "golang.org/x/vuln/cmd/govulncheck@v1.11.0"

// 1 つで 3.5GB ほど使う
const AT_ONCE = 2

export type Vuln = {
  id: string
  summary: string
  /** 直った版（モジュール@版。まだ無ければ空） */
  fixed: string[]
  /** 届く配る先（linux-x64 など） */
  targets: string[]
}

type Message = {
  osv?: { id: string; summary?: string }
  finding?: { osv: string; fixed_version?: string; trace: { module: string; function?: string }[] }
}

/** govulncheck -json の出力（字下げした JSON のオブジェクトの並び）を読む */
const messagesOf = (output: string): Message[] =>
  output
    .split(/^(?=\{)/m)
    .filter(s => s.trim() !== "")
    .map(s => JSON.parse(s))

/** 配る先ごとの govulncheck -json の出力から、呼び出しの届く脆弱性を id の順に読む（使う部品に在るだけの物は数えない） */
export function reachedVulns(outputs: Readonly<Record<string, string>>): Vuln[] {
  const found = new Map<string, Vuln>()
  for (const [target, output] of Object.entries(outputs)) {
    const messages = messagesOf(output)
    const summaries = new Map(messages.flatMap(m => (m.osv ? [[m.osv.id, m.osv.summary ?? ""]] : [])))
    for (const { finding } of messages) {
      const [reached] = finding?.trace ?? []
      if (!finding || reached?.function === undefined) continue
      const vuln = found.get(finding.osv) ?? {
        id: finding.osv,
        summary: summaries.get(finding.osv) ?? "",
        fixed: [],
        targets: [],
      }
      const fixed = finding.fixed_version ? `${reached.module}@${finding.fixed_version}` : undefined
      if (fixed && !vuln.fixed.includes(fixed)) vuln.fixed.push(fixed)
      if (!vuln.targets.includes(target)) vuln.targets.push(target)
      found.set(vuln.id, vuln)
    }
  }
  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id))
}

/** ユーザーが認めた脆弱性（<id>=<訳> の並び）を読む。形が違えば投げる */
export function acceptedVulns(args: readonly string[]): Map<string, string> {
  return new Map(
    args.map(a => {
      const [, id, why] = /^(GO-\d{4}-\d+)=(.*\S.*)$/.exec(a) ?? []
      if (id === undefined || why === undefined) throw new Error(`"${a}" is not <GO-YYYY-NNNN>=<why>`)
      return [id, why]
    }),
  )
}

const line = (v: Vuln) =>
  `  ${v.id} ${v.summary}（直った版: ${v.fixed.join("・") || "まだ無い"}。届く配る先: ${v.targets.join("・")}）`

/** 出してよいか（よければ undefined、だめならその訳）。accepted に在る物は数えない */
export function vulnProblem(vulns: readonly Vuln[], accepted: ReadonlyMap<string, string>): string | undefined {
  const left = vulns.filter(v => !accepted.has(v.id))
  if (left.length === 0) return undefined
  return [`配る実行ファイルに届く既知の脆弱性が ${left.length} 件ある`, ...left.map(line)].join("\n")
}

async function run(cmd: string[], cwd: string, env: Record<string, string | undefined>): Promise<string> {
  const proc = Bun.spawn(cmd, { cwd, env, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0) throw new Error(`既知の脆弱性を調べられなかった（${cmd.join(" ")}）:\n${err.trim()}`)
  return out
}

/** root の中身を、配る物と同じ作り方（ビルドタグ・cgo・go.mod の Go の版）で配る先ごとに調べる。調べられなければ投げる */
export async function scanVulns(root: string): Promise<Vuln[]> {
  const version = /^go (\S+)$/m.exec(readFileSync(join(root, "go.mod"), "utf8"))?.[1]
  if (version === undefined) throw new Error("go.mod has no go version")
  // ビルドタグ embed は web/dist を埋め込むので、無いと govulncheck がコードを読めない
  if (!existsSync(join(root, "web", "dist")))
    throw new Error("既知の脆弱性を調べられなかった（web/dist が無い）。bun run build を流してからやり直す")
  const { GOOS: _os, GOARCH: _arch, ...own } = process.env
  // 手元の Go が go.mod より新しいと、配る物に残る標準ライブラリの脆弱性を見逃す
  const env = { ...own, GOTOOLCHAIN: `go${version}`, CGO_ENABLED: "0" }
  const bin = mkdtempSync(join(tmpdir(), "matomezu-vulns-"))
  try {
    await run(["go", "install", TOOL], root, { ...env, GOBIN: bin })
    const outputs: Record<string, string> = {}
    const waiting = [...TARGETS]
    const scan = async () => {
      for (let t = waiting.shift(); t; t = waiting.shift())
        outputs[`${t.os}-${t.cpu}`] = await run(
          [join(bin, "govulncheck"), "-tags", "embed", "-json", "./cmd/matomezu"],
          root,
          { ...env, GOOS: t.goos, GOARCH: t.goarch },
        )
    }
    await Promise.all(Array.from({ length: AT_ONCE }, scan))
    return reachedVulns(outputs)
  } finally {
    rmSync(bin, { recursive: true, force: true })
  }
}
