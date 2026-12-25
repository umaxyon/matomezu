// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const IT_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Plugin aggiuntivo: {plugin}",
  "@matomezu/manual:Removing manuals":
    "La disinstallazione rimuove i manuali di questo plugin, con le note e i segni su di essi. Reinstallando, note e segni non tornano.",
  "@matomezu/manual:Read-only": "Sola lettura",
  "@matomezu/manual:Codex settings": "Impostazioni di Codex",
  "@matomezu/manual:matomezu intro slides": "Diapositive di presentazione di matomezu",
  "@matomezu/manual:matomezu intro image": "Immagine di presentazione di matomezu",
  "@matomezu/manual:Read about Codex settings": "Leggi le impostazioni di Codex",
} as const satisfies Partial<Record<MessageKey, string>>
