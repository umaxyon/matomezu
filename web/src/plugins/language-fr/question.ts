// question の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_QUESTION = {
  "@matomezu/question:Question": "Question",
  "@matomezu/question:Ask the user": "Demander à l'utilisateur",
  "@matomezu/question:Not asked yet": "Pas encore posée",
  "@matomezu/question:Closed without answering": "Fermée sans réponse",
  "@matomezu/question:Withdrawn by the AI": "Retirée par l'IA",
  "@matomezu/question:Pick one": "Choisir une réponse",
  "@matomezu/question:Pick any": "Choisir une ou plusieurs réponses",
  "@matomezu/question:Recommended": "Recommandé",
  "@matomezu/question:Other answer or note": "Autre réponse ou note",
  "@matomezu/question:Other answer, note or clipboard image": "Autre réponse, note ou image du presse-papiers",
  "@matomezu/question:Close without answering": "Fermer sans répondre",
  "@matomezu/question:🐦 You asked the AI. You can answer when it answers":
    "🐦 Vous avez interrogé l'IA. Vous pourrez répondre quand elle répondra",
  "@matomezu/question:🐦 The AI read it. You can answer when it answers":
    "🐦 L'IA l'a lu. Vous pourrez répondre quand elle répondra",
  "@matomezu/question:🐦 You are talking with the AI in the console. You can answer when you are done":
    "🐦 Vous discutez avec l'IA dans la console. Vous pourrez répondre quand vous aurez fini",
  "@matomezu/question:Stop asking": "Ne plus demander",
  "@matomezu/question:Back to answering": "Revenir aux réponses",
  "@matomezu/question:(Pointed at this question)": "(Pointé sur cette question)",
  "@matomezu/question:⚠ A choice you picked is gone. Pick again":
    "⚠ Un choix sélectionné a disparu. Choisissez à nouveau",
  "@matomezu/question:⚠ Pick again": "⚠ Choisissez à nouveau",
  "@matomezu/question:Back": "Retour",
  "@matomezu/question:Next": "Suivant",
  "@matomezu/question:Check your answers": "Vérifier vos réponses",
  "@matomezu/question:Not answered": "Sans réponse",
  "@matomezu/question:Submit": "Envoyer",
  "@matomezu/question:A choice no longer asked": "Un choix qui n'est plus proposé",
  "@matomezu/question:“{text}”": "« {text} »",
  "@matomezu/question:{chosen} “{text}”": "{chosen} « {text} »",
  "@matomezu/question:Images: {count}": "Images : {count}",
  "@matomezu/question:, ": ", ",
  "@matomezu/question:Questions": "Questions",
  "@matomezu/question:Check": "Vérifier",
  "@matomezu/question:Answers are kept as you go":
    "Vos réponses sont gardées au fur et à mesure. Vous pouvez revenir continuer plus tard",
  "@matomezu/question:Press a row to go back to its question": "Appuyez sur une ligne pour revenir à sa question",
  "@matomezu/question:Answer": "Réponse",
  "@matomezu/question:Edit": "Modifier",
  "@matomezu/question:From “{page}”": "Depuis « {page} »",
  "@matomezu/question:Open the original page": "Ouvrir la page d'origine",
  "@matomezu/question:The original page is gone": "La page d'origine a disparu",
  "@matomezu/question:More in": "Plus dans",
  "@matomezu/question:Take the tour": "Suivre la visite",
  "@matomezu/question:{count} spots": "{count} étapes",
  "@matomezu/question:The explanation page is gone": "La page d'explication a disparu",
  "@matomezu/question:Right-click: question": "Clic droit : question",
} as const satisfies Partial<Record<MessageKey, string>>
