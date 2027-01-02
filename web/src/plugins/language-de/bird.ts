// bird の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_BIRD = {
  "@matomezu/bird:Bird": "Vogel",
  "@matomezu/bird:Add bird": "Vogel hinzufügen",
  "@matomezu/bird:Edit bird": "Vogel bearbeiten",
  "@matomezu/bird:Palette": "Palette",
  "@matomezu/bird:Facing": "Blickrichtung",
  "@matomezu/bird:Caption": "Beschriftung",
  "@matomezu/bird:Cancel": "Abbrechen",
  "@matomezu/bird:Add": "Hinzufügen",
  "@matomezu/bird:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
