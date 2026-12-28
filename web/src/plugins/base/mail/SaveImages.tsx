// 届いた郵便の画像をフォルダに保存するボタン: 画像 1 枚ごとに、その種類（ホストに聞く）を受けるプレゼンテーション（画像のページ）の形で、そのプレゼンテーションが作る所のシステムフォルダ（「画像」）の直下に作る
// （名前は郵便の題に番号。重なれば番号を付ける）。同じ画像のページがもうあれば作らない（書庫に画像を落としたときと同じ）。画像のページを作れるプレゼンテーションが無ければ、ボタンを出さない。
// 保存しなければ、画像は郵便が消えたあとの次の起動で消える
import { useState } from "react"
import { NO_PAGE } from "../../../core/stage"
import { useMessages, useT } from "../../../ui/i18n"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { useAssetType, useAssetUrl } from "../assets/hooks"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import type { PageFromFile, PageFromFileDef, PutAsset } from "../assets/page-from-file"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useFileAsset, usePageFromAsset } from "../library/file-asset"

export function SaveImages({ images, title }: { images: readonly string[]; title: string }) {
  const t = useMessages(kit)
  const text = useT()
  const catalog = useCoreCatalog()
  const url = useAssetUrl()
  const typeOf = useAssetType()
  const files = useFileAsset()
  const pageFrom = usePageFromAsset()
  const { showToast } = useActions()
  const [saving, setSaving] = useState(false)
  // 置き場が受ける画像の種類のどれかを受けるプレゼンテーションの、作る所のシステムフォルダの名前（無ければボタンを出さない）
  const into = ASSET_MIME_TYPES.map(files.makerOf).find(m => m !== undefined)?.into
  const folderTitle = into === undefined ? undefined : catalog.systemFolders.get(into)?.title
  if (folderTitle === undefined) return null
  const folder = text(folderTitle)

  // 画像 1 枚を保存する: 作った（made）・もうページがある（there）・作れなかった（failed）
  const saveOne = async (id: string, n: number): Promise<"made" | "there" | "failed"> => {
    const [mime, size] = await Promise.all([typeOf(id), sizeOf(url(id))])
    if (!mime || !size) return "failed"
    const made = savedPage(
      files.makerOf,
      { ok: true, asset: id, mime, ...size },
      images.length > 1 ? `${title} ${n}` : title,
    )
    if (!made) return "failed"
    const got = await pageFrom(made.put, made.maker, made.page)
    if (got === NO_PAGE) return "failed"
    return got.made ? "made" : "there"
  }

  const save = async () => {
    setSaving(true)
    const got = []
    for (const [at, id] of images.entries()) got.push(await saveOne(id, at + 1))
    setSaving(false)
    const failed = got.filter(g => g === "failed").length
    const made = got.filter(g => g === "made").length
    if (failed > 0)
      showToast({ kind: "warn", message: kit.message("Could not save {count} images"), params: { count: failed } })
    else if (made === 0) showToast({ kind: "info", message: kit.message("The images are already saved") })
    else
      showToast({
        kind: "success",
        message: kit.message("Saved {count} images to the {folder} folder"),
        params: { count: made, folder },
      })
  }

  return (
    <ActionButton disabled={saving} onClick={() => void save()}>
      {t("Save the images to the {folder} folder", { folder })}
    </ActionButton>
  )
}

// 置いた画像 put から作るページ: その種類を受けるプレゼンテーション（makerOf で選ぶ）の形で、名前は title のまま（ファイル名のように拡張子を取らない）。
// 受けるプレゼンテーションが無ければ undefined
export function savedPage(
  makerOf: (mime: string) => PageFromFileDef | undefined,
  put: PutAsset,
  title: string,
): { maker: PageFromFileDef; put: PutAsset; page: PageFromFile } | undefined {
  const maker = makerOf(put.mime)
  if (!maker) return undefined
  return { maker, put, page: { ...maker.page("", put, () => ""), title } }
}

// 画像の URL を読み込んで、見える大きさ（読めなければ undefined）
async function sizeOf(src: string): Promise<{ width: number; height: number } | undefined> {
  const image = new Image()
  image.src = src
  try {
    await image.decode()
  } catch {
    return undefined
  }
  return { width: image.naturalWidth, height: image.naturalHeight }
}
