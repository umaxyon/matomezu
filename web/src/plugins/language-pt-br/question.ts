// question の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_QUESTION = {
  "@matomezu/question:Question": "Pergunta",
  "@matomezu/question:Ask the user": "Perguntar ao usuário",
  "@matomezu/question:Not asked yet": "Ainda não perguntada",
  "@matomezu/question:Closed without answering": "Fechada sem resposta",
  "@matomezu/question:Withdrawn by the AI": "Retirada pela IA",
  "@matomezu/question:Pick one": "Escolher uma",
  "@matomezu/question:Pick any": "Escolher quantas quiser",
  "@matomezu/question:Recommended": "Recomendada",
  "@matomezu/question:Other answer or note": "Outra resposta ou nota",
  "@matomezu/question:Other answer, note or clipboard image": "Outra resposta, nota ou imagem da área de transferência",
  "@matomezu/question:Close without answering": "Fechar sem responder",
  "@matomezu/question:🐦 You asked the AI. You can answer when it answers":
    "🐦 Você perguntou à IA. Você poderá responder quando ela responder",
  "@matomezu/question:🐦 The AI read it. You can answer when it answers":
    "🐦 A IA leu. Você poderá responder quando ela responder",
  "@matomezu/question:🐦 You are talking with the AI in the console. You can answer when you are done":
    "🐦 Você está conversando com a IA no console. Você poderá responder quando terminar",
  "@matomezu/question:Stop asking": "Parar de perguntar",
  "@matomezu/question:Back to answering": "Voltar a responder",
  "@matomezu/question:(Pointed at this question)": "(Apontado para esta pergunta)",
  "@matomezu/question:⚠ A choice you picked is gone. Pick again":
    "⚠ Uma opção que você escolheu não existe mais. Escolha de novo",
  "@matomezu/question:⚠ Pick again": "⚠ Escolha de novo",
  "@matomezu/question:Back": "Voltar",
  "@matomezu/question:Next": "Próxima",
  "@matomezu/question:Check your answers": "Conferir suas respostas",
  "@matomezu/question:Not answered": "Sem resposta",
  "@matomezu/question:Submit": "Enviar",
  "@matomezu/question:A choice no longer asked": "Uma opção que não é mais oferecida",
  "@matomezu/question:“{text}”": '"{text}"',
  "@matomezu/question:{chosen} “{text}”": '{chosen} "{text}"',
  "@matomezu/question:Images: {count}": "Imagens: {count}",
  "@matomezu/question:, ": ", ",
  "@matomezu/question:Questions": "Perguntas",
  "@matomezu/question:Check": "Conferir",
  "@matomezu/question:Answers are kept as you go":
    "Suas respostas são guardadas conforme você avança. Você pode voltar e continuar depois",
  "@matomezu/question:Press a row to go back to its question": "Clique em uma linha para voltar à pergunta dela",
  "@matomezu/question:Answer": "Resposta",
  "@matomezu/question:Edit": "Editar",
  "@matomezu/question:From “{page}”": 'De "{page}"',
  "@matomezu/question:Open the original page": "Abrir a página original",
  "@matomezu/question:The original page is gone": "A página original não existe mais",
  "@matomezu/question:More in": "Mais em",
  "@matomezu/question:Take the tour": "Fazer o tour",
  "@matomezu/question:{count} spots": "{count} passos",
  "@matomezu/question:The explanation page is gone": "A página de explicação não existe mais",
  "@matomezu/question:Right-click: question": "Clique direito: pergunta",
} as const satisfies Partial<Record<MessageKey, string>>
