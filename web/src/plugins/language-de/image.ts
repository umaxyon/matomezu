// image の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_IMAGE = {
  "@matomezu/image:Image": "Bild",
  "@matomezu/image:Import images…": "Bilder importieren…",
  "@matomezu/image:Import images": "Bilder importieren",
  "@matomezu/image:Make a scrap": "Ausschnitt erstellen",
  "@matomezu/image:Could not make the scrap": "Ausschnitt konnte nicht erstellt werden",
  "@matomezu/image:Put in the scrap tray": "In die Ausschnittablage legen",
  "@matomezu/image:No image": "Kein Bild",
  "@matomezu/image:Could not import {name}": "{name} konnte nicht importiert werden",
  "@matomezu/image:It is larger than 25MB": "Größer als 25MB",
  "@matomezu/image:It is not an image that can be imported (PNG, JPEG, GIF, WebP, SVG)":
    "Kein importierbares Bild (PNG, JPEG, GIF, WebP, SVG)",
  "@matomezu/image:The server could not take it": "Der Server konnte es nicht annehmen",
  "@matomezu/image:Right-click: image": "Rechtsklick: Bild",
} as const satisfies Partial<Record<MessageKey, string>>
