// ex11: an added plugin that declares its own enum and also adds values to an enum declared by another plugin (the directory diagram). It adds "Review" to the content icons so it can be put on folders and files (the picture is bound in ui)
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"

// Its own enum (declaration) and its values
export const LEVEL = kit.defineEnum({
  id: "level",
  title: "level",
  aiDescription: "Levels of a review.",
  value: z.strictObject({ weight: z.number() }),
})
export const LEVEL_LOW = kit.defineEnumValue({
  id: "level-low",
  enum: LEVEL.id,
  title: "low",
  aiDescription: "A light review.",
  data: { weight: 1 },
})

// Adds a value to another plugin's enum
export const ICON_REVIEW = kit.defineEnumValue({
  id: "icon-review",
  enum: "@matomezu/dir:node-icon",
  title: "review",
  aiDescription: "Something waiting for a review.",
  data: { kinds: ["folder", "file"] },
})

export const EX11 = definePlugin(kit.plugin({ enums: [LEVEL], enumValues: [LEVEL_LOW, ICON_REVIEW] }))

export default EX11

declare module "matomezu/catalog" {
  interface EnumTable {
    "ex11:level": typeof LEVEL
  }
  interface EnumValueTable {
    "ex11:level-low": typeof LEVEL_LOW
    "ex11:icon-review": typeof ICON_REVIEW
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
