// paper の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_PAPER = {
  "@matomezu/paper:Place item": "Placer l'élément",
  "@matomezu/paper:Move items": "Déplacer les éléments",
  "@matomezu/paper:Update item": "Mettre à jour l'élément",
  "@matomezu/paper:Resize item": "Redimensionner l'élément",
  "@matomezu/paper:Remove items": "Retirer les éléments",
  "@matomezu/paper:Reparent item": "Changer le parent de l'élément",
  "@matomezu/paper:Paste items": "Coller les éléments",
  "@matomezu/paper:Cut": "Couper",
  "@matomezu/paper:Settings…": "Paramètres…",
  "@matomezu/paper:Copy": "Copier",
  "@matomezu/paper:Paste": "Coller",
  "@matomezu/paper:Duplicate": "Dupliquer",
  "@matomezu/paper:Cannot be copied": "Ne peut pas être copié",
  "@matomezu/paper:It was copied in another matomezu": "Il a été copié dans un autre matomezu",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted":
    "Les plugins ont été mis à jour : cette copie ne peut pas être collée",
  "@matomezu/paper:Delete": "Supprimer",
  "@matomezu/paper:Select all": "Tout sélectionner",
  "@matomezu/paper:Does not fit on the paper": "Ne tient pas sur le papier",
  "@matomezu/paper:No free spot": "Aucune place libre",
  "@matomezu/paper:Paper": "Papier",
  "@matomezu/paper:Right-click: paper": "Clic droit : papier",
  "@matomezu/paper:Right-click: item": "Clic droit : élément",
} as const satisfies Partial<Record<MessageKey, string>>
