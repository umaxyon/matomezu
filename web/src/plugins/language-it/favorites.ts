// favorites の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_FAVORITES = {
  "@matomezu/favorites:Favorites of the library": "Preferiti della biblioteca",
  "@matomezu/favorites:Favorite": "Preferito",
  "@matomezu/favorites:Add to favorites": "Aggiungi ai preferiti",
  "@matomezu/favorites:Remove from favorites": "Rimuovi dai preferiti",
} as const satisfies Partial<Record<MessageKey, string>>
