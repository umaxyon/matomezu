// markdown の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Compte rendu de réunion",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Pour noter une réunion : ce qui a été décidé et ce qui reste à faire",
  "@matomezu/markdown:Weekly meeting": "Réunion hebdomadaire",
  "@matomezu/markdown:Decided": "Décidé",
  "@matomezu/markdown:Release on the 20th": "Sortie le 20",
  "@matomezu/markdown:Keep the old screen for a month": "Garder l'ancien écran pendant un mois",
  "@matomezu/markdown:To do": "À faire",
  "@matomezu/markdown:Update the manual": "Mettre à jour le manuel",
  "@matomezu/markdown:Tell the customers": "Prévenir les clients",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "Style GitHub",
  "@matomezu/markdown:Source": "Source",
  "@matomezu/markdown:Preview": "Aperçu",
  "@matomezu/markdown:Source only": "Source seule",
  "@matomezu/markdown:Side by side": "Côte à côte",
  "@matomezu/markdown:Top and bottom": "Haut et bas",
  "@matomezu/markdown:Preview only": "Aperçu seul",
  "@matomezu/markdown:Panes": "Volets",
  "@matomezu/markdown:Line numbers": "Numéros de ligne",
  "@matomezu/markdown:Underline the cursor line": "Souligner la ligne du curseur",
  "@matomezu/markdown:Show spaces and tabs": "Afficher les espaces et tabulations",
  "@matomezu/markdown:Tab key": "Touche Tab",
  "@matomezu/markdown:Number of spaces": "Nombre d'espaces",
  "@matomezu/markdown:Spaces": "Espaces",
  "@matomezu/markdown:Tab": "Tab",
  "@matomezu/markdown:Right-click: Markdown": "Clic droit : Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
