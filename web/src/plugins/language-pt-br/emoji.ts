// emoji の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_EMOJI = {
  "@matomezu/emoji:Emoji": "Emoji",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "Escolha emojis em um painel ou com :nome em qualquer campo de texto",
  "@matomezu/emoji:Open emoji panel": "Abrir painel de emojis",
  "@matomezu/emoji:Recent emoji": "Emojis recentes",
  "@matomezu/emoji:Emoji skin tone": "Tom de pele dos emojis",
  "@matomezu/emoji:No skin tone": "Sem tom de pele",
  "@matomezu/emoji:Light skin tone": "Tom de pele claro",
  "@matomezu/emoji:Medium-light skin tone": "Tom de pele médio-claro",
  "@matomezu/emoji:Medium skin tone": "Tom de pele médio",
  "@matomezu/emoji:Medium-dark skin tone": "Tom de pele médio-escuro",
  "@matomezu/emoji:Dark skin tone": "Tom de pele escuro",
  "@matomezu/emoji:Skin tone": "Tom de pele",
  "@matomezu/emoji:Search": "Pesquisar",
  "@matomezu/emoji:Search results": "Resultados da pesquisa",
  "@matomezu/emoji:Recently used": "Usados recentemente",
  "@matomezu/emoji:Smileys & emotion": "Carinhas e emoções",
  "@matomezu/emoji:People & body": "Pessoas e corpo",
  "@matomezu/emoji:Animals & nature": "Animais e natureza",
  "@matomezu/emoji:Food & drink": "Comidas e bebidas",
  "@matomezu/emoji:Travel & places": "Viagens e lugares",
  "@matomezu/emoji:Activities": "Atividades",
  "@matomezu/emoji:Objects": "Objetos",
  "@matomezu/emoji:Symbols": "Símbolos",
  "@matomezu/emoji:Flags": "Bandeiras",
  "@matomezu/emoji:Loading emoji": "Carregando emojis",
  "@matomezu/emoji:No emoji found": "Nenhum emoji encontrado",
  "@matomezu/emoji:Cannot read emoji": "Não foi possível ler os emojis",
} as const satisfies Partial<Record<MessageKey, string>>
