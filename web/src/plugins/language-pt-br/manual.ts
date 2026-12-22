// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const PT_BR_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Plugin adicionado: {plugin}",
  "@matomezu/manual:Removing manuals":
    "A desinstalação remove os manuais deste plugin e suas notas e marcas. Reinstalar o plugin não recupera essas notas e marcas.",
  "@matomezu/manual:Manuals": "Manuais",
  "@matomezu/manual:Read-only": "Somente leitura",
  "@matomezu/manual:Codex settings": "Configurações do Codex",
  "@matomezu/manual:matomezu intro slides": "Slides de apresentação do matomezu",
  "@matomezu/manual:matomezu intro image": "Imagem da apresentação do matomezu",
  "@matomezu/manual:Read about Codex settings": "Ler sobre as configurações do Codex",
} as const satisfies Partial<Record<MessageKey, string>>
