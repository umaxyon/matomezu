// favorites の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_FAVORITES = {
  "@matomezu/favorites:Favorites": "Favoriten",
  "@matomezu/favorites:Favorites of the library": "Favoriten der Bibliothek",
  "@matomezu/favorites:Favorite": "Favorit",
  "@matomezu/favorites:Add to favorites": "Zu Favoriten hinzufügen",
  "@matomezu/favorites:Remove from favorites": "Aus Favoriten entfernen",
} as const satisfies Partial<Record<MessageKey, string>>
