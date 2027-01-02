// bird の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_BIRD = {
  "@matomezu/bird:Bird": "Pássaro",
  "@matomezu/bird:Add bird": "Adicionar pássaro",
  "@matomezu/bird:Edit bird": "Editar pássaro",
  "@matomezu/bird:Palette": "Paleta",
  "@matomezu/bird:Facing": "Direção",
  "@matomezu/bird:Caption": "Legenda",
  "@matomezu/bird:Cancel": "Cancelar",
  "@matomezu/bird:Add": "Adicionar",
  "@matomezu/bird:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
