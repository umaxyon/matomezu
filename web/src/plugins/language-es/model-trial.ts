// model-trial の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Prueba de modelo",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Probar si el modelo de una IA puede trabajar con matomezu",
  "@matomezu/model-trial:Model trial result": "Resultado de la prueba de modelo",
  "@matomezu/model-trial:Start a model trial": "Iniciar una prueba de modelo",
  "@matomezu/model-trial:Record the progress of a model trial": "Registrar el progreso de una prueba de modelo",
  "@matomezu/model-trial:Reply in a model trial": "Responder en una prueba de modelo",
  "@matomezu/model-trial:End a model trial": "Terminar una prueba de modelo",
  "@matomezu/model-trial:Trial venue": "Sala de pruebas",
  "@matomezu/model-trial:Read": "Leer",
  "@matomezu/model-trial:Read the workdesk and the ticket": "Leer el escritorio de trabajo y el ticket",
  "@matomezu/model-trial:Note": "Nota",
  "@matomezu/model-trial:Answer a note": "Responder a una nota",
  "@matomezu/model-trial:Reply": "Respuesta",
  "@matomezu/model-trial:Reply to a question from matomezu": "Responder a una pregunta de matomezu",
  "@matomezu/model-trial:Ask": "Pregunta",
  "@matomezu/model-trial:Ask you a question and wait for the answer": "Hacerle una pregunta y esperar la respuesta",
  "@matomezu/model-trial:Record": "Registro",
  "@matomezu/model-trial:Record on the ticket": "Registrar en el ticket",
  "@matomezu/model-trial:Check request": "Revisión",
  "@matomezu/model-trial:Open a close request": "Enviar una solicitud de cierre",
  "@matomezu/model-trial:Task: revision": "Tarea: corrección",
  "@matomezu/model-trial:Fix the work after it is sent back": "Corregir el trabajo cuando se devuelve",
  "@matomezu/model-trial:Passed": "Superado",
  "@matomezu/model-trial:Passed after a stumble": "Superado tras un tropiezo",
  "@matomezu/model-trial:Not passed": "No superado",
  "@matomezu/model-trial:Not tried": "Sin probar",
  "@matomezu/model-trial:It got through the basic flow": "Completó el flujo básico",
  "@matomezu/model-trial:It got through, but stumbled in places": "Lo completó, pero con tropiezos",
  "@matomezu/model-trial:This model is not advised": "Este modelo no es recomendable",
  "@matomezu/model-trial:The trial was cut short, so there is no score":
    "La prueba se interrumpió, así que no hay puntuación",
  "@matomezu/model-trial:The AI got other work, so the trial ended without answering for you":
    "La IA recibió otro trabajo, así que la prueba terminó sin responder por usted",
  "@matomezu/model-trial:The trial could not stop. Try again in a moment.":
    "No se pudo detener la prueba. Inténtelo de nuevo en un momento.",
  "@matomezu/model-trial:The model or effort changed during the trial, so it cannot tell whose score it is":
    "El modelo o el effort cambió durante la prueba, así que no se sabe de quién es la puntuación",
  "@matomezu/model-trial:You stopped the trial": "Usted detuvo la prueba",
  "@matomezu/model-trial:The window that ran the trial was closed or reloaded":
    "La ventana que llevaba la prueba se cerró o se recargó",
  "@matomezu/model-trial:The AI left the workroom": "La IA salió de la sala de trabajo",
  "@matomezu/model-trial:The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)":
    "La IA se detuvo o no respondió (quizá espera un permiso, alcanzó su límite de uso o necesita reiniciarse)",
  "@matomezu/model-trial:Model": "Modelo",
  "@matomezu/model-trial:Score": "Puntuación",
  "@matomezu/model-trial:Tried on": "Fecha",
  "@matomezu/model-trial:In a workroom now": "Ahora en una sala",
  "@matomezu/model-trial:{count} times": "{count} veces",
  "@matomezu/model-trial:{got} / {points} points": "{got} / {points} puntos",
  "@matomezu/model-trial:It was nudged once": "Hubo que insistir una vez",
  "@matomezu/model-trial:Refused: {operation}": "Rechazado: {operation}",
  "@matomezu/model-trial:One run. Git and talks between AIs are not tried.":
    "Una sola ejecución. No se prueban Git ni las conversaciones entre IA.",
  "@matomezu/model-trial:Other runs": "Otras ejecuciones",
  "@matomezu/model-trial:The AI to try": "La IA que se prueba",
  "@matomezu/model-trial:Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    "Averigüe, antes de empezar, si matomezu funciona con esta IA. Se prueban 6 operaciones de matomezu y una tarea pequeña, con una puntuación sobre 100.",
  "@matomezu/model-trial:Results so far": "Resultados hasta ahora",
  "@matomezu/model-trial:Every model tried on this matomezu, with its latest scored run":
    "Todos los modelos probados en este matomezu, con su última ejecución puntuada",
  "@matomezu/model-trial:No model has been tried yet": "Aún no se ha probado ningún modelo",
  "@matomezu/model-trial:Press a row to see why it was refused, and its other runs":
    "Pulse una fila para ver por qué se rechazó y sus otras ejecuciones",
  "@matomezu/model-trial:No AI is in a workroom": "No hay ninguna IA en una sala de trabajo",
  "@matomezu/model-trial:Have an AI join a workroom, then come back here.":
    "Haga que una IA se una a una sala de trabajo y vuelva aquí.",
  "@matomezu/model-trial:Close": "Cerrar",
  "@matomezu/model-trial:The trial cannot start now": "La prueba no puede empezar ahora",
  "@matomezu/model-trial:This AI has work in progress. Start the trial when it has none.":
    "Esta IA tiene un trabajo en curso. Inicie la prueba cuando no tenga ninguno.",
  "@matomezu/model-trial:This AI still has work to hand over. Start the trial after that.":
    "Esta IA aún tiene un trabajo por traspasar. Inicie la prueba después.",
  "@matomezu/model-trial:Add up the numbers (model trial)": "Sumar los números (prueba de modelo)",
  "@matomezu/model-trial:The trial could not start": "No se pudo iniciar la prueba",
  "@matomezu/model-trial:Start the trial?": "¿Iniciar la prueba?",
  "@matomezu/model-trial:It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Tarda de 1 a 3 minutos, o más si la IA se atasca, y consume el límite de uso de esta IA. La pantalla responde a las preguntas y da el visto bueno por usted. Al terminar, se pide a la IA que borre su conversación. Mantenga abierta esta ventana.",
  "@matomezu/model-trial:Cancel": "Cancelar",
  "@matomezu/model-trial:Start": "Iniciar",
  "@matomezu/model-trial:On trial ({at} / {all}): {item}": "En prueba ({at} / {all}): {item}",
  "@matomezu/model-trial:You can close this dialog and the trial goes on. Keep the window open.":
    "Puede cerrar este diálogo y la prueba continuará. Mantenga abierta la ventana.",
  "@matomezu/model-trial:Stop the trial": "Detener la prueba",
  "@matomezu/model-trial:Checked ✅ {score} points": "Comprobado ✅ {score} puntos",
  "@matomezu/model-trial:See if matomezu works with this AI": "Comprobar si matomezu funciona con esta IA",
  "@matomezu/model-trial:It gives a score out of 100": "Da una puntuación sobre 100",
} as const satisfies Partial<Record<MessageKey, string>>
