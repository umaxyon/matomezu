// favorites の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_FAVORITES = {
  "@matomezu/favorites:Favorites": "Favoritos",
  "@matomezu/favorites:Favorites of the library": "Favoritos de la biblioteca",
  "@matomezu/favorites:Favorite": "Favorito",
  "@matomezu/favorites:Add to favorites": "Agregar a favoritos",
  "@matomezu/favorites:Remove from favorites": "Quitar de favoritos",
} as const satisfies Partial<Record<MessageKey, string>>
