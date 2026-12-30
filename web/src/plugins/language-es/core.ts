// 土台 の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_CORE = {
  "An edit could not be saved": "No se pudo guardar una edición",
  "Timed out": "Tiempo de espera agotado",
  "This was not sent. Click the screen once, then try again":
    "No se envió. Haz clic una vez en la pantalla e inténtalo de nuevo",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "No se conservó el texto que cambió mientras la IA usaba este navegador. Compruebe lo que escribió",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Los datos escritos por otra versión del plugin se conservan, así que esto no se puede escribir",
  "Whole screen": "Toda la pantalla",
  "Screens without stages": "Pantallas sin escenario",
  "While writing text": "Al escribir texto",
  Stage: "Escenario",
  "While a dialog is open": "Mientras hay un cuadro de diálogo abierto",
  "While a context menu is open": "Mientras hay un menú contextual abierto",
  "While the right-press menu is open": "Mientras el menú de pulsación derecha está abierto",
} as const satisfies Partial<Record<MessageKey, string>>
