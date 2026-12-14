// emoji の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Elija un emoji desde un panel o con :nombre en cualquier campo de texto",
  "@matomezu/emoji:Open emoji panel": "Abrir panel de emojis",
  "@matomezu/emoji:Recent emoji": "Emojis recientes",
  "@matomezu/emoji:Emoji skin tone": "Tono de piel del emoji",
  "@matomezu/emoji:No skin tone": "Sin tono de piel",
  "@matomezu/emoji:Light skin tone": "Tono de piel claro",
  "@matomezu/emoji:Medium-light skin tone": "Tono de piel medio claro",
  "@matomezu/emoji:Medium skin tone": "Tono de piel medio",
  "@matomezu/emoji:Medium-dark skin tone": "Tono de piel medio oscuro",
  "@matomezu/emoji:Dark skin tone": "Tono de piel oscuro",
  "@matomezu/emoji:Skin tone": "Tono de piel",
  "@matomezu/emoji:Search": "Buscar",
  "@matomezu/emoji:Search results": "Resultados de la búsqueda",
  "@matomezu/emoji:Recently used": "Usados recientemente",
  "@matomezu/emoji:Smileys & emotion": "Emoticonos y emociones",
  "@matomezu/emoji:People & body": "Personas y cuerpo",
  "@matomezu/emoji:Animals & nature": "Animales y naturaleza",
  "@matomezu/emoji:Food & drink": "Comida y bebida",
  "@matomezu/emoji:Travel & places": "Viajes y lugares",
  "@matomezu/emoji:Activities": "Actividades",
  "@matomezu/emoji:Objects": "Objetos",
  "@matomezu/emoji:Symbols": "Símbolos",
  "@matomezu/emoji:Flags": "Banderas",
  "@matomezu/emoji:Loading emoji": "Cargando emojis",
  "@matomezu/emoji:No emoji found": "No se encontraron emojis",
  "@matomezu/emoji:Cannot read emoji": "No se pueden leer los emojis",
} as const satisfies Partial<Record<MessageKey, string>>
