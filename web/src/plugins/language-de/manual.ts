// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const DE_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Zusatzplugin: {plugin}",
  "@matomezu/manual:Removing manuals":
    "Bei der Deinstallation werden die Handbücher dieses Plugins samt Notizen und Markierungen gelöscht. Eine erneute Installation stellt Notizen und Markierungen nicht wieder her.",
  "@matomezu/manual:Manuals": "Handbücher",
  "@matomezu/manual:Read-only": "Schreibgeschützt",
  "@matomezu/manual:Codex settings": "Codex-Einstellungen",
  "@matomezu/manual:matomezu intro slides": "matomezu-Einführungsfolien",
  "@matomezu/manual:matomezu intro image": "Bild der matomezu-Einführungsfolien",
  "@matomezu/manual:Read about Codex settings": "Codex-Einstellungen nachlesen",
} as const satisfies Partial<Record<MessageKey, string>>
