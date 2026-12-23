// image の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_IMAGE = {
  "@matomezu/image:Image": "Imagem",
  "@matomezu/image:Import images…": "Importar imagens…",
  "@matomezu/image:Import images": "Importar imagens",
  "@matomezu/image:Make a scrap": "Fazer um recorte",
  "@matomezu/image:Could not make the scrap": "Não foi possível fazer o recorte",
  "@matomezu/image:Put in the scrap tray": "Colocar na bandeja de recortes",
  "@matomezu/image:No image": "Sem imagem",
  "@matomezu/image:Could not import {name}": "Não foi possível importar {name}",
  "@matomezu/image:It is larger than 25MB": "É maior que 25 MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "Não é uma imagem que possa ser importada (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "O servidor não conseguiu aceitá-la",
  "@matomezu/image:Right-click: image": "Clique direito: imagem",
} as const satisfies Partial<Record<MessageKey, string>>
