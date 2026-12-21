// 配布元の静止画を切り抜いて描く形。ページには列挙の値の id を残し、ファイルの場所は配布元だけが決める。
import { z } from "zod"
import { defineBuiltin } from "../../../plugin-api/builtin"
import {
  ColorSchema,
  enumRef,
  SCRAP_SCALE_TOO_SMALL,
  ScrapSchema,
  scrapScaleFits,
  scrapScaleForWidth,
  scrapSize,
} from "../../base"
import { kit } from "./kit"

export const IMAGE = kit.defineEnum({
  id: "image",
  title: "Bundled image",
  aiDescription: "Still images supplied by plugins. Use the value id to place a crop on a slide.",
  value: z.strictObject({
    file: z
      .string()
      .max(128)
      .regex(/^[a-z0-9_-]+\.(png|jpe?g|webp)$/),
  }),
})

export const PICTURE = kit.defineShape({
  id: "shape-bundled-image",
  kind: "shape",
  version: 1,
  title: "Bundled image",
  capabilities: ["resizable", "@matomezu/slide:on-slide"],
  toolbox: false,
  tokens: [{ id: kit.name("image-line"), fallback: "paper-line" }],
  props: ScrapSchema.omit({ page: true })
    .extend({
      image: enumRef(IMAGE.id),
      line: z.union([z.literal("none"), ColorSchema]).optional(),
    })
    .refine(scrapScaleFits, SCRAP_SCALE_TOO_SMALL)
    .describe(
      "A plugin image. image is a registered image value id, area is the crop in source pixels, scale the magnification. Size is area × scale. line is a border color or none.",
    ),
  size: { w: 240, h: 160 },
  min: { w: 24, h: 24 },
  sizeOf: s => scrapSize(s.props),
  resizedTo: (s, size) => ({ ...s, props: { ...s.props, scale: scrapScaleForWidth(s.props.area, size.w) } }),
  stretch: "ratio",
})

export const BUNDLED_IMAGE_PLUGIN = defineBuiltin(kit.plugin({ enums: [IMAGE], items: [PICTURE] }))

declare module "../../../core/catalog" {
  interface EnumTable {
    "@matomezu/bundled-image:image": typeof IMAGE
  }
  interface ItemTable {
    "@matomezu/bundled-image:shape-bundled-image": typeof PICTURE
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
