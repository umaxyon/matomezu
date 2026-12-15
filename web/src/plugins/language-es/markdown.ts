// markdown の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Notas de reunión",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Para anotar una reunión: lo que se decidió y lo que queda por hacer",
  "@matomezu/markdown:Weekly meeting": "Reunión semanal",
  "@matomezu/markdown:Decided": "Decidido",
  "@matomezu/markdown:Release on the 20th": "Lanzamiento el día 20",
  "@matomezu/markdown:Keep the old screen for a month": "Mantener la pantalla antigua durante un mes",
  "@matomezu/markdown:To do": "Por hacer",
  "@matomezu/markdown:Update the manual": "Actualizar el manual",
  "@matomezu/markdown:Tell the customers": "Avisar a los clientes",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "Estilo GitHub",
  "@matomezu/markdown:Source": "Código",
  "@matomezu/markdown:Preview": "Vista previa",
  "@matomezu/markdown:Source only": "Solo código",
  "@matomezu/markdown:Side by side": "Lado a lado",
  "@matomezu/markdown:Top and bottom": "Arriba y abajo",
  "@matomezu/markdown:Preview only": "Solo vista previa",
  "@matomezu/markdown:Panes": "Paneles",
  "@matomezu/markdown:Line numbers": "Números de línea",
  "@matomezu/markdown:Underline the cursor line": "Subrayar la línea del cursor",
  "@matomezu/markdown:Show spaces and tabs": "Mostrar espacios y tabulaciones",
  "@matomezu/markdown:Tab key": "Tecla Tab",
  "@matomezu/markdown:Number of spaces": "Cantidad de espacios",
  "@matomezu/markdown:Spaces": "Espacios",
  "@matomezu/markdown:Tab": "Tabulación",
  "@matomezu/markdown:Right-click: Markdown": "Clic derecho: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
