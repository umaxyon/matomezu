// bird の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_BIRD = {
  "@matomezu/bird:Bird": "Oiseau",
  "@matomezu/bird:Add bird": "Ajouter un oiseau",
  "@matomezu/bird:Edit bird": "Modifier l’oiseau",
  "@matomezu/bird:Palette": "Palette",
  "@matomezu/bird:Facing": "Orientation",
  "@matomezu/bird:Caption": "Légende",
  "@matomezu/bird:Cancel": "Annuler",
  "@matomezu/bird:Add": "Ajouter",
  "@matomezu/bird:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
