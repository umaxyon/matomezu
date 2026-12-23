// 名前の箱の代わりに描く絵: シェイプは、そのアイテムのビューに字を渡さずに描く。サービスアイコンは base の絵のまま描く（色も比も変えない）
import type { ComponentType } from "react"
import type { Size } from "../../../../plugin-api"
import { type ItemViewProps, TokenScope, useCoreCatalog, useUiCatalog } from "../../../../plugin-api/ui"
import { NO_SERVICE_ICON, serviceIconOf } from "../../../base"
import { ServiceIconView } from "../../../base/ui"
import { LOST_SIDE, type Picture, pictureProps, SERVICE_SIDE } from "../picture"

export function HeadPicture({
  id,
  picture,
  color,
  size,
}: {
  id: string
  picture: Picture
  color?: string
  size: Size
}) {
  const catalog = useCoreCatalog()
  const items = useUiCatalog().items
  if ("serviceIcon" in picture)
    return <ServiceIconView icon={serviceIconOf(catalog, picture.serviceIcon)} side={SERVICE_SIDE} />
  const props = pictureProps(catalog, picture.shape, color)
  const View = items.get(picture.shape)?.view as ComponentType<ItemViewProps<object>> | undefined
  if (!View || !props) return <ServiceIconView icon={NO_SERVICE_ICON} side={LOST_SIDE} />
  return (
    <TokenScope def={picture.shape}>
      <View props={props} size={size} id={id} content={{}} zoom={1} hasChildren={false} />
    </TokenScope>
  )
}
