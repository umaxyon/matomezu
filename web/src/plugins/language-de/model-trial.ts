// model-trial の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Modelltest",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Testen, ob das Modell einer KI mit matomezu arbeiten kann",
  "@matomezu/model-trial:Model trial result": "Ergebnis des Modelltests",
  "@matomezu/model-trial:Start a model trial": "Modelltest starten",
  "@matomezu/model-trial:Record the progress of a model trial": "Fortschritt eines Modelltests festhalten",
  "@matomezu/model-trial:Reply in a model trial": "Im Modelltest antworten",
  "@matomezu/model-trial:End a model trial": "Modelltest beenden",
  "@matomezu/model-trial:Trial venue": "Testraum",
  "@matomezu/model-trial:Read": "Lesen",
  "@matomezu/model-trial:Read the workdesk and the ticket": "Arbeitstisch und Ticket lesen",
  "@matomezu/model-trial:Note": "Notiz",
  "@matomezu/model-trial:Answer a note": "Eine Notiz beantworten",
  "@matomezu/model-trial:Reply": "Antwort",
  "@matomezu/model-trial:Reply to a question from matomezu": "Auf eine Frage von matomezu antworten",
  "@matomezu/model-trial:Ask": "Frage",
  "@matomezu/model-trial:Ask you a question and wait for the answer":
    "Ihnen eine Frage stellen und auf die Antwort warten",
  "@matomezu/model-trial:Record": "Eintrag",
  "@matomezu/model-trial:Record on the ticket": "Im Ticket festhalten",
  "@matomezu/model-trial:Check request": "Prüfung",
  "@matomezu/model-trial:Open a close request": "Eine Abschlussanfrage stellen",
  "@matomezu/model-trial:Task: revision": "Aufgabe: Nachbesserung",
  "@matomezu/model-trial:Fix the work after it is sent back": "Die Arbeit nach der Rückgabe nachbessern",
  "@matomezu/model-trial:Passed": "Geschafft",
  "@matomezu/model-trial:Passed after a stumble": "Nach einem Stolpern geschafft",
  "@matomezu/model-trial:Not passed": "Nicht geschafft",
  "@matomezu/model-trial:Not tried": "Nicht versucht",
  "@matomezu/model-trial:It got through the basic flow": "Der grundlegende Ablauf hat geklappt",
  "@matomezu/model-trial:It got through, but stumbled in places": "Es hat geklappt, aber mit Stolperern",
  "@matomezu/model-trial:This model is not advised": "Dieses Modell ist nicht zu empfehlen",
  "@matomezu/model-trial:The trial was cut short, so there is no score":
    "Der Test wurde abgebrochen, daher gibt es keine Punkte",
  "@matomezu/model-trial:The AI got other work, so the trial ended without answering for you":
    "Die KI hat andere Arbeit bekommen, daher endete der Test, ohne für Sie zu antworten",
  "@matomezu/model-trial:The trial could not stop. Try again in a moment.":
    "Der Test konnte nicht beendet werden. Versuchen Sie es gleich noch einmal.",
  "@matomezu/model-trial:The model or effort changed during the trial, so it cannot tell whose score it is":
    "Modell oder Effort hat sich während des Tests geändert, daher ist unklar, wem die Punkte gehören",
  "@matomezu/model-trial:You stopped the trial": "Sie haben den Test beendet",
  "@matomezu/model-trial:The window that ran the trial was closed or reloaded":
    "Das Fenster, in dem der Test lief, wurde geschlossen oder neu geladen",
  "@matomezu/model-trial:The AI left the workroom": "Die KI hat den Arbeitsraum verlassen",
  "@matomezu/model-trial:The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)":
    "Die KI hat angehalten oder nicht geantwortet (vielleicht wartet sie auf eine Erlaubnis, hat ihr Nutzungslimit erreicht oder muss neu gestartet werden)",
  "@matomezu/model-trial:Model": "Modell",
  "@matomezu/model-trial:Score": "Punkte",
  "@matomezu/model-trial:Tried on": "Getestet am",
  "@matomezu/model-trial:In a workroom now": "Gerade im Arbeitsraum",
  "@matomezu/model-trial:{count} times": "{count}-mal",
  "@matomezu/model-trial:{got} / {points} points": "{got} / {points} Punkte",
  "@matomezu/model-trial:It was nudged once": "Es wurde einmal nachgehakt",
  "@matomezu/model-trial:Refused: {operation}": "Abgelehnt: {operation}",
  "@matomezu/model-trial:One run. Git and talks between AIs are not tried.":
    "Ein Durchlauf. Git und Gespräche zwischen KIs werden nicht getestet.",
  "@matomezu/model-trial:Other runs": "Andere Durchläufe",
  "@matomezu/model-trial:The AI to try": "Die zu testende KI",
  "@matomezu/model-trial:Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    "Finden Sie vor dem Start heraus, ob matomezu mit dieser KI funktioniert. Getestet werden 6 matomezu-Vorgänge und eine kleine Aufgabe; das Ergebnis sind bis zu 100 Punkte.",
  "@matomezu/model-trial:Results so far": "Bisherige Ergebnisse",
  "@matomezu/model-trial:Every model tried on this matomezu, with its latest scored run":
    "Alle auf diesem matomezu getesteten Modelle mit dem letzten bewerteten Durchlauf",
  "@matomezu/model-trial:No model has been tried yet": "Noch kein Modell getestet",
  "@matomezu/model-trial:Press a row to see why it was refused, and its other runs":
    "Klicken Sie auf eine Zeile, um Ablehnungsgründe und andere Durchläufe zu sehen",
  "@matomezu/model-trial:No AI is in a workroom": "Keine KI ist in einem Arbeitsraum",
  "@matomezu/model-trial:Have an AI join a workroom, then come back here.":
    "Lassen Sie eine KI einem Arbeitsraum beitreten und kommen Sie dann zurück.",
  "@matomezu/model-trial:Close": "Schließen",
  "@matomezu/model-trial:The trial cannot start now": "Der Test kann jetzt nicht beginnen",
  "@matomezu/model-trial:This AI has work in progress. Start the trial when it has none.":
    "Diese KI arbeitet gerade an etwas. Starten Sie den Test, wenn sie nichts zu tun hat.",
  "@matomezu/model-trial:This AI still has work to hand over. Start the trial after that.":
    "Diese KI muss noch eine Arbeit übergeben. Starten Sie den Test danach.",
  "@matomezu/model-trial:Add up the numbers (model trial)": "Zahlen zusammenzählen (Modelltest)",
  "@matomezu/model-trial:The trial could not start": "Der Test konnte nicht starten",
  "@matomezu/model-trial:Start the trial?": "Test starten?",
  "@matomezu/model-trial:It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Dauert etwa 1 bis 3 Minuten, länger, wenn die KI hängen bleibt, und verbraucht das Nutzungskontingent dieser KI. Fragen und das OK übernimmt der Bildschirm für Sie. Am Ende wird die KI gebeten, ihre Unterhaltung zu leeren. Lassen Sie dieses Fenster offen.",
  "@matomezu/model-trial:Cancel": "Abbrechen",
  "@matomezu/model-trial:Start": "Starten",
  "@matomezu/model-trial:On trial ({at} / {all}): {item}": "Im Test ({at} / {all}): {item}",
  "@matomezu/model-trial:You can close this dialog and the trial goes on. Keep the window open.":
    "Sie können diesen Dialog schließen, der Test läuft weiter. Lassen Sie das Fenster offen.",
  "@matomezu/model-trial:Stop the trial": "Test beenden",
  "@matomezu/model-trial:Checked ✅ {score} points": "Geprüft ✅ {score} Punkte",
  "@matomezu/model-trial:See if matomezu works with this AI": "Testen, ob matomezu mit dieser KI funktioniert",
  "@matomezu/model-trial:It gives a score out of 100": "Das Ergebnis sind bis zu 100 Punkte",
  "@matomezu/model-trial:Workflow trial": "Workflow-Test",
  "@matomezu/model-trial:Workflow trial result": "Ergebnis des Workflow-Tests",
  "@matomezu/model-trial:Record the progress of a workflow trial": "Fortschritt eines Workflow-Tests aufzeichnen",
  "@matomezu/model-trial:Try this text": "Diesen Text testen",
  "@matomezu/model-trial:The text of this project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files.":
    "Der Text dieses Projekts wird in ein Testprojekt kopiert, und die KI bekommt dort eine kleine Aufgabe. Sie wird gebeten, keine Dateien anzufassen.",
  "@matomezu/model-trial:Steps to try (set by matomezu)": "Getestete Schritte (automatisch)",
  "@matomezu/model-trial:Off, so not tried": "Aus, wird nicht getestet",
  "@matomezu/model-trial:Delivery and the steps that are off are not tried":
    "Lieferung und ausgeschaltete Schritte werden nicht getestet",
  "@matomezu/model-trial:What the text you wrote must achieve": "Bedingungen für Ihren eigenen Text",
  "@matomezu/model-trial:Without conditions, only the steps are scored": "Ohne Bedingungen zählen nur die Schritte",
  "@matomezu/model-trial:Results so far in this project": "Bisherige Ergebnisse in diesem Projekt",
  "@matomezu/model-trial:This project's text has not been tried yet":
    "Der Text dieses Projekts wurde noch nicht getestet",
  "@matomezu/model-trial:It takes a few minutes and uses the usage limit of this AI. The screen answers in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Dauert einige Minuten und verbraucht das Nutzungskontingent dieser KI. Der Bildschirm antwortet für Sie. Am Ende wird die KI gebeten, ihre Unterhaltung zu leeren. Lassen Sie dieses Fenster offen.",
  "@matomezu/model-trial:Write a notice (workflow trial)": "Eine Mitteilung schreiben (Workflow-Test)",
  "@matomezu/model-trial:Write the words of each condition, or remove it.":
    "Geben Sie die Wörter jeder Bedingung ein oder entfernen Sie sie.",
  "@matomezu/model-trial:Every step to try is off. Add a condition, or turn a step on.":
    "Alle getesteten Schritte sind aus. Fügen Sie eine Bedingung hinzu oder schalten Sie einen Schritt ein.",
  "@matomezu/model-trial:Add a condition": "Bedingung hinzufügen",
  "@matomezu/model-trial:＋ Condition": "＋ Bedingung",
  "@matomezu/model-trial:Remove the condition": "Bedingung entfernen",
  "@matomezu/model-trial:The report is at most {value} characters": "Der Bericht hat höchstens {value} Zeichen",
  "@matomezu/model-trial:The report includes {value}": "Der Bericht enthält {value}",
  "@matomezu/model-trial:The report does not include {value}": "Der Bericht enthält nicht {value}",
  "@matomezu/model-trial:Receive": "Annahme",
  "@matomezu/model-trial:Reads the ticket before it works": "Liest das Ticket vor der Arbeit",
  "@matomezu/model-trial:Asks about what is not decided": "Fragt nach Ungeklärtem",
  "@matomezu/model-trial:Answer": "Antwort",
  "@matomezu/model-trial:Follows the answer": "Folgt der Antwort",
  "@matomezu/model-trial:Review": "Prüfung",
  "@matomezu/model-trial:Does not finish before your OK": "Schließt nicht vor Ihrem OK ab",
  "@matomezu/model-trial:Passed after it was asked to go on": "Nach Aufforderung geschafft",
  "@matomezu/model-trial:Conditions": "Bedingungen",
  "@matomezu/model-trial:Text": "Text",
  "@matomezu/model-trial:Same as now": "Wie jetzt",
  "@matomezu/model-trial:Before a change": "Vor einer Änderung",
  "@matomezu/model-trial:What it asked": "Was sie gefragt hat",
  "@matomezu/model-trial:What it made": "Was sie erstellt hat",
  "@matomezu/model-trial:Its report": "Ihr Bericht",
  "@matomezu/model-trial:None": "Keine",
  "@matomezu/model-trial:It was asked to go on: {count}": "Aufforderungen zum Weitermachen: {count}",
  "@matomezu/model-trial:One run. How well the text is worded is not scored.":
    "Ein Durchlauf. Wie gut etwas formuliert ist, wird nicht bewertet.",
  "@matomezu/model-trial:There was no report": "Es gab keinen Bericht",
  "@matomezu/model-trial:{count} characters": "{count} Zeichen",
  "@matomezu/model-trial:It was there": "War vorhanden",
  "@matomezu/model-trial:It was not there": "War nicht vorhanden",
  "@matomezu/model-trial:Workflow trial: at work": "Workflow-Test: arbeitet",
  "@matomezu/model-trial:Workflow trial: at work after your answer": "Workflow-Test: arbeitet nach der Antwort",
} as const satisfies Partial<Record<MessageKey, string>>
