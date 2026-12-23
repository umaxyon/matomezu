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
  "@matomezu/model-trial:Workflow trial": "Prueba del flujo de trabajo",
  "@matomezu/model-trial:Workflow trial result": "Resultado de la prueba del flujo de trabajo",
  "@matomezu/model-trial:Record the progress of a workflow trial":
    "Registrar el progreso de una prueba del flujo de trabajo",
  "@matomezu/model-trial:Try this text": "Probar este texto",
  "@matomezu/model-trial:The text of this project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files.":
    "El texto de este proyecto se copia en un proyecto de prueba, donde la IA recibe una pequeña tarea. Se le pide que no toque archivos.",
  "@matomezu/model-trial:Steps to try (set by matomezu)": "Pasos que se prueban (automático)",
  "@matomezu/model-trial:Off, so not tried": "Desactivado, no se prueba",
  "@matomezu/model-trial:Delivery and the steps that are off are not tried":
    "La entrega y los pasos desactivados no se prueban",
  "@matomezu/model-trial:What the text you wrote must achieve": "Condiciones para el texto que escribió",
  "@matomezu/model-trial:Without conditions, only the steps are scored": "Sin condiciones, solo se puntúan los pasos",
  "@matomezu/model-trial:Results so far in this project": "Resultados hasta ahora en este proyecto",
  "@matomezu/model-trial:This project's text has not been tried yet": "El texto de este proyecto aún no se ha probado",
  "@matomezu/model-trial:It takes a few minutes and uses the usage limit of this AI. The screen answers in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Tarda unos minutos y consume el límite de uso de esta IA. La pantalla responde por usted. Al terminar, se pide a la IA que borre su conversación. Mantenga abierta esta ventana.",
  "@matomezu/model-trial:Write a notice (workflow trial)": "Escribir un aviso (prueba del flujo de trabajo)",
  "@matomezu/model-trial:Write the words of each condition, or remove it.":
    "Escriba las palabras de cada condición o quítela.",
  "@matomezu/model-trial:Every step to try is off. Add a condition, or turn a step on.":
    "Todos los pasos están desactivados. Añada una condición o active un paso.",
  "@matomezu/model-trial:Add a condition": "Añadir una condición",
  "@matomezu/model-trial:＋ Condition": "＋ Condición",
  "@matomezu/model-trial:Remove the condition": "Quitar la condición",
  "@matomezu/model-trial:The report is at most {value} characters": "El informe tiene como máximo {value} caracteres",
  "@matomezu/model-trial:The report includes {value}": "El informe incluye {value}",
  "@matomezu/model-trial:The report does not include {value}": "El informe no incluye {value}",
  "@matomezu/model-trial:Receive": "Recepción",
  "@matomezu/model-trial:Reads the ticket before it works": "Lee el ticket antes de trabajar",
  "@matomezu/model-trial:Asks about what is not decided": "Pregunta lo que no está decidido",
  "@matomezu/model-trial:Answer": "Respuesta",
  "@matomezu/model-trial:Follows the answer": "Sigue la respuesta",
  "@matomezu/model-trial:Review": "Revisión",
  "@matomezu/model-trial:Does not finish before your OK": "No termina antes de su visto bueno",
  "@matomezu/model-trial:Passed after it was asked to go on": "Logrado tras pedirle que siguiera",
  "@matomezu/model-trial:Conditions": "Condiciones",
  "@matomezu/model-trial:Text": "Texto",
  "@matomezu/model-trial:Same as now": "Igual que ahora",
  "@matomezu/model-trial:Before a change": "Antes de un cambio",
  "@matomezu/model-trial:What it asked": "Lo que preguntó",
  "@matomezu/model-trial:What it made": "Lo que hizo",
  "@matomezu/model-trial:Its report": "Su informe",
  "@matomezu/model-trial:None": "Ninguno",
  "@matomezu/model-trial:It was asked to go on: {count}": "Veces que se le pidió seguir: {count}",
  "@matomezu/model-trial:One run. How well the text is worded is not scored.":
    "Una sola prueba. No se puntúa la calidad de la redacción.",
  "@matomezu/model-trial:There was no report": "No hubo informe",
  "@matomezu/model-trial:{count} characters": "{count} caracteres",
  "@matomezu/model-trial:It was there": "Estaba",
  "@matomezu/model-trial:It was not there": "No estaba",
  "@matomezu/model-trial:Workflow trial: at work": "Prueba del flujo de trabajo: trabajando",
  "@matomezu/model-trial:Workflow trial: at work after your answer":
    "Prueba del flujo de trabajo: trabajando tras la respuesta",
} as const satisfies Partial<Record<MessageKey, string>>
