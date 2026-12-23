// 名前の箱を「上に絵、下に名前」の形にする絵: シェイプの絵（ケイパビリティ @matomezu/base:art を持つアイテム）か、サービスアイコン（base の列挙 service-icon の値）。
// 無ければ箱。シェイプの絵は、そのアイテムを字なしで描く。中身を選ばないと置けないシェイプ（サービスアイコンのシェイプなど）は、絵として選べない。
// 機能台帳に無い絵の id も、ページには残す（絵なしの枠で描く）
import { z } from "zod"
import type { CoreCatalog, ItemDef, Size } from "../../../plugin-api"
import { enumRef, NO_SERVICE_ICON, SERVICE_ICON, serviceIconOf } from "../../base"

// ids は、AI に見せる、絵として選べるシェイプの id
const pictureOf = (ids?: readonly string[]) =>
  z.union([
    z.strictObject({
      shape: z
        .string()
        .min(1)
        .describe(
          `The id of a shape (an item with the capabilities @matomezu/base:art and @matomezu/slide:on-slide)${ids ? `: ${ids.join(", ")}` : ""}.`,
        ),
    }),
    z.strictObject({ serviceIcon: enumRef(SERVICE_ICON.id) }),
  ])
export const PictureSchema = pictureOf()
// AI に見せる形（選べるシェイプは機能台帳で変わる）
export const pictureSchemaIn = (catalog: CoreCatalog) => pictureOf(pictureShapes(catalog).map(d => d.id))
export type Picture = z.infer<typeof PictureSchema>

export const SERVICE_SIDE = 56 // サービスアイコンの一辺
export const LOST_SIDE = 52 // 機能台帳に無い絵の枠の一辺

// 絵として選べるシェイプが持つケイパビリティ（スライドに置けるシェイプは、テーマキーの値がこのページにも置かれる）
const NEEDED = ["@matomezu/base:art", "@matomezu/slide:on-slide"] as const

// 絵として選べるシェイプ d を描くときの項目（字は、シーケンス図が下に書く。色の項目が無いシェイプは色なし）。選べないアイテムなら undefined
function propsOf(d: ItemDef, color?: string): object | undefined {
  if (d.kind !== "shape" || !NEEDED.every(c => d.capabilities.includes(c))) return undefined
  const colored = color === undefined ? undefined : d.props.safeParse({ caption: "", color })
  const read = colored?.success ? colored : d.props.safeParse({ caption: "" })
  return read.success ? (read.data as object) : undefined
}
export function pictureProps(catalog: CoreCatalog, shape: string, color?: string): object | undefined {
  const d = catalog.items.get(shape)
  return d && propsOf(d, color)
}

// 絵として選べるシェイプ（機能台帳の順）
export const pictureShapes = (catalog: CoreCatalog) => [...catalog.items.values()].filter(d => propsOf(d) !== undefined)

// 絵を描く大きさ
export function pictureSize(catalog: CoreCatalog, picture: Picture): Size {
  if ("serviceIcon" in picture) return { w: SERVICE_SIDE, h: SERVICE_SIDE }
  const d = catalog.items.get(picture.shape)
  return d?.kind === "shape" && propsOf(d) ? d.size : { w: LOST_SIDE, h: LOST_SIDE }
}

// 機能台帳に在る絵か
const hasPicture = (catalog: CoreCatalog, picture: Picture): boolean =>
  "serviceIcon" in picture
    ? serviceIconOf(catalog, picture.serviceIcon) !== NO_SERVICE_ICON
    : pictureProps(catalog, picture.shape) !== undefined

// 書いてはいけない絵の断り（在れば null）
export const pictureProblem = (catalog: CoreCatalog, picture: Picture): string | null =>
  hasPicture(catalog, picture)
    ? null
    : "shape" in picture
      ? `picture: ${picture.shape} is not an item drawn as a picture (one with the capabilities @matomezu/base:art and @matomezu/slide:on-slide that needs nothing but a caption)`
      : `picture: there is no service icon ${picture.serviceIcon}`

export const samePicture = (a: Picture | undefined, b: Picture | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
