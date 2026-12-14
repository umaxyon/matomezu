// favorites の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_FAVORITES = {
  "@matomezu/favorites:Favorites": "Favoritos",
  "@matomezu/favorites:Favorites of the library": "Favoritos da biblioteca",
  "@matomezu/favorites:Favorite": "Favorito",
  "@matomezu/favorites:Add to favorites": "Adicionar aos favoritos",
  "@matomezu/favorites:Remove from favorites": "Remover dos favoritos",
} as const satisfies Partial<Record<MessageKey, string>>
