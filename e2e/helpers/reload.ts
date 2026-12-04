// 窓の読み直しを待つ e2e の補助: プラグインの有効・無効などでホストがエンジンを組み直すと、窓は読み直す（重いときは数秒かかる）。
// 読み直したあとの画面を見るテストは、読み直しが済むまで待ってから見る
import type { Page } from "@playwright/test"

// 窓 pages（1 つでも並びでもよい）に印を置き、act を行い、どの窓も読み直して印が消えるまで待つ
export async function untilReloaded(pages: Page | readonly Page[], act: () => Promise<unknown>): Promise<void> {
  const all = Array.isArray(pages) ? pages : [pages as Page]
  for (const page of all) await page.evaluate(() => Object.assign(globalThis, { notReloaded: true }))
  await act()
  for (const page of all) await page.waitForFunction(() => !("notReloaded" in globalThis))
}
