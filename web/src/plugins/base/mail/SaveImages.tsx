// 届いた郵便の画像を「画像」のフォルダに保存するボタン: 画像 1 枚ごとに、ファイルからページを作れるプレゼンテーション（画像のページ）の形で、そのシステムフォルダの直下に作る
// （名前は郵便の題に番号。重なれば番号を付ける。画像を受けるプレゼンテーションは、受ける画像の種類で探す）。もうページがある画像（同じアセットを指すページがある）は作らない。
// 保存しなければ、画像は郵便が消えたあとの次の起動で消える
import { useState } from "react"
import { freeTitle, titlesIn } from "../../../core/entries"
import { systemFolderOf } from "../../../core/folders-tree"
import { useMessages, useT } from "../../../ui/i18n"
import { useInstance, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { useAssetUrl } from "../assets/hooks"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useReadNaming } from "../library/hooks"
import { PAGE_CREATE } from "../library/page-create"
import { useFileAsset } from "../scrap/file-drop"

export function SaveImages({ images, title }: { images: readonly string[]; title: string }) {
  const t = useMessages(kit)
  const text = useT()
  const url = useAssetUrl()
  const files = useFileAsset()
  const instance = useInstance()
  const read = useReadState()
  const naming = useReadNaming()
  const { perform, showToast } = useActions()
  const [saving, setSaving] = useState(false)

  // 画像 1 枚を保存する: 作った（made）・もうページがある（there）・作れなかった（failed）
  const saveOne = async (id: string, n: number): Promise<"made" | "there" | "failed"> => {
    if ((await instance.assetPages(id)).length > 0) return "there"
    const size = await sizeOf(url(id))
    const maker = files.makerOf(ASSET_MIME_TYPES[0])
    if (!size || !maker) return "failed"
    const state = read()
    const into = Object.entries(state.folders).find(([, f]) => systemFolderOf(f) === maker.into)
    if (!into) return "failed"
    const name = images.length > 1 ? `${title} ${n}` : title
    const made = maker.page(new File([], name), { ok: true, asset: id, mime: "", ...size }, key => text(key))
    const done = perform(PAGE_CREATE.id, {
      type: maker.type,
      ...made,
      title: freeTitle(made.title, titlesIn(state, into[1], naming())),
      folder: into[0],
    })
    const finished = done.ok && "confirmed" in done ? await done.confirmed : done
    return finished.ok ? "made" : "failed"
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
        message: kit.message("Saved {count} images to the Images folder"),
        params: { count: made },
      })
  }

  return (
    <ActionButton disabled={saving} onClick={() => void save()}>
      {t("Save the images to the Images folder")}
    </ActionButton>
  )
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
