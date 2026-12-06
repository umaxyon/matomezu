// 画像を足す処理: ファイルをアセットの置き場に置き、置けた物の id を返す（画像でない物・入りきらない分は足さず、訳を出す）。
// 貼り付けは、クリップボードに文字があれば文字を貼り（ブラウザと入力Form に任せる）、文字が無く画像だけのときに画像を足す
import { type ClipboardEvent, type DragEvent, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useImportAsset } from "../assets/hooks"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import { kit } from "../kit"

const isImage = (f: File) => (ASSET_MIME_TYPES as readonly string[]).includes(f.type)

// 落とす物がファイルか（ドラッグの間に、受けるかを決める）
export const draggingFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes("Files")

export interface ImageAdding {
  add(files: readonly File[]): void // ファイルを画像として足す
  pasted(e: ClipboardEvent): void // 貼り付けを受ける（文字があれば何もしない）
  dropped(e: DragEvent): void // 落とした物を受ける（ファイルでなければ何もしない）
  putting: number // 置き場に置いている最中の画像の数
  problem: string | null // 足せなかった訳
}

// 並び images（今の数）に、max 枚まで足す。置けた物の id は、1 回に足した分をまとめて added に渡す
export function useImageAdding(
  images: readonly string[],
  max: number,
  added: (assets: readonly string[]) => void,
): ImageAdding {
  const t = useMessages(kit)
  const put = useImportAsset()
  const [putting, setPutting] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const add = async (files: readonly File[]) => {
    setProblem(null)
    const room = max - images.length - putting
    const taken = files.filter(isImage)
    if (taken.length < files.length) setProblem(t("Only images can be added (PNG, JPEG, GIF, WebP, SVG)"))
    if (taken.length > room) setProblem(t("Up to {count} images", { count: max }))
    const adding = taken.slice(0, Math.max(0, room))
    if (adding.length === 0) return
    setPutting(n => n + adding.length)
    const done: string[] = []
    for (const file of adding) {
      const got = await put(file).catch(() => null)
      setPutting(n => n - 1)
      if (!got?.ok) {
        setProblem(
          got?.reason === "too-large"
            ? t("{name} is larger than 25MB", { name: file.name || t("The image") })
            : t("{name} could not be added", { name: file.name || t("The image") }),
        )
        continue
      }
      if (!done.includes(got.asset)) done.push(got.asset)
    }
    if (done.length > 0) added(done)
  }
  return {
    add: files => void add(files),
    pasted: e => {
      if (e.clipboardData.getData("text/plain") !== "") return
      const files = [...e.clipboardData.files]
      if (files.length === 0) return
      e.preventDefault()
      void add(files)
    },
    dropped: e => {
      if (!draggingFiles(e)) return
      e.preventDefault()
      void add([...e.dataTransfer.files])
    },
    putting,
    problem,
  }
}

// 並び now に、足した物 assets のうち無い物を後ろに足した並び
export const withAdded = (now: readonly string[], assets: readonly string[]): readonly string[] => [
  ...now,
  ...assets.filter(id => !now.includes(id)),
]
