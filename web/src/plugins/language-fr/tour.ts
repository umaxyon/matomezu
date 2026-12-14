// tour の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_TOUR = {
  "@matomezu/tour:Tour": "Visite",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Visites qu'une IA envoie à l'utilisateur par courrier",
  "@matomezu/tour:Tour mail": "Visite",
  "@matomezu/tour:Send a tour": "Envoyer une visite",
  "@matomezu/tour:Take back a tour": "Reprendre une visite",
  "@matomezu/tour:End a tour": "Terminer une visite",
  "@matomezu/tour:Take the tour ({count} spots)": "Suivre la visite ({count} étapes)",
  "@matomezu/tour:Watched to the end": "Regardée jusqu'à la fin",
  "@matomezu/tour:Stopped at {seen} / {count}": "Arrêtée à {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "L'IA a repris cette visite",
} as const satisfies Partial<Record<MessageKey, string>>
