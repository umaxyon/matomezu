// markdown の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Verbale di riunione",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Per annotare una riunione: cosa si è deciso e cosa resta da fare",
  "@matomezu/markdown:Weekly meeting": "Riunione settimanale",
  "@matomezu/markdown:Decided": "Deciso",
  "@matomezu/markdown:Release on the 20th": "Rilascio il 20",
  "@matomezu/markdown:Keep the old screen for a month": "Tenere la vecchia schermata per un mese",
  "@matomezu/markdown:To do": "Da fare",
  "@matomezu/markdown:Update the manual": "Aggiornare il manuale",
  "@matomezu/markdown:Tell the customers": "Avvisare i clienti",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "Stile GitHub",
  "@matomezu/markdown:Source": "Sorgente",
  "@matomezu/markdown:Preview": "Anteprima",
  "@matomezu/markdown:Source only": "Solo sorgente",
  "@matomezu/markdown:Side by side": "Affiancati",
  "@matomezu/markdown:Top and bottom": "Sopra e sotto",
  "@matomezu/markdown:Preview only": "Solo anteprima",
  "@matomezu/markdown:Panes": "Riquadri",
  "@matomezu/markdown:Line numbers": "Numeri di riga",
  "@matomezu/markdown:Underline the cursor line": "Sottolinea la riga del cursore",
  "@matomezu/markdown:Show spaces and tabs": "Mostra spazi e tab",
  "@matomezu/markdown:Tab key": "Tasto Tab",
  "@matomezu/markdown:Number of spaces": "Numero di spazi",
  "@matomezu/markdown:Spaces": "Spazi",
  "@matomezu/markdown:Tab": "Tab",
  "@matomezu/markdown:Right-click: Markdown": "Clic destro: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
