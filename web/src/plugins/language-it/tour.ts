// tour の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_TOUR = {
  "@matomezu/tour:Tour": "Tour",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Tour che un'IA invia all'utente per posta",
  "@matomezu/tour:Tour mail": "Tour",
  "@matomezu/tour:Send a tour": "Invia un tour",
  "@matomezu/tour:Take back a tour": "Ritira un tour",
  "@matomezu/tour:End a tour": "Termina un tour",
  "@matomezu/tour:Take the tour ({count} spots)": "Fai il tour ({count} tappe)",
  "@matomezu/tour:Watched to the end": "Visto fino in fondo",
  "@matomezu/tour:Stopped at {seen} / {count}": "Fermato a {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "L'IA ha ritirato questo tour",
} as const satisfies Partial<Record<MessageKey, string>>
