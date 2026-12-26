// workroom-note の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Cuadernos de las salas de trabajo",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Notas que cada sala de trabajo conserva entre sesiones: qué está pasando y cómo trabajar aquí",
  "@matomezu/workroom-note:Workroom note page": "Nota de la sala de trabajo",
  "@matomezu/workroom-note:Workroom note": "Nota de la sala de trabajo",
  "@matomezu/workroom-note:Operations note": "Nota de operaciones",
  "@matomezu/workroom-note:Administrator's note": "Nota del administrador",
  "@matomezu/workroom-note:Workroom note line": "Línea de una nota de la sala de trabajo o de operaciones",
  "@matomezu/workroom-note:Workroom note lines": "Líneas de las notas de la sala de trabajo",
  "@matomezu/workroom-note:Workroom note writers": "Quienes escriben las notas de la sala de trabajo",
  "@matomezu/workroom-note:Project administrator's note": "Nota del administrador del proyecto",
  "@matomezu/workroom-note:characters": "caracteres",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "El máximo de caracteres que una IA puede escribir en la nota de su sala de trabajo",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "El máximo de caracteres que una IA puede escribir en su nota de operaciones",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "El máximo de caracteres que la IA del administrador puede escribir en la nota del administrador",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "El máximo de caracteres que la IA de un administrador de proyecto puede escribir en su nota",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} caracteres",
  "@matomezu/workroom-note:Today": "Hoy",
  "@matomezu/workroom-note:{days} days ago": "hace {days} días",
  "@matomezu/workroom-note:1 day ago": "hace 1 día",
  "@matomezu/workroom-note:No lines yet": "Aún no hay líneas",
  "@matomezu/workroom-note:Add a line": "Agregar una línea",
  "@matomezu/workroom-note:Edit line": "Editar línea",
  "@matomezu/workroom-note:Remove line": "Quitar línea",
  "@matomezu/workroom-note:Text": "Texto",
  "@matomezu/workroom-note:Note": "Nota",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "Se superó por {over} el límite de {note} ({limit} caracteres)",
  "@matomezu/workroom-note:Cancel": "Cancelar",
  "@matomezu/workroom-note:Save": "Guardar",
  "@matomezu/workroom-note:Could not write the line": "No se pudo escribir la línea",
  "@matomezu/workroom-note:add workroom note line":
    "Agregar una línea a una nota de la sala de trabajo o de operaciones",
  "@matomezu/workroom-note:update workroom note line":
    "Actualizar una línea de una nota de la sala de trabajo o de operaciones",
  "@matomezu/workroom-note:remove workroom note line":
    "Quitar una línea de una nota de la sala de trabajo o de operaciones",
} as const satisfies Partial<Record<MessageKey, string>>
