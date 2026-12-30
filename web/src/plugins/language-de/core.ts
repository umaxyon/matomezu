// 土台 の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_CORE = {
  "An edit could not be saved": "Eine Änderung konnte nicht gespeichert werden",
  "Timed out": "Zeitüberschreitung",
  "This was not sent. Click the screen once, then try again":
    "Dies wurde nicht gesendet. Klicken Sie einmal auf den Bildschirm und versuchen Sie es erneut",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "Text, der sich geändert hat, während die KI diesen Browser benutzte, wurde nicht übernommen. Prüfen Sie Ihren Text",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Daten einer anderen Version des Plugins sind vorhanden, daher kann nicht geschrieben werden",
  "Whole screen": "Ganzer Bildschirm",
  "Screens without stages": "Bildschirme ohne Bühnen",
  "While writing text": "Beim Schreiben von Text",
  Stage: "Bühne",
  "While a dialog is open": "Solange ein Dialog geöffnet ist",
  "While a context menu is open": "Solange ein Kontextmenü geöffnet ist",
  "While the right-press menu is open": "Solange das Rechtsdruck-Menü geöffnet ist",
} as const satisfies Partial<Record<MessageKey, string>>
