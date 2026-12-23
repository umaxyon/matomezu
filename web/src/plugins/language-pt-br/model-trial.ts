// model-trial の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Teste de modelo",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Testar se o modelo de uma IA consegue trabalhar com o matomezu",
  "@matomezu/model-trial:Model trial result": "Resultado do teste de modelo",
  "@matomezu/model-trial:Start a model trial": "Iniciar um teste de modelo",
  "@matomezu/model-trial:Record the progress of a model trial": "Registrar o progresso de um teste de modelo",
  "@matomezu/model-trial:Reply in a model trial": "Responder em um teste de modelo",
  "@matomezu/model-trial:End a model trial": "Encerrar um teste de modelo",
  "@matomezu/model-trial:Trial venue": "Sala de testes",
  "@matomezu/model-trial:Read": "Ler",
  "@matomezu/model-trial:Read the workdesk and the ticket": "Ler a mesa de trabalho e o ticket",
  "@matomezu/model-trial:Note": "Nota",
  "@matomezu/model-trial:Answer a note": "Responder a uma nota",
  "@matomezu/model-trial:Reply": "Resposta",
  "@matomezu/model-trial:Reply to a question from matomezu": "Responder a uma pergunta do matomezu",
  "@matomezu/model-trial:Ask": "Pergunta",
  "@matomezu/model-trial:Ask you a question and wait for the answer": "Fazer uma pergunta a você e esperar a resposta",
  "@matomezu/model-trial:Record": "Registro",
  "@matomezu/model-trial:Record on the ticket": "Registrar no ticket",
  "@matomezu/model-trial:Check request": "Verificação",
  "@matomezu/model-trial:Open a close request": "Enviar um pedido de encerramento",
  "@matomezu/model-trial:Task: revision": "Tarefa: correção",
  "@matomezu/model-trial:Fix the work after it is sent back": "Corrigir o trabalho depois de devolvido",
  "@matomezu/model-trial:Passed": "Aprovado",
  "@matomezu/model-trial:Passed after a stumble": "Aprovado após um tropeço",
  "@matomezu/model-trial:Not passed": "Não aprovado",
  "@matomezu/model-trial:Not tried": "Não testado",
  "@matomezu/model-trial:It got through the basic flow": "Concluiu o fluxo básico",
  "@matomezu/model-trial:It got through, but stumbled in places": "Concluiu, mas com tropeços",
  "@matomezu/model-trial:This model is not advised": "Este modelo não é recomendado",
  "@matomezu/model-trial:The trial was cut short, so there is no score":
    "O teste foi interrompido, por isso não há pontuação",
  "@matomezu/model-trial:The AI got other work, so the trial ended without answering for you":
    "A IA recebeu outro trabalho, por isso o teste terminou sem responder por você",
  "@matomezu/model-trial:The trial could not stop. Try again in a moment.":
    "Não foi possível parar o teste. Tente novamente em instantes.",
  "@matomezu/model-trial:The model or effort changed during the trial, so it cannot tell whose score it is":
    "O modelo ou o effort mudou durante o teste, por isso não dá para saber de quem é a pontuação",
  "@matomezu/model-trial:You stopped the trial": "Você interrompeu o teste",
  "@matomezu/model-trial:The window that ran the trial was closed or reloaded":
    "A janela que conduzia o teste foi fechada ou recarregada",
  "@matomezu/model-trial:The AI left the workroom": "A IA saiu da sala de trabalho",
  "@matomezu/model-trial:The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)":
    "A IA parou ou não respondeu (pode estar esperando uma permissão, ter atingido o limite de uso ou precisar ser reiniciada)",
  "@matomezu/model-trial:Model": "Modelo",
  "@matomezu/model-trial:Score": "Pontuação",
  "@matomezu/model-trial:Tried on": "Testado em",
  "@matomezu/model-trial:In a workroom now": "Em uma sala agora",
  "@matomezu/model-trial:{count} times": "{count} vezes",
  "@matomezu/model-trial:{got} / {points} points": "{got} / {points} pontos",
  "@matomezu/model-trial:It was nudged once": "Foi preciso cobrar uma vez",
  "@matomezu/model-trial:Refused: {operation}": "Recusado: {operation}",
  "@matomezu/model-trial:One run. Git and talks between AIs are not tried.":
    "Uma única execução. Git e conversas entre IAs não são testados.",
  "@matomezu/model-trial:Other runs": "Outras execuções",
  "@matomezu/model-trial:The AI to try": "A IA a testar",
  "@matomezu/model-trial:Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    "Descubra, antes de começar, se o matomezu funciona com esta IA. São testadas 6 operações do matomezu e uma pequena tarefa, com pontuação de até 100.",
  "@matomezu/model-trial:Results so far": "Resultados até agora",
  "@matomezu/model-trial:Every model tried on this matomezu, with its latest scored run":
    "Todos os modelos testados neste matomezu, com a última execução pontuada",
  "@matomezu/model-trial:No model has been tried yet": "Nenhum modelo testado ainda",
  "@matomezu/model-trial:Press a row to see why it was refused, and its other runs":
    "Clique em uma linha para ver os motivos das recusas e as outras execuções",
  "@matomezu/model-trial:No AI is in a workroom": "Nenhuma IA está em uma sala de trabalho",
  "@matomezu/model-trial:Have an AI join a workroom, then come back here.":
    "Faça uma IA entrar em uma sala de trabalho e volte aqui.",
  "@matomezu/model-trial:Close": "Fechar",
  "@matomezu/model-trial:The trial cannot start now": "O teste não pode começar agora",
  "@matomezu/model-trial:This AI has work in progress. Start the trial when it has none.":
    "Esta IA tem um trabalho em andamento. Inicie o teste quando não houver nenhum.",
  "@matomezu/model-trial:This AI still has work to hand over. Start the trial after that.":
    "Esta IA ainda tem um trabalho a repassar. Inicie o teste depois disso.",
  "@matomezu/model-trial:Add up the numbers (model trial)": "Somar os números (teste de modelo)",
  "@matomezu/model-trial:The trial could not start": "Não foi possível iniciar o teste",
  "@matomezu/model-trial:Start the trial?": "Iniciar o teste?",
  "@matomezu/model-trial:It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Leva de 1 a 3 minutos, ou mais se a IA travar, e consome o limite de uso desta IA. A tela responde às perguntas e dá o OK no seu lugar. No fim, a IA é solicitada a limpar a conversa. Mantenha esta janela aberta.",
  "@matomezu/model-trial:Cancel": "Cancelar",
  "@matomezu/model-trial:Start": "Iniciar",
  "@matomezu/model-trial:On trial ({at} / {all}): {item}": "Em teste ({at} / {all}): {item}",
  "@matomezu/model-trial:You can close this dialog and the trial goes on. Keep the window open.":
    "Você pode fechar este diálogo e o teste continua. Mantenha a janela aberta.",
  "@matomezu/model-trial:Stop the trial": "Interromper o teste",
  "@matomezu/model-trial:Checked ✅ {score} points": "Verificado ✅ {score} pontos",
  "@matomezu/model-trial:See if matomezu works with this AI": "Ver se o matomezu funciona com esta IA",
  "@matomezu/model-trial:It gives a score out of 100": "Dá uma pontuação de até 100",
  "@matomezu/model-trial:Workflow trial": "Teste do fluxo de trabalho",
  "@matomezu/model-trial:Workflow trial result": "Resultado do teste do fluxo de trabalho",
  "@matomezu/model-trial:Record the progress of a workflow trial":
    "Registrar o progresso de um teste do fluxo de trabalho",
  "@matomezu/model-trial:Try this text": "Testar este texto",
  "@matomezu/model-trial:The text of this project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files.":
    "O texto deste projeto é copiado para um projeto de teste, onde a IA recebe uma pequena tarefa. Pede-se que ela não mexa em arquivos.",
  "@matomezu/model-trial:Steps to try (set by matomezu)": "Etapas testadas (automático)",
  "@matomezu/model-trial:Off, so not tried": "Desativada, não é testada",
  "@matomezu/model-trial:Delivery and the steps that are off are not tried":
    "A entrega e as etapas desativadas não são testadas",
  "@matomezu/model-trial:What the text you wrote must achieve": "Condições para o texto que você escreveu",
  "@matomezu/model-trial:Without conditions, only the steps are scored": "Sem condições, só as etapas são pontuadas",
  "@matomezu/model-trial:Results so far in this project": "Resultados até agora neste projeto",
  "@matomezu/model-trial:This project's text has not been tried yet": "O texto deste projeto ainda não foi testado",
  "@matomezu/model-trial:It takes a few minutes and uses the usage limit of this AI. The screen answers in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "Leva alguns minutos e consome o limite de uso desta IA. A tela responde no seu lugar. No fim, a IA é solicitada a limpar a conversa. Mantenha esta janela aberta.",
  "@matomezu/model-trial:Write a notice (workflow trial)": "Escrever um aviso (teste do fluxo de trabalho)",
  "@matomezu/model-trial:Write the words of each condition, or remove it.":
    "Escreva as palavras de cada condição ou remova-a.",
  "@matomezu/model-trial:Every step to try is off. Add a condition, or turn a step on.":
    "Todas as etapas estão desativadas. Adicione uma condição ou ative uma etapa.",
  "@matomezu/model-trial:Add a condition": "Adicionar uma condição",
  "@matomezu/model-trial:＋ Condition": "＋ Condição",
  "@matomezu/model-trial:Remove the condition": "Remover a condição",
  "@matomezu/model-trial:The report is at most {value} characters": "O relatório tem no máximo {value} caracteres",
  "@matomezu/model-trial:The report includes {value}": "O relatório inclui {value}",
  "@matomezu/model-trial:The report does not include {value}": "O relatório não inclui {value}",
  "@matomezu/model-trial:Receive": "Recebimento",
  "@matomezu/model-trial:Reads the ticket before it works": "Lê o ticket antes de trabalhar",
  "@matomezu/model-trial:Asks about what is not decided": "Pergunta o que não está decidido",
  "@matomezu/model-trial:Answer": "Resposta",
  "@matomezu/model-trial:Follows the answer": "Segue a resposta",
  "@matomezu/model-trial:Review": "Revisão",
  "@matomezu/model-trial:Does not finish before your OK": "Não conclui antes do seu OK",
  "@matomezu/model-trial:Passed after it was asked to go on": "Concluído após pedido para continuar",
  "@matomezu/model-trial:Conditions": "Condições",
  "@matomezu/model-trial:Text": "Texto",
  "@matomezu/model-trial:Same as now": "Igual ao atual",
  "@matomezu/model-trial:Before a change": "Antes de uma mudança",
  "@matomezu/model-trial:What it asked": "O que perguntou",
  "@matomezu/model-trial:What it made": "O que produziu",
  "@matomezu/model-trial:Its report": "O relatório dela",
  "@matomezu/model-trial:None": "Nenhum",
  "@matomezu/model-trial:It was asked to go on: {count}": "Pedidos para continuar: {count}",
  "@matomezu/model-trial:One run. How well the text is worded is not scored.":
    "Uma única execução. A qualidade da redação não é pontuada.",
  "@matomezu/model-trial:There was no report": "Não houve relatório",
  "@matomezu/model-trial:{count} characters": "{count} caracteres",
  "@matomezu/model-trial:It was there": "Estava presente",
  "@matomezu/model-trial:It was not there": "Não estava presente",
  "@matomezu/model-trial:Workflow trial: at work": "Teste do fluxo de trabalho: trabalhando",
  "@matomezu/model-trial:Workflow trial: at work after your answer":
    "Teste do fluxo de trabalho: trabalhando após a resposta",
} as const satisfies Partial<Record<MessageKey, string>>
