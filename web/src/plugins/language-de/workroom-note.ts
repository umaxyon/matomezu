// workroom-note の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Arbeitsraum-Notizbücher",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Notizen, die jeder Arbeitsraum über Sitzungen hinweg führt: was gerade läuft und wie man hier arbeitet",
  "@matomezu/workroom-note:Workroom note page": "Arbeitsraumnotiz",
  "@matomezu/workroom-note:Workroom note": "Arbeitsraumnotiz",
  "@matomezu/workroom-note:Operations note": "Betriebsnotiz",
  "@matomezu/workroom-note:Administrator's note": "Notiz des Administrators",
  "@matomezu/workroom-note:Workroom note line": "Zeile einer Arbeitsraumnotiz oder Betriebsnotiz",
  "@matomezu/workroom-note:Workroom note lines": "Zeilen der Notizen des Arbeitsraums",
  "@matomezu/workroom-note:Workroom note writers": "Verfasser von Arbeitsraumnotizen",
  "@matomezu/workroom-note:Project administrator's note": "Notiz des Projektadministrators",
  "@matomezu/workroom-note:characters": "Zeichen",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "Maximale Zeichenzahl, die eine KI in ihre Arbeitsraumnotiz schreiben kann",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "Maximale Zeichenzahl, die eine KI in ihre Betriebsnotiz schreiben kann",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "Maximale Zeichenzahl, die die KI des Administrators in die Notiz des Administrators schreiben kann",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "Maximale Zeichenzahl, die die KI eines Projektadministrators in ihre Notiz schreiben kann",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} Zeichen",
  "@matomezu/workroom-note:Today": "Heute",
  "@matomezu/workroom-note:{days} days ago": "vor {days} Tagen",
  "@matomezu/workroom-note:1 day ago": "vor 1 Tag",
  "@matomezu/workroom-note:No lines yet": "Noch keine Zeilen",
  "@matomezu/workroom-note:Add a line": "Zeile hinzufügen",
  "@matomezu/workroom-note:Edit line": "Zeile bearbeiten",
  "@matomezu/workroom-note:Remove line": "Zeile entfernen",
  "@matomezu/workroom-note:Text": "Text",
  "@matomezu/workroom-note:Note": "Notiz",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "Über dem Limit der {note} ({limit} Zeichen) um {over}",
  "@matomezu/workroom-note:Cancel": "Abbrechen",
  "@matomezu/workroom-note:Save": "Speichern",
  "@matomezu/workroom-note:Could not write the line": "Zeile konnte nicht geschrieben werden",
  "@matomezu/workroom-note:add workroom note line":
    "Eine Zeile zu einer Arbeitsraumnotiz oder Betriebsnotiz hinzufügen",
  "@matomezu/workroom-note:update workroom note line":
    "Eine Zeile einer Arbeitsraumnotiz oder Betriebsnotiz aktualisieren",
  "@matomezu/workroom-note:remove workroom note line": "Eine Zeile einer Arbeitsraumnotiz oder Betriebsnotiz entfernen",
} as const satisfies Partial<Record<MessageKey, string>>
