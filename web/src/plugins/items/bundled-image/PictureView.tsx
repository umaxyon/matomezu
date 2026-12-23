// 列挙の値の提供元からだけ画像を読む。画像が無い間も形と切り抜きの範囲は残す。
import { enumValuesOf, type ItemProps } from "../../../plugin-api"
import { type ItemViewProps, useCoreCatalog, useMessages } from "../../../plugin-api/ui"
import { colorPaint } from "../../base"
import { PluginImage } from "../../base/ui"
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
      <Crop file={file} props={props} />
    </div>
  )
}

function Crop({ file, props }: { file: string | undefined; props: Props }) {
  const t = useMessages(kit)
  const { area, scale, image } = props
  const missing = <span data-image-missing="">{t("No image")}</span>
  if (!file) return missing
  return (
    <PluginImage
      plugin={image.slice(0, image.indexOf(":"))}
      file={file}
      missing={missing}
      style={{ left: -area.x * scale, top: -area.y * scale, transform: `scale(${scale})` }}
    />
  )
}
