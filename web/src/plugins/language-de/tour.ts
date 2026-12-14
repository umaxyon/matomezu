// tour の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_TOUR = {
  "@matomezu/tour:Tour": "Rundgang",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Rundgänge, die eine KI dem Benutzer per Post schickt",
  "@matomezu/tour:Tour mail": "Rundgang",
  "@matomezu/tour:Send a tour": "Rundgang senden",
  "@matomezu/tour:Take back a tour": "Rundgang zurückziehen",
  "@matomezu/tour:End a tour": "Rundgang beenden",
  "@matomezu/tour:Take the tour ({count} spots)": "Rundgang machen ({count} Stationen)",
  "@matomezu/tour:Watched to the end": "Bis zum Ende angesehen",
  "@matomezu/tour:Stopped at {seen} / {count}": "Bei {seen} / {count} beendet",
  "@matomezu/tour:The AI took this tour back": "Die KI hat diesen Rundgang zurückgezogen",
} as const satisfies Partial<Record<MessageKey, string>>
