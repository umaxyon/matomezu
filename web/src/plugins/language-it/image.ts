// image の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_IMAGE = {
  "@matomezu/image:Image": "Immagine",
  "@matomezu/image:Import images…": "Importa immagini…",
  "@matomezu/image:Import images": "Importa immagini",
  "@matomezu/image:Make a scrap": "Crea un ritaglio",
  "@matomezu/image:Could not make the scrap": "Impossibile creare il ritaglio",
  "@matomezu/image:Put in the scrap tray": "Messo nel vassoio dei ritagli",
  "@matomezu/image:No image": "Nessuna immagine",
  "@matomezu/image:Could not import {name}": "Impossibile importare {name}",
  "@matomezu/image:It is larger than 25MB": "Supera i 25MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "Non è un'immagine importabile (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "Il server non è riuscito a riceverla",
  "@matomezu/image:Right-click: image": "Clic destro: immagine",
} as const satisfies Partial<Record<MessageKey, string>>
