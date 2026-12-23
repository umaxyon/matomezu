// サービスアイコンの絵: クラウドのサービスなどの、配布元の決めた絵。base が列挙 service-icon を宣言し、値と絵はほかのプラグインが足す。
// 絵は値を足したプラグイン（値の id の頭）の files/ の直下に置く。配布元の絵を変えずに見せる物なので、色を替えず、縦横の比を保つ。
// 暗い紙で見えない絵は、配布元の暗い紙用の絵を darkFile に書く。
// 値が機能台帳に無い（足したプラグインを外した）ときは、保存した id は残し、絵が無いと示す
import { z } from "zod"
import { HEX } from "../../../core/color"
import type { CoreCatalog } from "../../../core/core-catalog"
import { NOT_SET } from "../../../core/def/setting"
import { enumValuesOf } from "../../../core/enum"
import { splitId } from "../../../core/names"
import { kit } from "../kit"

// 分類（選ぶ所に、この並びで見出しを付けて出す）
export const SERVICE_ICON_GROUPS = {
  compute: kit.message("Compute"),
  containers: kit.message("Containers"),
  storage: kit.message("Storage"),
  database: kit.message("Databases"),
  network: kit.message("Networking"),
  security: kit.message("Security"),
  integration: kit.message("Integration"),
  operations: kit.message("Operations and development"),
  analytics: kit.message("Analytics"),
  ai: kit.message("Artificial intelligence"),
  common: kit.message("General icons"),
} as const
export type ServiceIconGroup = keyof typeof SERVICE_ICON_GROUPS
const GROUPS = Object.keys(SERVICE_ICON_GROUPS) as [ServiceIconGroup, ...ServiceIconGroup[]]

const FileSchema = z
  .string()
  .max(128)
  .regex(/^[a-z0-9_-]+\.(png|jpe?g|webp)$/)

export const SERVICE_ICON = kit.defineEnum({
  id: "service-icon",
  title: "Service icon",
  aiDescription: "Official icons of cloud services and the like, supplied by plugins and drawn unchanged.",
  value: z.strictObject({
    name: z.string().min(1).max(60), // サービスの呼び名（固有の名前なので訳さない。キャプションの初めの字）
    fullName: z.string().min(1).max(120), // 正式な名前（探すときにも読む）
    group: z.enum(GROUPS),
    file: FileSchema,
    darkFile: FileSchema.optional(), // 暗い紙で代わりに描く絵
    // 枠線の色を合わせるための絵の背景色。絵そのものには色を付けない
    background: z.string().regex(HEX).optional(),
    darkBackground: z.string().regex(HEX).optional(),
  }),
})

type ServiceIconData = z.output<typeof SERVICE_ICON.value>
export interface ServiceIcon extends Omit<ServiceIconData, "background" | "darkBackground"> {
  background: string | typeof NOT_SET
  darkBackground: string | typeof NOT_SET
  id: string
  plugin: string // 絵を配るプラグイン
  darkFile: string // 暗い紙で描く絵（値が書いていなければ file と同じ）
}

type Catalog = Pick<CoreCatalog, "enumValues" | "enums">

// 機能台帳に在るサービスアイコン（機能台帳に入った順）
export const serviceIconsOf = (catalog: Catalog): ServiceIcon[] =>
  enumValuesOf(catalog, SERVICE_ICON.id).flatMap(v => {
    const data = SERVICE_ICON.value.safeParse(v.data)
    if (!data.success) return []
    const { file, darkFile, background, darkBackground } = data.data
    return [
      {
        ...data.data,
        id: v.id,
        plugin: splitId(v.id).owner ?? "",
        darkFile: darkFile ?? file,
        background: background ?? NOT_SET,
        darkBackground: darkBackground ?? background ?? NOT_SET,
      },
    ]
  })

// サービスアイコンが無い（機能台帳に無い id と、まだ選んでいないとき）
export const NO_SERVICE_ICON = "none"

// id のサービスアイコン（機能台帳に無ければ NO_SERVICE_ICON）
export const serviceIconOf = (catalog: Catalog, id: string): ServiceIcon | typeof NO_SERVICE_ICON =>
  serviceIconsOf(catalog).find(i => i.id === id) ?? NO_SERVICE_ICON

const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)

// 語のどれもが呼び名か正式な名前に入るサービスアイコンを、分類ごとにまとめる（空の分類は除く）
export function foundServiceIcons(icons: readonly ServiceIcon[], search: string) {
  const words = wordsOf(search)
  const found = icons.filter(i => {
    const text = `${i.name} ${i.fullName}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
  return GROUPS.map(group => ({ group, icons: found.filter(i => i.group === group) })).filter(s => s.icons.length > 0)
}
