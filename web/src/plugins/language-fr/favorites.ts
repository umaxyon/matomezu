// favorites の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_FAVORITES = {
  "@matomezu/favorites:Favorites": "Favoris",
  "@matomezu/favorites:Favorites of the library": "Favoris de la bibliothèque",
  "@matomezu/favorites:Favorite": "Favori",
  "@matomezu/favorites:Add to favorites": "Ajouter aux favoris",
  "@matomezu/favorites:Remove from favorites": "Retirer des favoris",
} as const satisfies Partial<Record<MessageKey, string>>
