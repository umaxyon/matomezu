// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const ES_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Plugin añadido: {plugin}",
  "@matomezu/manual:Removing manuals":
    "Al desinstalar se eliminan los manuales de este plugin con sus notas y marcas. Al volver a instalarlo no se recuperan las notas ni las marcas.",
  "@matomezu/manual:Manuals": "Manuales",
  "@matomezu/manual:Read-only": "Solo lectura",
  "@matomezu/manual:Codex settings": "Configuración de Codex",
  "@matomezu/manual:matomezu intro slides": "Diapositivas de presentación de matomezu",
  "@matomezu/manual:matomezu intro image": "Imagen de la presentación de matomezu",
  "@matomezu/manual:Read about Codex settings": "Leer sobre la configuración de Codex",
} as const satisfies Partial<Record<MessageKey, string>>
