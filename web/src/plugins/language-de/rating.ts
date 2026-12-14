// rating の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_RATING = {
  "@matomezu/rating:Star rating": "Sternebewertung",
  "@matomezu/rating:Color": "Farbe",
  "@matomezu/rating:Step": "Schritt",
  "@matomezu/rating:Per star": "Pro Stern",
  "@matomezu/rating:Up to half": "Bis zur Hälfte",
  "@matomezu/rating:Star rating {value} of {max}": "Sternebewertung {value} von {max}",
  "@matomezu/rating:Number": "Zahl",
  "@matomezu/rating:Number hidden": "Ausblenden",
  "@matomezu/rating:Number shown": "Anzeigen",
  "@matomezu/rating:Number of stars": "Anzahl der Sterne",
  "@matomezu/rating:Caption": "Beschriftung",
  "@matomezu/rating:Write caption": "Beschriftung schreiben",
  "@matomezu/rating:Star rating caption writing": "Beschriftung der Sternebewertung schreiben",
  "@matomezu/rating:OK": "OK",
  "@matomezu/rating:Cancel": "Abbrechen",
  "@matomezu/rating:Does not fit on the paper": "Passt nicht auf das Papier",
} as const satisfies Partial<Record<MessageKey, string>>
