// emoji の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Scegli le emoji da un pannello o con :nome in ogni campo di testo",
  "@matomezu/emoji:Open emoji panel": "Apri pannello emoji",
  "@matomezu/emoji:Recent emoji": "Emoji recenti",
  "@matomezu/emoji:Emoji skin tone": "Carnagione delle emoji",
  "@matomezu/emoji:No skin tone": "Nessuna carnagione",
  "@matomezu/emoji:Light skin tone": "Carnagione chiara",
  "@matomezu/emoji:Medium-light skin tone": "Carnagione medio-chiara",
  "@matomezu/emoji:Medium skin tone": "Carnagione media",
  "@matomezu/emoji:Medium-dark skin tone": "Carnagione medio-scura",
  "@matomezu/emoji:Dark skin tone": "Carnagione scura",
  "@matomezu/emoji:Skin tone": "Carnagione",
  "@matomezu/emoji:Search": "Cerca",
  "@matomezu/emoji:Search results": "Risultati della ricerca",
  "@matomezu/emoji:Recently used": "Usate di recente",
  "@matomezu/emoji:Smileys & emotion": "Faccine ed emozioni",
  "@matomezu/emoji:People & body": "Persone e corpo",
  "@matomezu/emoji:Animals & nature": "Animali e natura",
  "@matomezu/emoji:Food & drink": "Cibo e bevande",
  "@matomezu/emoji:Travel & places": "Viaggi e luoghi",
  "@matomezu/emoji:Activities": "Attività",
  "@matomezu/emoji:Objects": "Oggetti",
  "@matomezu/emoji:Symbols": "Simboli",
  "@matomezu/emoji:Flags": "Bandiere",
  "@matomezu/emoji:Loading emoji": "Caricamento emoji",
  "@matomezu/emoji:No emoji found": "Nessuna emoji trovata",
  "@matomezu/emoji:Cannot read emoji": "Impossibile leggere le emoji",
} as const satisfies Partial<Record<MessageKey, string>>
