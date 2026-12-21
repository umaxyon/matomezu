// 列挙の値の提供元からだけ画像を読む。画像が無い間も形と切り抜きの範囲は残す。
import { useEffect, useState } from "react"
import { enumValuesOf, type ItemProps } from "../../../plugin-api"
import { type ItemViewProps, useCoreCatalog, useMessages } from "../../../plugin-api/ui"
import { colorPaint } from "../../base"
import { usePrintHold, useReadPluginImage } from "../../base/ui"
import { IMAGE, type PICTURE } from "."
import { kit } from "./kit"
import styles from "./PictureView.module.css"

type Props = ItemProps<typeof PICTURE.id>

export function PictureView({ props }: ItemViewProps<Props>) {
  const catalog = useCoreCatalog()
  const value = enumValuesOf(catalog, IMAGE.id).find(v => v.id === props.image)
  const data = IMAGE.value.safeParse(value?.data)
  const file = data.data?.file
  const line = props.line
  return (
    <div
      className={styles.frame}
      style={{ outlineColor: line === "none" ? "transparent" : line ? colorPaint(line).fill : undefined }}
    >
      <Crop key={JSON.stringify([props.image, file])} file={file} props={props} />
    </div>
  )
}

function Crop({ file, props }: { file: string | undefined; props: Props }) {
  const read = useReadPluginImage()
  const t = useMessages(kit)
  const [src, setSrc] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const { area, scale, image } = props
  usePrintHold(!file || failed || loaded)
  useEffect(() => {
    if (!file) return
    let active = true
    let url: string | undefined
    read(image.slice(0, image.indexOf(":")), file)
      .then(blob => {
        if (!active) return
        if (!blob) return setFailed(true)
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [read, image, file])
  if (!file || failed) return <span data-image-missing="">{t("No image")}</span>
  return (
    src && (
      <img
        src={src}
        alt=""
        draggable={false}
        style={{ left: -area.x * scale, top: -area.y * scale, transform: `scale(${scale})` }}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    )
  )
}
