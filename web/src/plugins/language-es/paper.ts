// paper の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_PAPER = {
  "@matomezu/paper:Place item": "Colocar elemento",
  "@matomezu/paper:Move items": "Mover elementos",
  "@matomezu/paper:Update item": "Actualizar elemento",
  "@matomezu/paper:Resize item": "Cambiar tamaño del elemento",
  "@matomezu/paper:Remove items": "Quitar elementos",
  "@matomezu/paper:Reparent item": "Cambiar el elemento superior",
  "@matomezu/paper:Paste items": "Pegar elementos",
  "@matomezu/paper:Cut": "Cortar",
  "@matomezu/paper:Settings…": "Configuración…",
  "@matomezu/paper:Copy": "Copiar",
  "@matomezu/paper:Paste": "Pegar",
  "@matomezu/paper:Duplicate": "Duplicar",
  "@matomezu/paper:Cannot be copied": "No se puede copiar",
  "@matomezu/paper:It was copied in another matomezu": "Se copió en otro matomezu",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted":
    "Los plugins se actualizaron, así que esta copia no se puede pegar",
  "@matomezu/paper:Delete": "Eliminar",
  "@matomezu/paper:Select all": "Seleccionar todo",
  "@matomezu/paper:Does not fit on the paper": "No cabe en el papel",
  "@matomezu/paper:No free spot": "No hay un lugar libre",
  "@matomezu/paper:Paper": "Papel",
  "@matomezu/paper:Right-click: paper": "Clic derecho: papel",
  "@matomezu/paper:Right-click: item": "Clic derecho: elemento",
} as const satisfies Partial<Record<MessageKey, string>>
