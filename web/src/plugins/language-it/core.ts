// 土台 の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_CORE = {
  "An edit could not be saved": "Impossibile salvare una modifica",
  "Timed out": "Tempo scaduto",
  "This was not sent. Click the screen once, then try again":
    "Non è stato inviato. Fai clic una volta sullo schermo e riprova",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "Il testo cambiato mentre l’IA usava questo browser non è stato conservato. Controlla il testo che hai scritto",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Ci sono dati scritti da un'altra versione del plugin: impossibile scrivere",
  "Whole screen": "Tutta la schermata",
  "Screens without stages": "Schermate senza vista",
  "While writing text": "Durante la scrittura",
  Stage: "Vista",
  "While a dialog is open": "Con una finestra di dialogo aperta",
  "While a context menu is open": "Con un menu contestuale aperto",
  "While the right-press menu is open": "Con il menu della pressione prolungata del tasto destro aperto",
} as const satisfies Partial<Record<MessageKey, string>>
