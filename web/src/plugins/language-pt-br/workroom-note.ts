// workroom-note の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "Cadernos das salas de trabalho",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "Notas que cada sala de trabalho guarda entre sessões: o que está acontecendo e como trabalhar aqui",
  "@matomezu/workroom-note:Workroom note page": "Nota da sala de trabalho",
  "@matomezu/workroom-note:Workroom note": "Nota da sala de trabalho",
  "@matomezu/workroom-note:Operations note": "Nota de operações",
  "@matomezu/workroom-note:Administrator's note": "Nota do administrador",
  "@matomezu/workroom-note:Workroom note line": "Linha de uma nota da sala de trabalho ou de operações",
  "@matomezu/workroom-note:Workroom note lines": "Linhas das notas da sala de trabalho",
  "@matomezu/workroom-note:Workroom note writers": "Quem escreve a nota da sala de trabalho",
  "@matomezu/workroom-note:Project administrator's note": "Nota do administrador do projeto",
  "@matomezu/workroom-note:characters": "caracteres",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "O máximo de caracteres que uma IA pode escrever na nota da sala de trabalho dela",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "O máximo de caracteres que uma IA pode escrever na nota de operações dela",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "O máximo de caracteres que a IA do administrador pode escrever na nota do administrador",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "O máximo de caracteres que a IA de um administrador de projeto pode escrever na nota dela",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} caracteres",
  "@matomezu/workroom-note:Today": "Hoje",
  "@matomezu/workroom-note:{days} days ago": "{days} dias atrás",
  "@matomezu/workroom-note:1 day ago": "1 dia atrás",
  "@matomezu/workroom-note:No lines yet": "Ainda não há linhas",
  "@matomezu/workroom-note:Add a line": "Adicionar uma linha",
  "@matomezu/workroom-note:Edit line": "Editar linha",
  "@matomezu/workroom-note:Remove line": "Remover linha",
  "@matomezu/workroom-note:Text": "Texto",
  "@matomezu/workroom-note:Note": "Nota",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "Acima do limite de {note} ({limit} caracteres) em {over}",
  "@matomezu/workroom-note:Cancel": "Cancelar",
  "@matomezu/workroom-note:Save": "Salvar",
  "@matomezu/workroom-note:Could not write the line": "Não foi possível gravar a linha",
  "@matomezu/workroom-note:add workroom note line":
    "Adicionar uma linha a uma nota da sala de trabalho ou de operações",
  "@matomezu/workroom-note:update workroom note line":
    "Atualizar uma linha de uma nota da sala de trabalho ou de operações",
  "@matomezu/workroom-note:remove workroom note line":
    "Remover uma linha de uma nota da sala de trabalho ou de operações",
} as const satisfies Partial<Record<MessageKey, string>>
