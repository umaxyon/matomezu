// 描画シェイプを描く所（レイヤーのアイテム・紙・置こうとしている途中の見え方）が引く、その種類のビューと、
// そのプラグインのテーマキー（--<名前>）の値。描く要素の style に tokens を置き、その中に View を描く
import type { ComponentType, CSSProperties } from "react"
import type { PlacedShape } from "../../../../plugin-api"
import { type ItemViewProps, useCoreCatalog, useTokenScope, useUiCatalog } from "../../../../plugin-api/ui"
import { NO_SIZE, shapeContentOf, slideScaleOf } from "../../../base"
import { ScaledContent } from "../../../base/ui"

export type SlideItemView = ComponentType<ItemViewProps<PlacedShape["props"]>>

export function useSlideItemView(item: string): { View: SlideItemView | undefined; tokens: CSSProperties } {
  const ui = useUiCatalog()
  const tokens = useTokenScope(item)
  return { View: ui.items.get(item)?.view as SlideItemView | undefined, tokens }
}

// 形 shape（紙の上の大きさを w・h に書いた形）の中身を、その種類のビュー View で描く。拡大率を持つ形は、描く大きさに描いて拡大する（base の slideScaleOf）
export function SlideShapeContent({ shape, View, zoom }: { shape: PlacedShape; View: SlideItemView; zoom: number }) {
  const catalog = useCoreCatalog()
  const sized = slideScaleOf(catalog, shape)
  const outer = { w: shape.w ?? 0, h: shape.h ?? 0 }
  const scale = sized === NO_SIZE ? 1 : sized.scale
  const size = sized === NO_SIZE ? outer : sized.drawn
  return (
    <ScaledContent scale={scale} size={size}>
      <View
        props={shape.props}
        size={size}
        id={shape.id}
        content={shapeContentOf(catalog, shape)}
        zoom={zoom * scale}
        hasChildren={false}
      />
    </ScaledContent>
  )
}
