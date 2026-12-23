// 名前の箱の代わりに描く絵: シェイプは、そのアイテムのビューに字を渡さずに描く。サービスアイコンは base の絵のまま描く（色も比も変えない）
import type { ComponentType } from "react"
import type { Size } from "../../../../plugin-api"
import { type ItemViewProps, TokenScope, useCoreCatalog, useUiCatalog } from "../../../../plugin-api/ui"
import { NO_SERVICE_ICON, serviceIconOf } from "../../../base"
import { ServiceIconView } from "../../../base/ui"
import { type Figure, figureProps, hasFigure, LOST_SIDE, SERVICE_SIDE } from "../figure"

export function HeadFigure({ id, figure, color, size }: { id: string; figure: Figure; color?: string; size: Size }) {
  const catalog = useCoreCatalog()
  const items = useUiCatalog().items
  if ("serviceIcon" in figure)
    return <ServiceIconView icon={serviceIconOf(catalog, figure.serviceIcon)} side={SERVICE_SIDE} />
  const View = hasFigure(catalog, figure)
    ? (items.get(figure.shape)?.view as ComponentType<ItemViewProps<ReturnType<typeof figureProps>>> | undefined)
    : undefined
  if (!View) return <ServiceIconView icon={NO_SERVICE_ICON} side={LOST_SIDE} />
  return (
    <TokenScope def={figure.shape}>
      <View props={figureProps(color)} size={size} id={id} content={{}} zoom={1} hasChildren={false} />
    </TokenScope>
  )
}
