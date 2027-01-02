// bird の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_BIRD = {
  "@matomezu/bird:Bird": "Pájaro",
  "@matomezu/bird:Add bird": "Añadir pájaro",
  "@matomezu/bird:Edit bird": "Editar pájaro",
  "@matomezu/bird:Palette": "Paleta",
  "@matomezu/bird:Facing": "Orientación",
  "@matomezu/bird:Caption": "Leyenda",
  "@matomezu/bird:Cancel": "Cancelar",
  "@matomezu/bird:Add": "Agregar",
  "@matomezu/bird:OK": "Aceptar",
} as const satisfies Partial<Record<MessageKey, string>>
