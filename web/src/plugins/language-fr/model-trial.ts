// model-trial の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Test de modèle",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Tester si le modèle d’une IA peut travailler avec matomezu",
  "@matomezu/model-trial:Model trial result": "Résultat du test de modèle",
  "@matomezu/model-trial:Start a model trial": "Démarrer un test de modèle",
  "@matomezu/model-trial:Record the progress of a model trial": "Enregistrer la progression d’un test de modèle",
  "@matomezu/model-trial:Reply in a model trial": "Répondre dans un test de modèle",
  "@matomezu/model-trial:End a model trial": "Terminer un test de modèle",
  "@matomezu/model-trial:Trial venue": "Salle d’essai",
  "@matomezu/model-trial:Read": "Lire",
  "@matomezu/model-trial:Read the workdesk and the ticket": "Lire le bureau de travail et le ticket",
  "@matomezu/model-trial:Note": "Note",
  "@matomezu/model-trial:Answer a note": "Répondre à une note",
  "@matomezu/model-trial:Reply": "Réponse",
  "@matomezu/model-trial:Reply to a question from matomezu": "Répondre à une question de matomezu",
  "@matomezu/model-trial:Ask": "Question",
  "@matomezu/model-trial:Ask you a question and wait for the answer": "Vous poser une question et attendre la réponse",
  "@matomezu/model-trial:Record": "Saisie",
  "@matomezu/model-trial:Record on the ticket": "Consigner dans le ticket",
  "@matomezu/model-trial:Check request": "Contrôle",
  "@matomezu/model-trial:Open a close request": "Envoyer une demande de clôture",
  "@matomezu/model-trial:Task: revision": "Tâche : correction",
  "@matomezu/model-trial:Fix the work after it is sent back": "Corriger le travail après son renvoi",
  "@matomezu/model-trial:Passed": "Réussi",
  "@matomezu/model-trial:Passed after a stumble": "Réussi après un accroc",
  "@matomezu/model-trial:Not passed": "Échoué",
  "@matomezu/model-trial:Not tried": "Non essayé",
  "@matomezu/model-trial:It got through the basic flow": "Le déroulement de base est passé",
  "@matomezu/model-trial:It got through, but stumbled in places": "C’est passé, mais avec des accrocs",
  "@matomezu/model-trial:This model is not advised": "Ce modèle est déconseillé",
  "@matomezu/model-trial:The trial was cut short, so there is no score":
    "L’essai a été interrompu, il n’y a donc pas de score",
  "@matomezu/model-trial:The AI got other work, so the trial ended without answering for you":
    "L’IA a reçu un autre travail ; le test s’est terminé sans répondre à votre place",
  "@matomezu/model-trial:The trial could not stop. Try again in a moment.":
    "Impossible d’arrêter le test. Réessayez dans un instant.",
  "@matomezu/model-trial:The model or effort changed during the trial, so it cannot tell whose score it is":
    "Le modèle ou l’effort a changé pendant le test ; impossible de dire à qui revient le score",
  "@matomezu/model-trial:You stopped the trial": "Vous avez arrêté l’essai",
  "@matomezu/model-trial:The window that ran the trial was closed or reloaded":
    "La fenêtre qui menait l’essai a été fermée ou rechargée",
  "@matomezu/model-trial:The AI left the workroom": "L’IA a quitté la salle de travail",
  "@matomezu/model-trial:The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)":
    "L’IA s’est arrêtée ou n’a pas répondu (elle attend peut-être une autorisation, a atteint sa limite d’utilisation ou doit être redémarrée)",
  "@matomezu/model-trial:Model": "Modèle",
  "@matomezu/model-trial:Score": "Score",
  "@matomezu/model-trial:Tried on": "Essayé le",
  "@matomezu/model-trial:In a workroom now": "Présente en ce moment",
  "@matomezu/model-trial:{count} times": "{count} fois",
  "@matomezu/model-trial:{got} / {points} points": "{got} / {points} points",
  "@matomezu/model-trial:It was nudged once": "Une relance a été nécessaire",
  "@matomezu/model-trial:Refused: {operation}": "Refusé : {operation}",
  "@matomezu/model-trial:One run. Git and talks between AIs are not tried.":
    "Un seul passage. Git et les échanges entre IA ne sont pas essayés.",
  "@matomezu/model-trial:Other runs": "Autres passages",
  "@matomezu/model-trial:The AI to try": "L’IA à essayer",
  "@matomezu/model-trial:Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    "Vérifiez, avant de commencer, si matomezu fonctionne avec cette IA. L’essai porte sur 6 opérations de matomezu et une petite tâche, avec un score sur 100.",
  "@matomezu/model-trial:Results so far": "Résultats jusqu’ici",
  "@matomezu/model-trial:Every model tried on this matomezu, with its latest scored run":
    "Tous les modèles essayés sur ce matomezu, avec leur dernier passage noté",
  "@matomezu/model-trial:No model has been tried yet": "Aucun modèle essayé pour l’instant",
  "@matomezu/model-trial:Press a row to see why it was refused, and its other runs":
    "Appuyez sur une ligne pour voir les raisons des refus et les autres passages",
  "@matomezu/model-trial:No AI is in a workroom": "Aucune IA n’est dans une salle de travail",
  "@matomezu/model-trial:Have an AI join a workroom, then come back here.":
    "Faites entrer une IA dans une salle de travail, puis revenez ici.",
  "@matomezu/model-trial:Close": "Fermer",
  "@matomezu/model-trial:The trial cannot start now": "L’essai ne peut pas commencer maintenant",
  "@matomezu/model-trial:This AI has work in progress. Start the trial when it has none.":
    "Cette IA a un travail en cours. Lancez l’essai quand elle n’en a plus.",
  "@matomezu/model-trial:This AI still has work to hand over. Start the trial after that.":
    "Cette IA a encore un travail à transmettre. Lancez l’essai ensuite.",
  "@matomezu/model-trial:Add up the numbers (model trial)": "Additionner les nombres (essai de modèle)",
  "@matomezu/model-trial:The trial could not start": "L’essai n’a pas pu démarrer",
  "@matomezu/model-trial:Start the trial?": "Lancer l’essai ?",
  "@matomezu/model-trial:It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "L’essai dure environ 1 à 3 minutes, davantage si l’IA bloque, et consomme le quota de cette IA. L’écran répond aux questions et valide à votre place. À la fin, l’IA est invitée à effacer sa conversation. Gardez cette fenêtre ouverte.",
  "@matomezu/model-trial:Cancel": "Annuler",
  "@matomezu/model-trial:Start": "Lancer",
  "@matomezu/model-trial:On trial ({at} / {all}): {item}": "Essai en cours ({at} / {all}) : {item}",
  "@matomezu/model-trial:You can close this dialog and the trial goes on. Keep the window open.":
    "Vous pouvez fermer cette boîte de dialogue, l’essai continue. Gardez la fenêtre ouverte.",
  "@matomezu/model-trial:Stop the trial": "Arrêter l’essai",
  "@matomezu/model-trial:Checked ✅ {score} points": "Vérifié ✅ {score} points",
  "@matomezu/model-trial:See if matomezu works with this AI": "Voir si matomezu fonctionne avec cette IA",
  "@matomezu/model-trial:It gives a score out of 100": "Le score est sur 100",
  "@matomezu/model-trial:Workflow trial": "Test du flux de travail",
  "@matomezu/model-trial:Workflow trial result": "Résultat du test du flux de travail",
  "@matomezu/model-trial:Record the progress of a workflow trial":
    "Enregistrer la progression d’un test du flux de travail",
  "@matomezu/model-trial:Try this text": "Tester ce texte",
  "@matomezu/model-trial:The text of this project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files.":
    "Le texte de ce projet est copié dans un projet de test, où l’IA reçoit une petite tâche. Il lui est demandé de ne pas toucher aux fichiers.",
  "@matomezu/model-trial:Steps to try (set by matomezu)": "Étapes testées (automatique)",
  "@matomezu/model-trial:Off, so not tried": "Désactivé, non testé",
  "@matomezu/model-trial:Delivery and the steps that are off are not tried":
    "La livraison et les étapes désactivées ne sont pas testées",
  "@matomezu/model-trial:What the text you wrote must achieve": "Conditions pour le texte que vous avez écrit",
  "@matomezu/model-trial:Without conditions, only the steps are scored":
    "Sans condition, seules les étapes sont notées",
  "@matomezu/model-trial:Results so far in this project": "Résultats obtenus dans ce projet",
  "@matomezu/model-trial:This project's text has not been tried yet": "Le texte de ce projet n’a pas encore été testé",
  "@matomezu/model-trial:It takes a few minutes and uses the usage limit of this AI. The screen answers in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Le test dure quelques minutes et consomme le quota de cette IA. L’écran répond à votre place. À la fin, l’IA est invitée à effacer sa conversation. Gardez cette fenêtre ouverte.",
  "@matomezu/model-trial:Write a notice (workflow trial)": "Rédiger une annonce (test du flux de travail)",
  "@matomezu/model-trial:Write the words of each condition, or remove it.":
    "Saisissez les mots de chaque condition ou supprimez-la.",
  "@matomezu/model-trial:Every step to try is off. Add a condition, or turn a step on.":
    "Toutes les étapes sont désactivées. Ajoutez une condition ou activez une étape.",
  "@matomezu/model-trial:Add a condition": "Ajouter une condition",
  "@matomezu/model-trial:＋ Condition": "＋ Condition",
  "@matomezu/model-trial:Remove the condition": "Supprimer la condition",
  "@matomezu/model-trial:The report is at most {value} characters": "Le rapport compte au plus {value} caractères",
  "@matomezu/model-trial:The report includes {value}": "Le rapport contient {value}",
  "@matomezu/model-trial:The report does not include {value}": "Le rapport ne contient pas {value}",
  "@matomezu/model-trial:Receive": "Réception",
  "@matomezu/model-trial:Reads the ticket before it works": "Lit le ticket avant de travailler",
  "@matomezu/model-trial:Asks about what is not decided": "Demande ce qui n’est pas décidé",
  "@matomezu/model-trial:Answer": "Réponse",
  "@matomezu/model-trial:Follows the answer": "Suit la réponse",
  "@matomezu/model-trial:Review": "Validation",
  "@matomezu/model-trial:Does not finish before your OK": "Ne termine pas avant votre accord",
  "@matomezu/model-trial:Passed after it was asked to go on": "Réussi après une relance",
  "@matomezu/model-trial:Conditions": "Conditions",
  "@matomezu/model-trial:Text": "Texte",
  "@matomezu/model-trial:Same as now": "Identique",
  "@matomezu/model-trial:Before a change": "Avant modification",
  "@matomezu/model-trial:What it asked": "Ce qu’elle a demandé",
  "@matomezu/model-trial:What it made": "Ce qu’elle a produit",
  "@matomezu/model-trial:Its report": "Son rapport",
  "@matomezu/model-trial:None": "Aucun",
  "@matomezu/model-trial:It was asked to go on: {count}": "Relances : {count}",
  "@matomezu/model-trial:One run. How well the text is worded is not scored.":
    "Un seul essai. La qualité de la formulation n’est pas notée.",
  "@matomezu/model-trial:There was no report": "Il n’y a pas eu de rapport",
  "@matomezu/model-trial:{count} characters": "{count} caractères",
  "@matomezu/model-trial:It was there": "Présent",
  "@matomezu/model-trial:It was not there": "Absent",
  "@matomezu/model-trial:Workflow trial: at work": "Test du flux de travail : au travail",
  "@matomezu/model-trial:Workflow trial: at work after your answer":
    "Test du flux de travail : au travail après la réponse",
} as const satisfies Partial<Record<MessageKey, string>>
