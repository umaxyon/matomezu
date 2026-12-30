// 土台 の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_CORE = {
  "An edit could not be saved": "Não foi possível salvar uma edição",
  "Timed out": "Tempo esgotado",
  "This was not sent. Click the screen once, then try again":
    "Isto não foi enviado. Clique uma vez na tela e tente de novo",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "O texto que mudou enquanto a IA usava este navegador não foi mantido. Confira o que você escreveu",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "Os dados escritos por outra versão do plugin são mantidos, então não é possível gravar isto",
  "Whole screen": "Tela inteira",
  "Screens without stages": "Telas sem palcos",
  "While writing text": "Ao escrever texto",
  Stage: "Palco",
  "While a dialog is open": "Com uma caixa de diálogo aberta",
  "While a context menu is open": "Com um menu de contexto aberto",
  "While the right-press menu is open": "Com o menu de pressão direita aberto",
} as const satisfies Partial<Record<MessageKey, string>>
