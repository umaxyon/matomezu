// question の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_QUESTION = {
  "@matomezu/question:Question": "Pregunta",
  "@matomezu/question:Ask the user": "Preguntar al usuario",
  "@matomezu/question:Not asked yet": "Aún sin preguntar",
  "@matomezu/question:Closed without answering": "Cerrada sin responder",
  "@matomezu/question:Withdrawn by the AI": "Retirada por la IA",
  "@matomezu/question:Pick one": "Elegir uno",
  "@matomezu/question:Pick any": "Elegir los que quiera",
  "@matomezu/question:Recommended": "Recomendada",
  "@matomezu/question:Other answer or note": "Otra respuesta o nota",
  "@matomezu/question:Other answer, note or clipboard image": "Otra respuesta, nota o imagen del portapapeles",
  "@matomezu/question:Close without answering": "Cerrar sin responder",
  "@matomezu/question:🐦 You asked the AI. You can answer when it answers":
    "🐦 Ha consultado a la IA. Podrá responder cuando ella responda",
  "@matomezu/question:🐦 The AI read it. You can answer when it answers":
    "🐦 La IA lo leyó. Podrá responder cuando ella responda",
  "@matomezu/question:🐦 You are talking with the AI in the console. You can answer when you are done":
    "🐦 Está hablando con la IA en la consola. Podrá responder cuando termine",
  "@matomezu/question:Stop asking": "Dejar de consultar",
  "@matomezu/question:Back to answering": "Volver a responder",
  "@matomezu/question:(Pointed at this question)": "(Señalado en esta pregunta)",
  "@matomezu/question:⚠ A choice you picked is gone. Pick again":
    "⚠ Una opción que eligió ya no existe. Elija de nuevo",
  "@matomezu/question:⚠ Pick again": "⚠ Elija de nuevo",
  "@matomezu/question:Back": "Atrás",
  "@matomezu/question:Next": "Siguiente",
  "@matomezu/question:Check your answers": "Revise sus respuestas",
  "@matomezu/question:Not answered": "Sin responder",
  "@matomezu/question:Submit": "Enviar",
  "@matomezu/question:A choice no longer asked": "Una opción que ya no se pregunta",
  "@matomezu/question:“{text}”": '"{text}"',
  "@matomezu/question:{chosen} “{text}”": '{chosen} "{text}"',
  "@matomezu/question:Images: {count}": "Imágenes: {count}",
  "@matomezu/question:, ": ", ",
  "@matomezu/question:Questions": "Preguntas",
  "@matomezu/question:Check": "Revisar",
  "@matomezu/question:Answers are kept as you go":
    "Sus respuestas se guardan sobre la marcha. Puede volver y continuar más tarde",
  "@matomezu/question:Press a row to go back to its question": "Pulse una fila para volver a su pregunta",
  "@matomezu/question:Answer": "Responder",
  "@matomezu/question:Edit": "Editar",
  "@matomezu/question:From “{page}”": 'De "{page}"',
  "@matomezu/question:Open the original page": "Abrir la página original",
  "@matomezu/question:The original page is gone": "La página original ya no existe",
  "@matomezu/question:More in": "Más en",
  "@matomezu/question:Take the tour": "Hacer el recorrido",
  "@matomezu/question:{count} spots": "{count} pasos",
  "@matomezu/question:The explanation page is gone": "La página de explicación ya no existe",
  "@matomezu/question:Right-click: question": "Clic derecho: pregunta",
} as const satisfies Partial<Record<MessageKey, string>>
