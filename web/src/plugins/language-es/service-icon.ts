// service-icon の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Icono de servicio",
  "@matomezu/service-icon:Add service icon": "Agregar icono de servicio",
  "@matomezu/service-icon:Edit service icon": "Editar icono de servicio",
  "@matomezu/service-icon:Caption": "Leyenda",
  "@matomezu/service-icon:Cancel": "Cancelar",
  "@matomezu/service-icon:Add": "Agregar",
  "@matomezu/service-icon:OK": "Aceptar",
} as const satisfies Partial<Record<MessageKey, string>>
