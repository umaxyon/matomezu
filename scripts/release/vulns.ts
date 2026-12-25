// リリースを止める既知の脆弱性の、調べた物の形と、出してよいかの判断。scripts/release.ts が git のタグを付ける前に使う（調べるのは scan-vulns.ts）

export type Vuln = {
  id: string
  summary: string
  /** どこに在るか・直った版など、調べた所ごとの説明 */
  about: string
}

/** ユーザーが認めた脆弱性（<id>=<訳> の並び）を読む。形が違えば投げる */
export function acceptedVulns(args: readonly string[]): Map<string, string> {
  return new Map(
    args.map(a => {
      const [, id, why] = /^(GO-\d{4}-\d+|CVE-\d{4}-\d+|GHSA(?:-[0-9a-z]{4}){3})=(.*\S.*)$/.exec(a) ?? []
      if (id === undefined || why === undefined)
        throw new Error(`"${a}" is not <GO-YYYY-NNNN | CVE-YYYY-NNNN | GHSA-xxxx-xxxx-xxxx>=<why>`)
      return [id, why]
    }),
  )
}

export const vulnLines = (vulns: readonly Vuln[]) => vulns.map(v => `  ${v.id} ${v.summary}（${v.about}）`)

/** 出してよいか（よければ undefined、だめならその訳）。accepted に在る物は数えない */
export function vulnProblem(vulns: readonly Vuln[], accepted: ReadonlyMap<string, string>): string | undefined {
  const left = vulns.filter(v => !accepted.has(v.id))
  if (left.length === 0) return undefined
  return [`配る物に既知の脆弱性が ${left.length} 件ある`, ...vulnLines(left)].join("\n")
}
