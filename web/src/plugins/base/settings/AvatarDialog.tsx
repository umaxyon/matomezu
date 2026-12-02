// ユーザー名とアバターを変えるダイアログ（全体設定の頭の行から開く。設定のダイアログの上に重ねる）: ユーザー名の入力Formと、アバターの所。
// アバターが無ければ「ここに画像をドロップ」の枠（押すと OS のファイルを選ぶ窓）で、画像を受けると丸で切り抜く所を決める（中をドラッグで動かし、縁をドラッグで大きさ）。
// アバターが在れば、今の絵と［削除］（変えるのは消して入れ直す）。決定で、切り抜いた所を正方形の PNG にしてホストに置き（アクションの外）、
// ユーザー名とアバターを 1 回の settings-set で変える（名前の入力Formの Enter も決定と同じ）。キャンセルは何も変えない（置かなかった画像は残らない。置いて決めなかった物も、次の起動で消える）
import { type DragEvent, type PointerEvent, useEffect, useRef, useState } from "react"
import { userSetting } from "../../../core/settings"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { useSettings } from "../../../ui/view-hooks"
import { useAssetUrl, useImportAsset } from "../assets/hooks"
import { ASSET_MIME_TYPES } from "../assets/kinds"
import { ModalForm } from "../dialog-host/Confirm"
import { ActionButton, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import styles from "./AvatarDialog.module.css"
import { type Crop, cropGrab, cropMoved, cropResized, cropSource, cropStart, imageRect } from "./avatar-crop"
import { SETTINGS_SET_COMMAND } from "./commands"
import { useAvatar, useUserNameGuard } from "./hooks"
import { AVATAR, NO_AVATAR, USER_NAME } from "./user-settings"

// 切り抜く枠の一辺（px）
const VIEW = 200
// 置く PNG の一辺（px）
const OUT = 256

// アバターの所の様子: 今のアバター（kept）・無い（none）・受けた画像を切り抜いている（cropping。url は画像を読む URL）
type Picked =
  | { kind: "kept"; id: string }
  | { kind: "none" }
  | { kind: "cropping"; url: string; image: HTMLImageElement; crop: Crop }

export function AvatarDialog({ onClose }: { onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const { values } = useSettings()
  const set = useCommand(SETTINGS_SET_COMMAND.id)
  const { guard, notice } = useUserNameGuard()
  const put = useImportAsset()
  const current = useAvatar()
  const saved = userSetting(catalog, values, USER_NAME.id)
  const [name, setName] = useState(typeof saved === "string" ? saved : "")
  const [picked, setPicked] = useState<Picked>(current === NO_AVATAR ? { kind: "none" } : { kind: "kept", id: current })
  const [refused, setRefused] = useState(false)
  const [busy, setBusy] = useState(false)
  const closed = useRef(false) // 閉じたあとに届いた、置いた答えは捨てる（キャンセルは何も変えない）
  const close = () => {
    closed.current = true
    onClose()
  }
  const url = picked.kind === "cropping" ? picked.url : null
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  const take = (file: File | undefined) => {
    if (!file) return
    setRefused(false)
    if (!(ASSET_MIME_TYPES as readonly string[]).includes(file.type)) return setRefused(true)
    const read = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      if (image.naturalWidth === 0 || image.naturalHeight === 0) {
        URL.revokeObjectURL(read)
        return setRefused(true)
      }
      const size = { width: image.naturalWidth, height: image.naturalHeight }
      setPicked({ kind: "cropping", url: read, image, crop: cropStart(VIEW, size) })
    }
    image.onerror = () => {
      URL.revokeObjectURL(read)
      setRefused(true)
    }
    image.src = read
  }

  const decide = () => {
    const userName = name.trim() === "" ? null : name
    guard({ [USER_NAME.id]: userName }, async () => {
      let avatar: string | null = picked.kind === "kept" ? picked.id : null
      if (picked.kind === "cropping") {
        setBusy(true)
        const png = await cropped(picked.image, picked.crop)
        const done = png && (await put(png).catch(() => null))
        if (closed.current) return
        setBusy(false)
        if (!done?.ok) return setRefused(true)
        avatar = done.asset
      }
      set.run({ [USER_NAME.id]: userName, [AVATAR.id]: avatar })
      close()
    })
  }

  return (
    <ModalForm
      title={t("User name and avatar")}
      ok={t("OK")}
      cancel={t("Cancel")}
      ready={set.enabled && !busy}
      onOk={decide}
      onCancel={close}
    >
      <TextField
        className={styles.name}
        aria-label={t("User name")}
        placeholder={t("You")}
        maxLength={40}
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && set.enabled && !busy) decide()
        }}
      />
      {picked.kind === "kept" && <Kept id={picked.id} onDelete={() => setPicked({ kind: "none" })} />}
      {picked.kind === "none" && <DropZone onFile={take} />}
      {picked.kind === "cropping" && (
        <Cropper url={picked.url} crop={picked.crop} onCrop={crop => setPicked({ ...picked, crop })} />
      )}
      {refused && <Problem>{t("This image cannot be used")}</Problem>}
      {notice}
    </ModalForm>
  )
}

// 今のアバターと［削除］
function Kept({ id, onDelete }: { id: string; onDelete: () => void }) {
  const t = useMessages(kit)
  const url = useAssetUrl()
  return (
    <div className={styles.kept}>
      <img className={styles.face} src={url(id)} width={96} height={96} alt={t("Avatar")} />
      <ActionButton onClick={onDelete}>{t("Delete")}</ActionButton>
    </div>
  )
}

// 画像を落とす枠（押すと OS のファイルを選ぶ窓）
function DropZone({ onFile }: { onFile: (file: File | undefined) => void }) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const takes = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return (
    <>
      <button
        type="button"
        className={styles.drop}
        data-over={over || undefined}
        onClick={() => input.current?.click()}
        onDragOver={e => {
          if (!takes(e)) return
          e.preventDefault()
          e.stopPropagation() // 受けるので上へ伝えない（伝えると、WindowRoot が受けない物として止める）
          e.dataTransfer.dropEffect = "copy"
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault()
          e.stopPropagation()
          setOver(false)
          onFile(e.dataTransfer.files[0])
        }}
      >
        {t("Drop an image here")}
      </button>
      <input
        ref={input}
        className={styles.file}
        type="file"
        accept={ASSET_MIME_TYPES.join(",")}
        tabIndex={-1}
        aria-hidden
        onChange={e => {
          onFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />
    </>
  )
}

// 切り抜く所を決める枠: 画像を収めて描き、丸の外を暗くする。中をドラッグで動かし、縁をドラッグで大きさを変える
function Cropper({ url, crop, onCrop }: { url: string; crop: Crop; onCrop: (crop: Crop) => void }) {
  const t = useMessages(kit)
  const drag = useRef<{ grab: "edge" | "inside"; x: number; y: number; from: Crop } | null>(null)
  const rect = imageRect(crop.view, crop.image)
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  return (
    <div
      className={styles.crop}
      style={{ width: crop.view, height: crop.view }}
      role="application"
      aria-label={t("Avatar")}
      onPointerDown={e => {
        const p = at(e)
        const grab = cropGrab(crop, p.x, p.y)
        if (grab === "none") return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { grab, ...p, from: crop }
      }}
      onPointerMove={e => {
        const d = drag.current
        const p = at(e)
        if (!d) {
          e.currentTarget.dataset.grab = cropGrab(crop, p.x, p.y) // つかめる物でポインタの形を変える
          return
        }
        onCrop(d.grab === "edge" ? cropResized(d.from, p.x, p.y) : cropMoved(d.from, p.x - d.x, p.y - d.y))
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
    >
      <img
        className={styles.picture}
        src={url}
        alt=""
        draggable={false}
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      />
      <svg className={styles.mask} width={crop.view} height={crop.view} aria-hidden>
        <path
          fillRule="evenodd"
          d={`M0 0H${crop.view}V${crop.view}H0Z M${crop.cx - crop.r} ${crop.cy}a${crop.r} ${crop.r} 0 1 0 ${2 * crop.r} 0a${crop.r} ${crop.r} 0 1 0 ${-2 * crop.r} 0Z`}
        />
        <circle className={styles.edge} cx={crop.cx} cy={crop.cy} r={crop.r} />
      </svg>
    </div>
  )
}

// 切り抜いた所を、一辺 OUT の正方形の PNG にする（丸くするのは描く側の CSS）。作れなければ null
function cropped(image: HTMLImageElement, crop: Crop): Promise<Blob | null> {
  const canvas = document.createElement("canvas")
  canvas.width = OUT
  canvas.height = OUT
  const g = canvas.getContext("2d")
  if (!g) return Promise.resolve(null)
  const s = cropSource(crop)
  g.drawImage(image, s.x, s.y, s.size, s.size, 0, 0, OUT, OUT)
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"))
}
