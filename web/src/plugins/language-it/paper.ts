// paper の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_PAPER = {
  "@matomezu/paper:Place item": "Posiziona elemento",
  "@matomezu/paper:Move items": "Sposta elementi",
  "@matomezu/paper:Update item": "Aggiorna elemento",
  "@matomezu/paper:Resize item": "Ridimensiona elemento",
  "@matomezu/paper:Remove items": "Rimuovi elementi",
  "@matomezu/paper:Attach to edge": "Attacca al bordo",
  "@matomezu/paper:Detach from edge": "Stacca dal bordo",
  "@matomezu/paper:Reparent item": "Cambia genitore elemento",
  "@matomezu/paper:Paste items": "Incolla elementi",
  "@matomezu/paper:Cut": "Taglia",
  "@matomezu/paper:Settings…": "Impostazioni…",
  "@matomezu/paper:Copy": "Copia",
  "@matomezu/paper:Paste": "Incolla",
  "@matomezu/paper:Duplicate": "Duplica",
  "@matomezu/paper:Cannot be copied": "Non si può copiare",
  "@matomezu/paper:Delete": "Elimina",
  "@matomezu/paper:Select all": "Seleziona tutto",
  "@matomezu/paper:Does not fit on the paper": "Non entra nella carta",
  "@matomezu/paper:No free spot": "Nessun posto libero",
  "@matomezu/paper:Paper": "Carta",
  "@matomezu/paper:Right-click: paper": "Clic destro: carta",
  "@matomezu/paper:Right-click: item": "Clic destro: elemento",
} as const satisfies Partial<Record<MessageKey, string>>
