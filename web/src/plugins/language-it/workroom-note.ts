// workroom-note の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Note delle stanze di lavoro",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Note che ogni stanza di lavoro tiene tra le sessioni: cosa succede e come lavorare qui",
  "@matomezu/workroom-note:Workroom note page": "Nota della stanza di lavoro",
  "@matomezu/workroom-note:Workroom note": "Nota della stanza di lavoro",
  "@matomezu/workroom-note:Operations note": "Nota operativa",
  "@matomezu/workroom-note:Administrator's note": "Nota dell'amministratore",
  "@matomezu/workroom-note:Workroom note line": "Riga di una nota della stanza di lavoro o di una nota operativa",
  "@matomezu/workroom-note:Workroom note lines": "Righe delle note della stanza di lavoro",
  "@matomezu/workroom-note:Workroom note writers": "Chi scrive le note della stanza di lavoro",
  "@matomezu/workroom-note:Project administrator's note": "Nota dell'amministratore del progetto",
  "@matomezu/workroom-note:characters": "caratteri",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "Il massimo di caratteri che un'IA può scrivere nella nota della sua stanza di lavoro",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "Il massimo di caratteri che un'IA può scrivere nella sua nota operativa",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "Il massimo di caratteri che l'IA amministratore può scrivere nella nota dell'amministratore",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "Il massimo di caratteri che l'IA amministratore di un progetto può scrivere nella sua nota",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} caratteri",
  "@matomezu/workroom-note:Today": "Oggi",
  "@matomezu/workroom-note:{days} days ago": "{days} giorni fa",
  "@matomezu/workroom-note:1 day ago": "1 giorno fa",
  "@matomezu/workroom-note:No lines yet": "Ancora nessuna riga",
  "@matomezu/workroom-note:Add a line": "Aggiungi una riga",
  "@matomezu/workroom-note:Edit line": "Modifica riga",
  "@matomezu/workroom-note:Remove line": "Rimuovi riga",
  "@matomezu/workroom-note:Text": "Testo",
  "@matomezu/workroom-note:Note": "Nota",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "{note}: limite di {limit} caratteri superato di {over}",
  "@matomezu/workroom-note:Cancel": "Annulla",
  "@matomezu/workroom-note:Save": "Salva",
  "@matomezu/workroom-note:Could not write the line": "Impossibile scrivere la riga",
  "@matomezu/workroom-note:add workroom note line": "Aggiungi una riga a una nota della stanza di lavoro o operativa",
  "@matomezu/workroom-note:update workroom note line":
    "Aggiorna una riga di una nota della stanza di lavoro o operativa",
  "@matomezu/workroom-note:remove workroom note line":
    "Rimuovi una riga di una nota della stanza di lavoro o operativa",
} as const satisfies Partial<Record<MessageKey, string>>
