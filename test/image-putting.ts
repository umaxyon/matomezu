// 画像を足すテストの共通の準備: 頼まれた画像を、finishOne・finishAll を呼ぶまで置き終えない置き場と、画像の貼り付け
import { fireEvent } from "@testing-library/react"
import type { StoreOptions } from "../web/src/store/options"

// 置き場 assetsHost は、置いた順の id（1 から）を返す
export function slowAssets() {
  const waiting: (() => void)[] = []
  let made = 0
  const assetsHost: NonNullable<StoreOptions["assetsHost"]> = {
    put: bytes =>
      new Promise(done => {
        const asset = String(++made).padStart(64, "0")
        waiting.push(() => done({ ok: true, asset, mime: bytes.type, width: 1, height: 1 }))
      }),
    url: id => `memory:${id}`,
  }
  // 1 枚を置き終え、続きの処理が済むまで待つ
  const finishOne = async () => {
    waiting.shift()?.()
    await new Promise(done => setTimeout(done))
  }
  const finishAll = async () => {
    while (waiting.length > 0) await finishOne()
  }
  return { assetsHost, finishOne, finishAll }
}

// テキストForm area に、画像 count 枚だけのクリップボードを貼る
export const pasteImages = (area: HTMLElement, count: number) =>
  fireEvent.paste(area, {
    clipboardData: {
      getData: () => "",
      files: Array.from(
        { length: count },
        (_, i) => new File([new Uint8Array([i])], "shot.png", { type: "image/png" }),
      ),
    },
  })
