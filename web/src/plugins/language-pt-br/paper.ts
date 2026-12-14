// paper の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_PAPER = {
  "@matomezu/paper:Place item": "Colocar item",
  "@matomezu/paper:Move items": "Mover itens",
  "@matomezu/paper:Update item": "Atualizar item",
  "@matomezu/paper:Resize item": "Redimensionar item",
  "@matomezu/paper:Remove items": "Remover itens",
  "@matomezu/paper:Reparent item": "Mudar o item pai",
  "@matomezu/paper:Paste items": "Colar itens",
  "@matomezu/paper:Cut": "Recortar",
  "@matomezu/paper:Settings…": "Configurações…",
  "@matomezu/paper:Copy": "Copiar",
  "@matomezu/paper:Paste": "Colar",
  "@matomezu/paper:Duplicate": "Duplicar",
  "@matomezu/paper:Cannot be copied": "Não pode ser copiado",
  "@matomezu/paper:It was copied in another matomezu": "Foi copiado em outro matomezu",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted":
    "Os plugins foram atualizados, então esta cópia não pode ser colada",
  "@matomezu/paper:Delete": "Excluir",
  "@matomezu/paper:Select all": "Selecionar tudo",
  "@matomezu/paper:Does not fit on the paper": "Não cabe no papel",
  "@matomezu/paper:No free spot": "Sem espaço livre",
  "@matomezu/paper:Paper": "Papel",
  "@matomezu/paper:Right-click: paper": "Clique direito: papel",
  "@matomezu/paper:Right-click: item": "Clique direito: item",
} as const satisfies Partial<Record<MessageKey, string>>
