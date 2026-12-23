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
} as const satisfies Partial<Record<MessageKey, string>>
