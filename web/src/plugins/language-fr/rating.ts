// rating の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_RATING = {
  "@matomezu/rating:Star rating": "Note en étoiles",
  "@matomezu/rating:Color": "Couleur",
  "@matomezu/rating:Step": "Pas",
  "@matomezu/rating:Per star": "Par étoile",
  "@matomezu/rating:Up to half": "Jusqu'à la demie",
  "@matomezu/rating:Star rating {value} of {max}": "Note en étoiles : {value} sur {max}",
  "@matomezu/rating:Number": "Nombre",
  "@matomezu/rating:Number hidden": "Masquer",
  "@matomezu/rating:Number shown": "Afficher",
  "@matomezu/rating:Number of stars": "Nombre d'étoiles",
  "@matomezu/rating:Caption": "Légende",
  "@matomezu/rating:Write caption": "Écrire la légende",
  "@matomezu/rating:Star rating caption writing": "Écriture de la légende de la note en étoiles",
  "@matomezu/rating:OK": "OK",
  "@matomezu/rating:Cancel": "Annuler",
  "@matomezu/rating:Does not fit on the paper": "Ne tient pas sur le papier",
} as const satisfies Partial<Record<MessageKey, string>>
