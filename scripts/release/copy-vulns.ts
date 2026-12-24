// 直しを入れて third_party に写した Go のモジュール（go.mod の replace）の、既知の脆弱性の確かめ。
// govulncheck は写しを見ず、元のモジュールでも Go の一覧に無い物（CVE-2026-77299 など）を見つけないので、元の版の git のタグで OSV に聞く。
// 写しで自分で直した脆弱性も、元の版に在れば数える
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Vuln } from "./vulns"

type Copy = { dir: string; repo: string; version: string }
type Answer = { vulns?: { id: string; summary?: string }[] }
type Ask = (repo: string, version: string) => Promise<Answer>

// OSV は、知らない名前や版にも空の答えを返す。聞き方が通っているかを、見つかると分かっている物で確かめる
const KNOWN = { repo: "https://github.com/dlclark/regexp2", version: "v2.2.2", id: "CVE-2026-77299" }

/** go.mod の replace から、third_party の写しと、その元のリポジトリと版を読む */
export function copiesOf(goMod: string): Copy[] {
  return [...goMod.matchAll(/^\s*(?:replace\s+)?(\S+)(?:\s+v\S+)?\s+=>\s+\.\/(third_party\/\S+)/gm)].map(
    ([, module = "", dir = ""]) => {
      const version = goMod
        .split("\n")
        .map(l =>
          l
            .trim()
            .replace(/^require\s+/, "")
            .split(/\s+/),
        )
        .find(([name, v]) => name === module && v?.startsWith("v"))?.[1]
      const repo = /^github\.com\/[^/]+\/[^/]+/.exec(module)?.[0]
      if (version === undefined || repo === undefined)
        throw new Error(`${dir}: go.mod does not tell the version and the GitHub repository of ${module}`)
      return { dir, repo: `https://${repo}`, version }
    },
  )
}

const askOsv: Ask = async (repo, version) => {
  const res = await fetch("https://api.osv.dev/v1/query", {
    method: "POST",
    body: JSON.stringify({ version, package: { ecosystem: "GIT", name: repo } }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`OSV: ${res.status} ${await res.text()}`)
  return (await res.json()) as Answer
}

/** root の写しを元の版で調べる。調べられなければ投げる */
export async function scanCopyVulns(root: string, ask: Ask = askOsv): Promise<Vuln[]> {
  const copies = copiesOf(readFileSync(join(root, "go.mod"), "utf8"))
  const known = await ask(KNOWN.repo, KNOWN.version)
  if (!known.vulns?.some(v => v.id === KNOWN.id))
    throw new Error(
      `OSV did not answer ${KNOWN.id} for ${KNOWN.repo} ${KNOWN.version}, so its empty answers cannot be trusted`,
    )
  const found = await Promise.all(
    copies.map(async c =>
      ((await ask(c.repo, c.version)).vulns ?? []).map(v => ({
        id: v.id,
        summary: v.summary ?? "",
        about: `${c.dir} の元の版 ${c.version}`,
      })),
    ),
  )
  return found.flat()
}
