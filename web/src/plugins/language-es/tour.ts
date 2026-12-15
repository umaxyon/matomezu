// tour の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_TOUR = {
  "@matomezu/tour:Tour": "Recorrido",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Recorridos que una IA envía al usuario por correo",
  "@matomezu/tour:Tour mail": "Recorrido",
  "@matomezu/tour:Send a tour": "Enviar un recorrido",
  "@matomezu/tour:Take back a tour": "Retirar un recorrido",
  "@matomezu/tour:End a tour": "Terminar un recorrido",
  "@matomezu/tour:Take the tour ({count} spots)": "Hacer el recorrido ({count} pasos)",
  "@matomezu/tour:Watched to the end": "Visto hasta el final",
  "@matomezu/tour:Stopped at {seen} / {count}": "Detenido en {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "La IA retiró este recorrido",
} as const satisfies Partial<Record<MessageKey, string>>
