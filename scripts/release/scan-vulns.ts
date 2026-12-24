// 既知の脆弱性を、Go・JS の外のライブラリ・third_party の Go の写しの 3 つで調べて集める
import { scanCopyVulns } from "./copy-vulns"
import { scanGoVulns } from "./go-vulns"
import { scanJsVulns } from "./js-vulns"
import type { Vuln } from "./vulns"

type Scan = {
  /** 配る物に在る物 */
  shipped: Vuln[]
  /** 開発だけに使う外のライブラリの物。リリースを止めない */
  dev: Vuln[]
  /** 調べられなかった所と訳。1 つでもあれば、無いとは言えない */
  failed: string[]
}

export async function scanVulns(root: string, registry: string): Promise<Scan> {
  const scan: Scan = { shipped: [], dev: [], failed: [] }
  const collect = async (what: string, found: Promise<{ shipped: Vuln[]; dev?: Vuln[] }>) => {
    try {
      const { shipped, dev = [] } = await found
      scan.shipped.push(...shipped)
      scan.dev.push(...dev)
    } catch (e) {
      scan.failed.push(`${what}の既知の脆弱性を調べられなかった: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  await Promise.all([
    collect(
      "Go ",
      scanGoVulns(root).then(shipped => ({ shipped })),
    ),
    collect("JS の外のライブラリ", scanJsVulns(root, registry)),
    collect(
      "third_party の Go の写し",
      scanCopyVulns(root).then(shipped => ({ shipped })),
    ),
  ])
  return scan
}
