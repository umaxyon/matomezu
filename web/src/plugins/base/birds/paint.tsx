// 鳥の絵に色を塗って、普通の画像（blob または data の URL）にする所。(鳥の種類, 配色) ごとに 1 回だけ塗り、結果を持ち続けて使い回す。
// 鳥の種類の絵は、その種類を足したプラグインが配るファイル（kinds.ts の絵の組）で、URL は描く所のフック（use-bird-sheet.tsx）が作って渡す。
// 絵が読めない（配れない・無い）か大きさが決まりと違えば、代わりにつなぎどりの絵（画面に入れておく物）を塗り、つなぎどりを描いたと答える。
// 鳥は塗り終わるまで出さない（use-bird-sheet.tsx の useBirdSheet が null の間）。塗る計算は recolor.ts。canvas が使えない環境（テスト）では、陰影の絵をそのまま返す
import { NO_PLUGIN_FILE_URL } from "../../../core/assets"
import tsunagidoriFace from "../files/birds/tsunagidori/face.png"
import tsunagidoriFaceMask from "../files/birds/tsunagidori/face-mask.png"
import tsunagidoriSheet from "../files/birds/tsunagidori/sheet.png"
import tsunagidoriSheetMask from "../files/birds/tsunagidori/sheet-mask.png"
import type { BirdColors } from "./colors"
import type { BirdPictures, Picture } from "./kinds"
import { closeEyes, recolor, recolorFace } from "./recolor"
import { FACE_SIZE, SHEET_SIZE } from "./sheets"

// 代わりの絵（つなぎどり）。files/ の同じ絵とは別に、画面に入れておく: 配るファイルを読めない窓（ホストの無い窓・テスト）や、
// base のファイルまで読めないときにも、鳥を描けるように
const FALLBACK_PICTURES: BirdPictures = {
  sheet: { body: tsunagidoriSheet, mask: tsunagidoriSheetMask },
  face: { body: tsunagidoriFace, mask: tsunagidoriFaceMask },
}

// 塗った絵: URL と、代わりの絵（つなぎどり）を塗ったか
export interface Painted {
  url: string
  fallback: boolean
}

const made = new Map<string, Promise<Painted>>()
const ready = new Map<string, Painted>()

// 塗り終わった絵（まだなら undefined）
export const paintedSheet = (key: string): Painted | undefined => ready.get(key)
export const sheetKey = (bird: string, c: BirdColors) => `${bird} ${c.feather} ${c.inner} ${c.flag}`.toLowerCase()

// 読めない絵（配れない・読めない・大きさが違う）
class Unreadable extends Error {}

async function pixels(url: string, canvas: HTMLCanvasElement, size: number): Promise<Uint8ClampedArray | null> {
  const image = new Image()
  image.src = url
  await image.decode().catch(() => {
    throw new Unreadable(url)
  })
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  if (image.naturalWidth !== size || image.naturalHeight !== size) throw new Unreadable(url)
  ctx.clearRect(0, 0, size, size)
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, size, size).data
}

// 絵 images（一辺 size）に、色を塗る計算 mix をかけて、画像（blob の URL）にする。canvas が使えなければ、元の絵の URL。読めなければ Unreadable を投げる
async function paint(
  images: Picture,
  size: number,
  mix: (body: Uint8ClampedArray, mask: Uint8ClampedArray) => Uint8ClampedArray<ArrayBuffer>,
): Promise<string> {
  if (images.body === NO_PLUGIN_FILE_URL || images.mask === NO_PLUGIN_FILE_URL) throw new Unreadable(images.body)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const body = await pixels(images.body, canvas, size)
  const mask = body ? await pixels(images.mask, canvas, size) : null
  const ctx = canvas.getContext("2d")
  if (!body || !mask || !ctx) return images.body
  ctx.putImageData(new ImageData(mix(body, mask), size, size), 0, 0)
  // 埋め込み画像だけを許す画面では、塗った絵も同じ形式で表示する。
  if (images.body.startsWith("data:")) return canvas.toDataURL("image/png")
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"))
  return blob ? URL.createObjectURL(blob) : images.body
}

// key ごとに 1 度だけ塗る（own が読めなければ代わりの絵 fallback を塗る）
function once(key: string, own: Picture, fallback: Picture, draw: (images: Picture) => Promise<string>) {
  let painted = made.get(key)
  if (!painted) {
    painted = draw(own).then(
      (url): Painted => ({ url, fallback: false }),
      async (e: unknown): Promise<Painted> => {
        if (!(e instanceof Unreadable) || own === fallback) throw e
        return { url: await draw(fallback), fallback: true }
      },
    )
    made.set(key, painted)
    painted.then(
      p => ready.set(key, p),
      () => made.delete(key),
    )
  }
  return painted
}

// 鳥の種類 bird（絵の組 pictures）に配色 colors を塗ったシート
export const birdSheet = (bird: string, pictures: BirdPictures, colors: BirdColors): Promise<Painted> =>
  once(sheetKey(bird, colors), pictures.sheet, FALLBACK_PICTURES.sheet, images =>
    paint(images, SHEET_SIZE, (body, mask) => recolor(body, mask, colors)),
  )

// 顔の目: 開いている（open）・閉じている（closed。生きていない参加者の鳥）
export type FaceEyes = "open" | "closed"

export const faceKey = (bird: string, colors: BirdColors, eyes: FaceEyes) =>
  `face ${sheetKey(bird, colors)}${eyes === "closed" ? " closed" : ""}`

// 鳥の種類 bird の顔の丸い絵に配色 colors を塗った絵（eyes が closed なら目を閉じた絵）
export const birdFace = (
  bird: string,
  pictures: BirdPictures,
  colors: BirdColors,
  eyes: FaceEyes = "open",
): Promise<Painted> =>
  once(faceKey(bird, colors, eyes), pictures.face, FALLBACK_PICTURES.face, images =>
    paint(images, FACE_SIZE, (body, mask) => {
      const face = recolorFace(body, mask, colors)
      return eyes === "closed" ? closeEyes(face, body, FACE_SIZE) : face
    }),
  )
