// emoji の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Emojis in einer Leiste oder mit :name in jedem Textfeld wählen",
  "@matomezu/emoji:Open emoji panel": "Emoji-Leiste öffnen",
  "@matomezu/emoji:Recent emoji": "Letzte Emojis",
  "@matomezu/emoji:Emoji skin tone": "Hautton der Emojis",
  "@matomezu/emoji:No skin tone": "Kein Hautton",
  "@matomezu/emoji:Light skin tone": "Heller Hautton",
  "@matomezu/emoji:Medium-light skin tone": "Mittelheller Hautton",
  "@matomezu/emoji:Medium skin tone": "Mittlerer Hautton",
  "@matomezu/emoji:Medium-dark skin tone": "Mitteldunkler Hautton",
  "@matomezu/emoji:Dark skin tone": "Dunkler Hautton",
  "@matomezu/emoji:Skin tone": "Hautton",
  "@matomezu/emoji:Search": "Suchen",
  "@matomezu/emoji:Search results": "Suchergebnisse",
  "@matomezu/emoji:Recently used": "Zuletzt verwendet",
  "@matomezu/emoji:Smileys & emotion": "Smileys & Emotionen",
  "@matomezu/emoji:People & body": "Personen & Körper",
  "@matomezu/emoji:Animals & nature": "Tiere & Natur",
  "@matomezu/emoji:Food & drink": "Essen & Trinken",
  "@matomezu/emoji:Travel & places": "Reisen & Orte",
  "@matomezu/emoji:Activities": "Aktivitäten",
  "@matomezu/emoji:Objects": "Objekte",
  "@matomezu/emoji:Symbols": "Symbole",
  "@matomezu/emoji:Flags": "Flaggen",
  "@matomezu/emoji:Loading emoji": "Emojis werden geladen",
  "@matomezu/emoji:No emoji found": "Keine Emojis gefunden",
  "@matomezu/emoji:Cannot read emoji": "Emojis können nicht gelesen werden",
} as const satisfies Partial<Record<MessageKey, string>>
