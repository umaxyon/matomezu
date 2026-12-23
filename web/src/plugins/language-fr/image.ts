// image の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_IMAGE = {
  "@matomezu/image:Image": "Image",
  "@matomezu/image:Import images…": "Importer des images…",
  "@matomezu/image:Import images": "Importer des images",
  "@matomezu/image:Make a scrap": "Créer un extrait",
  "@matomezu/image:Could not make the scrap": "Impossible de créer l'extrait",
  "@matomezu/image:Put in the scrap tray": "Mettre dans le bac à extraits",
  "@matomezu/image:No image": "Aucune image",
  "@matomezu/image:Could not import {name}": "Impossible d'importer {name}",
  "@matomezu/image:It is larger than 25MB": "Dépasse 25 Mo",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "Ce n'est pas une image importable (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "Le serveur n'a pas pu la prendre",
  "@matomezu/image:Right-click: image": "Clic droit : image",
} as const satisfies Partial<Record<MessageKey, string>>
