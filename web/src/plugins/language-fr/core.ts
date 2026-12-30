// 土台 の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_CORE = {
  "An edit could not be saved": "Une modification n'a pas pu être enregistrée",
  "Timed out": "Délai d'attente dépassé",
  "This was not sent. Click the screen once, then try again":
    "Rien n’a été envoyé. Cliquez une fois sur l’écran, puis réessayez",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "Le texte modifié pendant que l’IA utilisait ce navigateur n’a pas été conservé. Vérifiez votre texte",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Les données écrites par une autre version du plugin sont conservées, l'écriture est donc impossible",
  "Whole screen": "Tout l'écran",
  "Screens without stages": "Écrans sans scène",
  "While writing text": "Pendant la saisie de texte",
  Stage: "Scène",
  "While a dialog is open": "Pendant qu'une boîte de dialogue est ouverte",
  "While a context menu is open": "Pendant qu'un menu contextuel est ouvert",
  "While the right-press menu is open": "Pendant que le menu d'appui droit est ouvert",
} as const satisfies Partial<Record<MessageKey, string>>
