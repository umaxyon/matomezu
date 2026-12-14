// tour の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_TOUR = {
  "@matomezu/tour:Tour": "Tour",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Tours que uma IA envia ao usuário por correio",
  "@matomezu/tour:Tour mail": "Tour",
  "@matomezu/tour:Send a tour": "Enviar um tour",
  "@matomezu/tour:Take back a tour": "Retirar um tour",
  "@matomezu/tour:End a tour": "Encerrar um tour",
  "@matomezu/tour:Take the tour ({count} spots)": "Fazer o tour ({count} passos)",
  "@matomezu/tour:Watched to the end": "Assistido até o fim",
  "@matomezu/tour:Stopped at {seen} / {count}": "Parou em {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "A IA retirou este tour",
} as const satisfies Partial<Record<MessageKey, string>>
