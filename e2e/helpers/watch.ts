// e2e の窓（fixtures.ts が開く物）に掛ける見張りと重さ
import type { Page } from "@playwright/test"

// プラグインのビューが描くときに投げて止まった記録（web/src/ui/plugin-view-boundary.tsx の STOPPED_VIEW_LOG の写し。e2e は web/src を読まない。写しが元と同じことはテストが見張る）が
// 窓のコンソールに出たら、テストを落とす（止めても画面は動くので、見張らないと気づかない）
const STOPPED_VIEW_LOG = "matomezu: a plugin's view stopped"

// 窓 page のコンソールを見張り始め、テストの終わりに呼ぶ確かめを返す（止まった記録があれば投げる）
export const watchStoppedViews = (page: Page): (() => void) => {
  const lines: string[] = []
  page.on("console", m => {
    if (m.text().includes(STOPPED_VIEW_LOG)) lines.push(m.text())
  })
  return () => {
    if (lines.length > 0) throw new Error(`a plugin's view stopped while the test ran:\n${lines.join("\n")}`)
  }
}

// MATOMEZU_E2E_CPU_THROTTLE=4 のように数を置くと、窓の CPU をその倍だけ遅くする（重いときにだけ揺れるテストを手元で出す）。1 未満と数でない値は掛けない。
// CDP を使うので Chromium だけで掛ける（WebKit では掛けずに流す）
const CPU_THROTTLE = Number(process.env.MATOMEZU_E2E_CPU_THROTTLE)

export const throttleCPU = async (page: Page) => {
  if (!(CPU_THROTTLE >= 1) || page.context().browser()?.browserType().name() !== "chromium") return
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE })
}
