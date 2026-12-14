// emoji の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Choisir un emoji dans un panneau ou avec :nom dans n'importe quel champ de texte",
  "@matomezu/emoji:Open emoji panel": "Ouvrir le panneau des emoji",
  "@matomezu/emoji:Recent emoji": "Emoji récents",
  "@matomezu/emoji:Emoji skin tone": "Teinte de peau des emoji",
  "@matomezu/emoji:No skin tone": "Aucune teinte de peau",
  "@matomezu/emoji:Light skin tone": "Teinte de peau claire",
  "@matomezu/emoji:Medium-light skin tone": "Teinte de peau moyennement claire",
  "@matomezu/emoji:Medium skin tone": "Teinte de peau moyenne",
  "@matomezu/emoji:Medium-dark skin tone": "Teinte de peau moyennement foncée",
  "@matomezu/emoji:Dark skin tone": "Teinte de peau foncée",
  "@matomezu/emoji:Skin tone": "Teinte de peau",
  "@matomezu/emoji:Search": "Rechercher",
  "@matomezu/emoji:Search results": "Résultats de la recherche",
  "@matomezu/emoji:Recently used": "Utilisés récemment",
  "@matomezu/emoji:Smileys & emotion": "Smileys et émotions",
  "@matomezu/emoji:People & body": "Personnes et corps",
  "@matomezu/emoji:Animals & nature": "Animaux et nature",
  "@matomezu/emoji:Food & drink": "Nourriture et boissons",
  "@matomezu/emoji:Travel & places": "Voyages et lieux",
  "@matomezu/emoji:Activities": "Activités",
  "@matomezu/emoji:Objects": "Objets",
  "@matomezu/emoji:Symbols": "Symboles",
  "@matomezu/emoji:Flags": "Drapeaux",
  "@matomezu/emoji:Loading emoji": "Chargement des emoji",
  "@matomezu/emoji:No emoji found": "Aucun emoji trouvé",
  "@matomezu/emoji:Cannot read emoji": "Impossible de lire les emoji",
} as const satisfies Partial<Record<MessageKey, string>>
