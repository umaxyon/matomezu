// 外からファイルを落とす
import type { Locator, Page } from "@playwright/test"

// 要素 target の、画面の点 at に、ファイル files を外から落とす（OS のファイルのドラッグの代わりに、ファイルを持つ DataTransfer で dragover と drop を起こす）。
// drops でなければ dragover だけ。答えは、dragover を受ける物が受けたか（受ける物は上へ伝えない。窓まで上がれば、WindowRoot が受けない物として止め、
// ブラウザは落とさない。合成した drop はそれでも届き、合成した DataTransfer の dropEffect は変わらないので、受けたかはこれで見る）
export async function dropFiles(
  page: Page,
  target: Locator,
  at: { x: number; y: number },
  files: readonly { name: string; type: string; bytes: Buffer }[],
  drops = true,
) {
  const data = await page.evaluateHandle(
    fs => {
      const dt = new DataTransfer()
      for (const f of fs)
        dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: f.type }))
      return dt
    },
    files.map(f => ({ name: f.name, type: f.type, b64: f.bytes.toString("base64") })),
  )
  const init = { dataTransfer: data, clientX: at.x, clientY: at.y, bubbles: true }
  const stray = await page.evaluateHandle(() => {
    const seen = { up: false }
    window.addEventListener("dragover", () => (seen.up = true), { once: true })
    return seen
  })
  await target.dispatchEvent("dragover", init)
  const taken = !(await stray.evaluate(s => s.up))
  if (drops) await target.dispatchEvent("drop", init)
  return taken
}
