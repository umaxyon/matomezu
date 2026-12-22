// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const FR_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Plugin ajouté : {plugin}",
  "@matomezu/manual:Removing manuals":
    "La désinstallation supprime les manuels du plugin et leurs notes et marques. La réinstallation ne rétablit ni les notes ni les marques.",
  "@matomezu/manual:Manuals": "Manuels",
  "@matomezu/manual:Read-only": "Lecture seule",
  "@matomezu/manual:Codex settings": "Paramètres de Codex",
  "@matomezu/manual:matomezu intro slides": "Diapositives de présentation de matomezu",
  "@matomezu/manual:matomezu intro image": "Image de la présentation de matomezu",
  "@matomezu/manual:Read about Codex settings": "Consulter les paramètres de Codex",
} as const satisfies Partial<Record<MessageKey, string>>
