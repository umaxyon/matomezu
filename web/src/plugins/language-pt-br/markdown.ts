// markdown の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "Ata de reunião",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "Registrar uma reunião: o que foi decidido e o que falta fazer",
  "@matomezu/markdown:Weekly meeting": "Reunião semanal",
  "@matomezu/markdown:Decided": "Decidido",
  "@matomezu/markdown:Release on the 20th": "Lançamento no dia 20",
  "@matomezu/markdown:Keep the old screen for a month": "Manter a tela antiga por um mês",
  "@matomezu/markdown:To do": "A fazer",
  "@matomezu/markdown:Update the manual": "Atualizar o manual",
  "@matomezu/markdown:Tell the customers": "Avisar os clientes",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "Estilo GitHub",
  "@matomezu/markdown:Source": "Código-fonte",
  "@matomezu/markdown:Preview": "Visualização",
  "@matomezu/markdown:Source only": "Só o código-fonte",
  "@matomezu/markdown:Side by side": "Lado a lado",
  "@matomezu/markdown:Top and bottom": "Em cima e embaixo",
  "@matomezu/markdown:Preview only": "Só a visualização",
  "@matomezu/markdown:Panes": "Painéis",
  "@matomezu/markdown:Line numbers": "Números de linha",
  "@matomezu/markdown:Underline the cursor line": "Sublinhar a linha do cursor",
  "@matomezu/markdown:Show spaces and tabs": "Mostrar espaços e tabulações",
  "@matomezu/markdown:Tab key": "Tecla Tab",
  "@matomezu/markdown:Number of spaces": "Número de espaços",
  "@matomezu/markdown:Spaces": "Espaços",
  "@matomezu/markdown:Tab": "Tabulação",
  "@matomezu/markdown:Right-click: Markdown": "Clique direito: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
