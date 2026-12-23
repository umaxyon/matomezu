// 名前の箱を「上に絵、下に名前」の形にする絵: シェイプの絵（ケイパビリティ @matomezu/base:art を持つアイテム）か、サービスアイコン（base の列挙 service-icon の値）。
// 無ければ箱。シェイプの絵は、そのアイテムを字なしで描く。中身を選ばないと置けないシェイプ（サービスアイコンのシェイプなど）は、絵として選べない。
// 機能台帳に無い絵の id も、ページには残す（絵なしの枠で描く）
import { z } from "zod"
import type { CoreCatalog, ItemDef, Size } from "../../../plugin-api"
import { enumRef, NO_SERVICE_ICON, SERVICE_ICON, serviceIconOf } from "../../base"

// ids は、AI に見せる、絵として選べるシェイプの id
const figureOf = (ids?: readonly string[]) =>
  z.union([
    z.strictObject({
      shape: z
        .string()
        .min(1)
        .describe(
          `The id of a shape (an item with the capability @matomezu/base:art)${ids ? `: ${ids.join(", ")}` : ""}.`,
        ),
    }),
    z.strictObject({ serviceIcon: enumRef(SERVICE_ICON.id) }),
  ])
export const FigureSchema = figureOf()
// AI に見せる形（選べるシェイプは機能台帳で変わる）
export const figureSchemaIn = (catalog: CoreCatalog) => figureOf(figureShapes(catalog).map(d => d.id))
export type Figure = z.infer<typeof FigureSchema>

export const SERVICE_SIDE = 56 // サービスアイコンの一辺
export const LOST_SIDE = 52 // 機能台帳に無い絵の枠の一辺

// 絵として選べるシェイプ d を描くときの項目（字は、シーケンス図が下に書く。色の項目が無いシェイプは色なし）。選べないアイテムなら undefined
function propsOf(d: ItemDef, color?: string): object | undefined {
  if (d.kind !== "shape" || !d.capabilities.includes("@matomezu/base:art")) return undefined
  const colored = color === undefined ? undefined : d.props.safeParse({ caption: "", color })
  const read = colored?.success ? colored : d.props.safeParse({ caption: "" })
  return read.success ? (read.data as object) : undefined
}
export function figureProps(catalog: CoreCatalog, shape: string, color?: string): object | undefined {
  const d = catalog.items.get(shape)
  return d && propsOf(d, color)
}

// 絵として選べるシェイプ（機能台帳の順）
export const figureShapes = (catalog: CoreCatalog) => [...catalog.items.values()].filter(d => propsOf(d) !== undefined)

// 絵を描く大きさ
export function figureSize(catalog: CoreCatalog, figure: Figure): Size {
  if ("serviceIcon" in figure) return { w: SERVICE_SIDE, h: SERVICE_SIDE }
  const d = catalog.items.get(figure.shape)
  return d?.kind === "shape" && propsOf(d) ? d.size : { w: LOST_SIDE, h: LOST_SIDE }
}

// 機能台帳に在る絵か
const hasFigure = (catalog: CoreCatalog, figure: Figure): boolean =>
  "serviceIcon" in figure
    ? serviceIconOf(catalog, figure.serviceIcon) !== NO_SERVICE_ICON
    : figureProps(catalog, figure.shape) !== undefined

// 書いてはいけない絵の断り（在れば null）
export const figureProblem = (catalog: CoreCatalog, figure: Figure): string | null =>
  hasFigure(catalog, figure)
    ? null
    : "shape" in figure
      ? `figure: ${figure.shape} is not an item drawn as a picture (one with the capability @matomezu/base:art that needs nothing but a caption)`
      : `figure: there is no service icon ${figure.serviceIcon}`

export const sameFigure = (a: Figure | undefined, b: Figure | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
