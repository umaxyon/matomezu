// ex11: an added plugin that declares its own enum and also adds values to an enum declared by another plugin (the directory diagram). It adds "Review" to the content icons so it can be put on folders and files (the picture is bound in ui). It also adds a bird palette to the enum base declares (bird-palette), and a bird (bird-kind): its sprite sheet and face, with their masks, in one folder under files/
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

// Adds a bird palette (three colors any bird can be painted with) to the enum base declares
export const PALETTE_CHERRY_SODA = kit.defineEnumValue({
  id: "bird-palette-cherry-soda",
  enum: "@matomezu/base:bird-palette",
  title: "Cherry Soda",
  aiDescription: "Cherry red with a soda blue flag.",
  data: { feather: "#B0243F", inner: "#FFE3E8", flag: "#5EC8E5" },
})

// Adds a bird to the enum base declares: one bird is one set of pictures, the sprite sheet and the face with their masks, in one folder of files/ (dir).
// Its pictures are copies of base's Java sparrow; its own palette is the one above
export const BIRD_HINA = kit.defineEnumValue({
  id: "bird-kind-hina",
  enum: "@matomezu/base:bird-kind",
  title: "Hina",
  aiDescription: "A chick drawn like a Java sparrow, cherry red.",
  data: {
    dir: "birds/hina",
    palette: PALETTE_CHERRY_SODA.id,
    bodyWidth: 93.33,
    gait: { walkSeconds: 6, stepSeconds: 0.22, gestureSeconds: 2.6, style: "hop" },
  },
})

// Paste the contents of a workflow JSON export into data. Users choose and review it before it becomes active.
export const TEAM = kit.defineEnumValue({
  id: "team",
  enum: "@matomezu/workflow:settings",
  title: "Team",
  aiDescription: "Team instructions shared across projects.",
  data: {
    version: 1,
    scope: "common",
    scenes: ["join", "admin", "note", "message"],
    settings: { off: [], prompts: [{ scene: "join", text: "Read your workdesk when joining." }] },
  },
})

export const EX11 = definePlugin(
  kit.plugin({ enums: [LEVEL], enumValues: [LEVEL_LOW, ICON_REVIEW, PALETTE_CHERRY_SODA, BIRD_HINA, TEAM] }),
)

export default EX11

declare module "matomezu/catalog" {
  interface EnumTable {
    "ex11:level": typeof LEVEL
  }
  interface EnumValueTable {
    "ex11:team": typeof TEAM
    "ex11:level-low": typeof LEVEL_LOW
    "ex11:icon-review": typeof ICON_REVIEW
    "ex11:bird-palette-cherry-soda": typeof PALETTE_CHERRY_SODA
    "ex11:bird-kind-hina": typeof BIRD_HINA
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
