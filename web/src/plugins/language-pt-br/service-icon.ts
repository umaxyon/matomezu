// service-icon の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Ícone de serviço",
  "@matomezu/service-icon:Add service icon": "Adicionar ícone de serviço",
  "@matomezu/service-icon:Edit service icon": "Editar ícone de serviço",
  "@matomezu/service-icon:Caption": "Legenda",
  "@matomezu/service-icon:Cancel": "Cancelar",
  "@matomezu/service-icon:Add": "Adicionar",
  "@matomezu/service-icon:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
