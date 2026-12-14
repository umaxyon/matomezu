// markdown の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Besprechungsnotizen",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Zum Festhalten einer Besprechung: was beschlossen wurde und was noch zu tun ist",
  "@matomezu/markdown:Weekly meeting": "Wöchentliche Besprechung",
  "@matomezu/markdown:Decided": "Beschlossen",
  "@matomezu/markdown:Release on the 20th": "Release am 20.",
  "@matomezu/markdown:Keep the old screen for a month": "Alten Bildschirm einen Monat lang behalten",
  "@matomezu/markdown:To do": "Zu tun",
  "@matomezu/markdown:Update the manual": "Handbuch aktualisieren",
  "@matomezu/markdown:Tell the customers": "Kunden informieren",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "GitHub-ähnlich",
  "@matomezu/markdown:Source": "Quelltext",
  "@matomezu/markdown:Preview": "Vorschau",
  "@matomezu/markdown:Source only": "Nur Quelltext",
  "@matomezu/markdown:Side by side": "Nebeneinander",
  "@matomezu/markdown:Top and bottom": "Übereinander",
  "@matomezu/markdown:Preview only": "Nur Vorschau",
  "@matomezu/markdown:Panes": "Bereiche",
  "@matomezu/markdown:Line numbers": "Zeilennummern",
  "@matomezu/markdown:Underline the cursor line": "Cursorzeile unterstreichen",
  "@matomezu/markdown:Show spaces and tabs": "Leerzeichen und Tabs anzeigen",
  "@matomezu/markdown:Tab key": "Tab-Taste",
  "@matomezu/markdown:Number of spaces": "Anzahl der Leerzeichen",
  "@matomezu/markdown:Spaces": "Leerzeichen",
  "@matomezu/markdown:Tab": "Tab",
  "@matomezu/markdown:Right-click: Markdown": "Rechtsklick: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
