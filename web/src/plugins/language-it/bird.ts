// bird の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_BIRD = {
  "@matomezu/bird:Bird": "Uccello",
  "@matomezu/bird:Add bird": "Aggiungi uccello",
  "@matomezu/bird:Edit bird": "Modifica uccello",
  "@matomezu/bird:Palette": "Palette",
  "@matomezu/bird:Facing": "Orientamento",
  "@matomezu/bird:Caption": "Didascalia",
  "@matomezu/bird:Cancel": "Annulla",
  "@matomezu/bird:Add": "Aggiungi",
  "@matomezu/bird:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
