// workroom-note の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Carnets des salles de travail",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Notes que chaque salle de travail garde d'une session à l'autre : ce qui se passe, et comment travailler ici",
  "@matomezu/workroom-note:Workroom note page": "Note de la salle de travail",
  "@matomezu/workroom-note:Workroom note": "Note de la salle de travail",
  "@matomezu/workroom-note:Operations note": "Note d'exploitation",
  "@matomezu/workroom-note:Administrator's note": "Note de l'administrateur",
  "@matomezu/workroom-note:Workroom note line": "Ligne d'une note de salle de travail ou d'une note d'exploitation",
  "@matomezu/workroom-note:Workroom note lines": "Lignes des notes de la salle de travail",
  "@matomezu/workroom-note:Workroom note writers": "Rédacteurs de la note de la salle de travail",
  "@matomezu/workroom-note:Project administrator's note": "Note de l'administrateur du projet",
  "@matomezu/workroom-note:characters": "caractères",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "Le nombre maximal de caractères qu'une IA peut écrire dans la note de sa salle de travail",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "Le nombre maximal de caractères qu'une IA peut écrire dans sa note d'exploitation",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "Le nombre maximal de caractères que l'IA de l'administrateur peut écrire dans la note de l'administrateur",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "Le nombre maximal de caractères que l'IA d'un administrateur de projet peut écrire dans sa note",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} caractères",
  "@matomezu/workroom-note:Today": "Aujourd'hui",
  "@matomezu/workroom-note:{days} days ago": "Il y a {days} jours",
  "@matomezu/workroom-note:1 day ago": "Il y a 1 jour",
  "@matomezu/workroom-note:No lines yet": "Aucune ligne pour l'instant",
  "@matomezu/workroom-note:Add a line": "Ajouter une ligne",
  "@matomezu/workroom-note:Edit line": "Modifier la ligne",
  "@matomezu/workroom-note:Remove line": "Retirer la ligne",
  "@matomezu/workroom-note:Text": "Texte",
  "@matomezu/workroom-note:Note": "Note",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "Dépasse de {over} la limite de {note} ({limit} caractères)",
  "@matomezu/workroom-note:Cancel": "Annuler",
  "@matomezu/workroom-note:Save": "Enregistrer",
  "@matomezu/workroom-note:Could not write the line": "Impossible d'écrire la ligne",
  "@matomezu/workroom-note:add workroom note line":
    "Ajouter une ligne à une note de salle de travail ou d'exploitation",
  "@matomezu/workroom-note:update workroom note line":
    "Mettre à jour une ligne d'une note de salle de travail ou d'exploitation",
  "@matomezu/workroom-note:remove workroom note line":
    "Retirer une ligne d'une note de salle de travail ou d'exploitation",
} as const satisfies Partial<Record<MessageKey, string>>
