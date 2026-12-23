// サービスアイコンの形のビュー: 絵を上の真ん中に、キャプションをすぐ下に描く
import type { ItemProps } from "../../../plugin-api"
import { type ItemViewProps, useCoreCatalog } from "../../../plugin-api/ui"
import { serviceIconOf } from "../../base"
import { FigureCaption, ServiceIconView } from "../../base/ui"
import styles from "./ServiceIconShapeView.module.css"
import { type SERVICE_ICON_SHAPE, serviceIconLayout } from "./service-icon"

export function ServiceIconShapeView({ props, size }: ItemViewProps<ItemProps<typeof SERVICE_ICON_SHAPE.id>>) {
  const catalog = useCoreCatalog()
  const { lines, align } = serviceIconLayout(props, size.w)
  return (
    <div className={styles.shape}>
      <ServiceIconView icon={serviceIconOf(catalog, props.icon)} side={props.side} />
      <FigureCaption lines={lines} align={align} />
    </div>
  )
}
