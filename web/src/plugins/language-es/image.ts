// image の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_IMAGE = {
  "@matomezu/image:Image": "Imagen",
  "@matomezu/image:Import images…": "Importar imágenes…",
  "@matomezu/image:Import images": "Importar imágenes",
  "@matomezu/image:Make a scrap": "Crear un recorte",
  "@matomezu/image:Could not make the scrap": "No se pudo crear el recorte",
  "@matomezu/image:Put in the scrap tray": "Poner en la bandeja de recortes",
  "@matomezu/image:No image": "Sin imagen",
  "@matomezu/image:Could not import {name}": "No se pudo importar {name}",
  "@matomezu/image:It is larger than 25MB": "Pesa más de 25 MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "No es una imagen que se pueda importar (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "El servidor no pudo recibirla",
  "@matomezu/image:Right-click: image": "Clic derecho: imagen",
} as const satisfies Partial<Record<MessageKey, string>>
