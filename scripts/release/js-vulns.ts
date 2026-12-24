// JS の外のライブラリの既知の脆弱性の確かめ（bun audit）。
// 配る物に入る外のライブラリ（画面・プラグインSDK の依存・書体や絵文字の表の元）は package.json の dependencies に、開発だけに使う物は devDependencies に置いて分ける。
// 使う所に呼び出しが届くかは調べられないので、在れば数える
import type { Vuln } from "./vulns"

type Advisory = { url: string; title: string; severity: string; vulnerable_versions: string }

/** bun audit --json の出力を読む。見つかったときも届かないときも 1 で終わるので、JSON が出たかで見分け、無ければ投げる */
export function auditedVulns(output: string, error = ""): Vuln[] {
  if (output.trim() === "") throw new Error(`bun audit: ${error.trim() || "no output"}`)
  const found = JSON.parse(output) as Record<string, Advisory[]>
  return Object.entries(found).flatMap(([name, advisories]) =>
    advisories.map(a => ({
      id: a.url.slice(a.url.lastIndexOf("/") + 1),
      summary: a.title,
      about: `${name} ${a.vulnerable_versions}。重さ: ${a.severity}`,
    })),
  )
}

/** all（全部の外のライブラリの物）のうち、shipped（配る物に入る物）に無い物 */
export const devOnly = (all: readonly Vuln[], shipped: readonly Vuln[]) =>
  all.filter(v => !shipped.some(s => s.id === v.id && s.about === v.about))

async function audit(root: string, registry: string, ...flags: string[]): Promise<Vuln[]> {
  const proc = Bun.spawn([process.execPath, "audit", "--json", ...flags], {
    cwd: root,
    // bun は BUN_CONFIG_REGISTRY を先に見る
    env: { ...process.env, BUN_CONFIG_REGISTRY: registry, NPM_CONFIG_REGISTRY: registry },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  return auditedVulns(out, err)
}

/** root の bun.lock の版を registry の一覧で調べる。調べられなければ投げる */
export async function scanJsVulns(root: string, registry: string): Promise<{ shipped: Vuln[]; dev: Vuln[] }> {
  const [shipped, all] = await Promise.all([audit(root, registry, "--prod"), audit(root, registry)])
  return { shipped, dev: devOnly(all, shipped) }
}
