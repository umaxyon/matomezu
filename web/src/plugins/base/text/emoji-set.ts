// 絵文字セット: 紙の上とブックから来る名前の絵文字を描く絵柄のセット。base が列挙 emoji-set を宣言し、Noto の値を足す。ほかのプラグインも値を足せる。
// 値の data は、値を足したプラグイン（値の id の頭）が配るファイルの中の、絵の置き場 dir。絵は SVG で、名前は emojiFileName（Noto と同じ付け方）。
// 利用者の設定 emoji-set で選ぶ（既定は Noto）。選んだ値が機能台帳に無い（足したプラグインを外した）ときは、保存した値は残し、Noto で描く。
// 選んだセットに絵が無い字は、その字だけ Noto で描く
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { kit } from "../kit"

export const EMOJI_SET = kit.defineEnum({
  id: "emoji-set",
  title: "Emoji set",
  aiDescription:
    "The picture sets the emoji on the paper and in names from a book (book, page and ticket titles, notes, mail titles) are drawn with. The user chooses one in the user setting emoji-set.",
  // 絵の置き場: 値を足したプラグインが配るファイルの中の道（/ で区切る。頭と終わりに / を付けない）
  value: z.strictObject({ dir: z.string().regex(/^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/) }),
})

export type EmojiSetData = z.output<typeof EMOJI_SET.value>

const NOTO_DATA: EmojiSetData = { dir: "emoji/noto" }

export const EMOJI_SET_NOTO = kit.defineEnumValue({
  id: "emoji-set-noto",
  enum: EMOJI_SET.id,
  title: "Noto",
  aiDescription: "Google's Noto Emoji (the default).",
  data: NOTO_DATA,
})

// 利用者の設定: 絵文字セット（列挙 emoji-set の値の id）
export const USER_EMOJI_SET = kit.defineSetting({
  id: "emoji-set",
  title: "Emoji set",
  schema: z.string().min(1),
  default: EMOJI_SET_NOTO.id,
  optionTitles: { [EMOJI_SET_NOTO.id]: kit.message("Noto") },
  describe: catalog => z.enum(emojiSetIds(catalog) as [string, ...string[]]),
})

const emojiSetIds = (catalog: Pick<CoreCatalog, "enumValues" | "enums">) =>
  enumValuesOf(catalog, EMOJI_SET.id).map(v => v.id)

// 絵の置き場: 配るプラグインの id と、その中の道
export interface EmojiPlace {
  plugin: string
  dir: string
}

const pluginOf = (valueId: string) => valueId.slice(0, valueId.indexOf(":"))

// 絵文字セットの値 id（利用者の設定の値）の絵の置き場。機能台帳に無いか形に合わない値なら Noto
export function emojiPlaceOf(catalog: Pick<CoreCatalog, "enumValues" | "enums">, id: unknown): EmojiPlace {
  const value = enumValuesOf(catalog, EMOJI_SET.id).find(v => v.id === id)
  const data = EMOJI_SET.value.safeParse(value?.data)
  if (!value || !data.success) return NOTO_PLACE
  return { plugin: pluginOf(value.id), dir: data.data.dir }
}

export const NOTO_PLACE: EmojiPlace = { plugin: pluginOf(EMOJI_SET_NOTO.id), dir: NOTO_DATA.dir }
