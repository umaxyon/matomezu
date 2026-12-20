// paper の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_PAPER = {
  "@matomezu/paper:Place item": "Element platzieren",
  "@matomezu/paper:Move items": "Elemente verschieben",
  "@matomezu/paper:Update item": "Element aktualisieren",
  "@matomezu/paper:Resize item": "Elementgröße ändern",
  "@matomezu/paper:Remove items": "Elemente entfernen",
  "@matomezu/paper:Reparent item": "Element neu zuordnen",
  "@matomezu/paper:Paste items": "Elemente einfügen",
  "@matomezu/paper:Cut": "Ausschneiden",
  "@matomezu/paper:Settings…": "Einstellungen…",
  "@matomezu/paper:Copy": "Kopieren",
  "@matomezu/paper:Paste": "Einfügen",
  "@matomezu/paper:Duplicate": "Duplizieren",
  "@matomezu/paper:Cannot be copied": "Kann nicht kopiert werden",
  "@matomezu/paper:It was copied in another matomezu": "Es wurde in einem anderen matomezu kopiert",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted":
    "Die Plugins wurden aktualisiert, daher kann diese Kopie nicht eingefügt werden",
  "@matomezu/paper:Delete": "Löschen",
  "@matomezu/paper:Select all": "Alles auswählen",
  "@matomezu/paper:Does not fit on the paper": "Passt nicht auf das Papier",
  "@matomezu/paper:No free spot": "Kein freier Platz",
  "@matomezu/paper:Paper": "Papier",
  "@matomezu/paper:Right-click: paper": "Rechtsklick: Papier",
  "@matomezu/paper:Right-click: item": "Rechtsklick: Element",
} as const satisfies Partial<Record<MessageKey, string>>
