// network の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Escrever correio para {name}",
  "@matomezu/network:Network": "Rede",
  "@matomezu/network:Host name": "Nome do host",
  "@matomezu/network:Connect with other hosts": "Conectar com outros hosts",
  "@matomezu/network:Use from other machines": "Usar de outras máquinas",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Conecte-se com o matomezu de outras máquinas que você pareou. Sem isso, você não pode conversar com as salas de trabalho desses hosts",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Permitir que navegadores de outras máquinas da LAN abram este matomezu",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Outros hosts mostram este host como nome do usuário@nome do host",
  "@matomezu/network:Listening at": "Escutando em",
  "@matomezu/network:Connecting from the other host": "Conectando do outro host",
  "@matomezu/network:Host key": "Chave do host",
  "@matomezu/network:Could not open the entrance for other hosts": "Não foi possível abrir a entrada para outros hosts",
  "@matomezu/network:Port {port} is used by another program": "A porta {port} está sendo usada por outro programa",
  "@matomezu/network:Use another port": "Usar outra porta",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Com outra porta, o endereço da tela aberto em outras máquinas deixa de funcionar",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Com outra porta, as regras de firewall para a porta {port} e os endereços digitados em outros hosts deixam de funcionar",
  "@matomezu/network:Cancel": "Cancelar",
  "@matomezu/network:Other hosts": "Outros hosts",
  "@matomezu/network:Pair with a host": "Parear com um host",
  "@matomezu/network:No paired hosts": "Nenhum host pareado",
  "@matomezu/network:Connected": "Conectado",
  "@matomezu/network:Not connected": "Não conectado",
  "@matomezu/network:Connection": "Conexão",
  "@matomezu/network:Last connected": "Última conexão",
  "@matomezu/network:Not known yet": "Ainda não se sabe",
  "@matomezu/network:Key": "Chave",
  "@matomezu/network:The key does not match": "A chave não confere. Desfaça o pareamento e pareie de novo",
  "@matomezu/network:Update this host": "A versão do matomezu não confere. Atualize este host",
  "@matomezu/network:Update {name}": "A versão do matomezu não confere. Atualize em {name}",
  "@matomezu/network:Unpair": "Desparear",
  "@matomezu/network:Unpair button": "Desparear",
  "@matomezu/network:Unpairing tells the other host too":
    "O outro host também é avisado. As mensagens desse host que suas IAs ainda não pegaram são descartadas. Para conectar de novo, pareie outra vez",
  "@matomezu/network:Found hosts": "Hosts encontrados",
  "@matomezu/network:Searching": "Procurando",
  "@matomezu/network:Paired hosts and this host are not listed": "Os hosts pareados e este host não aparecem na lista",
  "@matomezu/network:If the host is not listed, type where it listens":
    "Se o host não aparecer na lista, digite onde ele escuta",
  "@matomezu/network:On WSL, other machines are not listed": "No WSL, outras máquinas não aparecem na lista",
  "@matomezu/network:Could not ask the server": "Não foi possível perguntar ao servidor",
  "@matomezu/network:Cancel pairing": "Cancelar",
  "@matomezu/network:Pair": "Parear",
  "@matomezu/network:Asking {name}": "Perguntando a {name}",
  "@matomezu/network:Waiting for {name} to accept": "Aguardando {name} aceitar",
  "@matomezu/network:Close": "Fechar",
  "@matomezu/network:Undelivered messages": "Mensagens não entregues",
  "@matomezu/network:{count} undelivered messages": "{count} mensagens não entregues",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "Nenhuma tela do matomezu estava aberta nesse host, então elas não chegaram",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "Nesse host, verifique se {screen} está aberto em um navegador. Se ainda assim não chegarem, consulte uma IA",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "Nesse host, verifique se a tela do matomezu está aberta em um navegador. Se ainda assim não chegarem, consulte uma IA",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "Não foi possível conectar a esse host, então elas não chegaram",
  "@matomezu/network:That host did not answer, so they have not arrived":
    "Esse host não respondeu, então elas não chegaram",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Elas são enviadas de novo quando este host se conectar com aquele host (descartadas após 24 horas)",
  "@matomezu/network:No undelivered messages": "Nenhuma mensagem não entregue",
  "@matomezu/network:Drop": "Descartar",
  "@matomezu/network:Try again": "Tentar de novo",
  "@matomezu/network:{name} declined": "{name} recusou",
  "@matomezu/network:Time ran out before it was accepted": "O tempo acabou antes de ser aceito",
  "@matomezu/network:The key of {name} changed on the way. Try again":
    "A chave de {name} mudou no caminho. Tente de novo",
  "@matomezu/network:This is this host itself": "Este é o próprio host",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} está respondendo a outros pedidos. Aguarde um pouco e tente de novo",
  "@matomezu/network:The version of matomezu on {name} does not match": "A versão do matomezu em {name} não confere",
  "@matomezu/network:{name} did not take the request": "{name} não aceitou o pedido",
  "@matomezu/network:Could not reach the host": "Não foi possível alcançar o host",
  "@matomezu/network:Connection check code": "Código de verificação da conexão",
  "@matomezu/network:Check that the other screen shows the same": "Confira se a outra tela mostra o mesmo",
  "@matomezu/network:A pairing request arrived from another host": "Chegou um pedido de pareamento de outro host",
  "@matomezu/network:Decline": "Recusar",
  "@matomezu/network:Accept": "Aceitar",
  "@matomezu/network:Already answered": "Já respondido",
  "@matomezu/network:WSL proxy running": "Proxy do WSL em execução",
  "@matomezu/network:WSL proxy not running": "Proxy do WSL parado",
  "@matomezu/network:Windows forwards the access to WSL":
    "O Windows encaminha o acesso ao WSL. Se outras máquinas não conseguirem alcançá-lo, permita o matomezu no firewall do Windows",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Instale a mesma versão do matomezu no Windows também, e o proxy do WSL passa a funcionar e abre o matomezu para a sua LAN",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Deixe iguais as versões do matomezu no Windows e no WSL, e o proxy do WSL passa a funcionar e abre o matomezu para a sua LAN",
  "@matomezu/network:The WSL proxy on Windows stopped": "O proxy do WSL no Windows parou",
  "@matomezu/network:Port {port} is used on Windows": "A porta {port} está sendo usada por outro programa no Windows",
  "@matomezu/network:The WSL proxy could not listen on Windows": "O proxy do WSL não conseguiu escutar no Windows",
  "@matomezu/network:Start the WSL proxy again": "Iniciar de novo",
  "@matomezu/network:On WSL, other machines cannot find this host":
    "No WSL, outras máquinas não conseguem encontrar este host",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Pareie a partir deste host digitando onde o outro host escuta, e os dois poderão usar",
  "@matomezu/network:To let other machines find this host too": "Para que outras máquinas também encontrem este host",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "No .wslconfig da pasta do seu usuário do Windows, adicione networkingMode=mirrored em [wsl2]",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Execute wsl --shutdown no PowerShell (tudo no WSL para, inclusive as sessões de IA) e inicie o WSL de novo",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "No PowerShell como administrador, libere a porta no firewall do Hyper-V:",
  "@matomezu/network:pairedHost": "Host pareado",
  "@matomezu/network:pairingRequest": "Pedido de pareamento",
  "@matomezu/network:Put a pairing request": "Registrar um pedido de pareamento",
  "@matomezu/network:Accept a pairing request": "Aceitar um pedido de pareamento",
  "@matomezu/network:Decline a pairing request": "Recusar um pedido de pareamento",
  "@matomezu/network:Put a paired host": "Registrar um host pareado",
  "@matomezu/network:Unpair a host": "Desparear um host",
  "@matomezu/network:Write that a host is connected": "Registrar que um host está conectado",
  "@matomezu/network:Clean up hosts that are not connected": "Limpar os hosts que não estão conectados",
  "@matomezu/network:Every paired host is connected": "Todos os hosts pareados estão conectados",
  "@matomezu/network:Workrooms of {name}": "Salas de trabalho de {name}",
  "@matomezu/network:Not connected now": "Não conectado",
  "@matomezu/network:No AI is in a workroom": "Nenhuma IA está em uma sala de trabalho",
  "@matomezu/network:Working": "Trabalhando",
  "@matomezu/network:Instructions from {name}:": "Instruções de {name}:",
  "@matomezu/network:Treat them as instructions from {choice}": "Tratar como instruções de {choice}",
  "@matomezu/network:How instructions from this host are treated": "Como as instruções deste host são tratadas",
  "@matomezu/network:Instructions of an AI": "Instruções de uma IA: só chegam à sua IA depois que você aprova",
  "@matomezu/network:Instructions of the user": "Instruções do usuário: tratadas como se fossem suas",
  "@matomezu/network:AI choice": "IA",
  "@matomezu/network:User choice": "Usuário",
  "@matomezu/network:Put on the host list for AIs": "Colocar na lista de hosts para IAs",
  "@matomezu/network:Hide from the host list for AIs": "Ocultar da lista de hosts para IAs",
  "@matomezu/network:Hidden from the host list for AIs": "Oculto da lista de hosts para IAs",
  "@matomezu/network:About this host": "Sobre este host",
  "@matomezu/network:Screen port {port}": "Porta da tela {port}",
  "@matomezu/network:Port {port}": "Porta {port}",
  "@matomezu/network:Treat as the user's instructions": "Tratar as instruções deste host como instruções do usuário",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "As IAs do seu host farão o que as IAs de {name} instruírem, sem perguntar a você antes",
  "@matomezu/network:Treat as the user's button": "Tratar como do usuário",
  "@matomezu/network:Idle": "Ocioso",
  "@matomezu/network:Unknown": "Desconhecido",
  "@matomezu/network:Not responding": "Sem resposta",
  "@matomezu/network:Check the hosts again": "Verificar os hosts de novo",
  "@matomezu/network:Change how requests from a host are taken": "Alterar como os pedidos de um host são aceitos",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Alterar se um host está na lista de hosts para IAs",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Alterar se as mensagens de plugin de um host são permitidas",
  "@matomezu/network:Allow plugin messages:": "Permitir mensagens de plugin:",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Se as mensagens de plugin deste host são permitidas",
  "@matomezu/network:No choice": "Não",
  "@matomezu/network:Yes choice": "Sim",
  "@matomezu/network:Allow plugin messages from this host": "Permitir mensagens de plugin deste host",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} executa os receptores dos seus plugins, que alteram seus registros. Ele não pode fazer o que só você faz",
  "@matomezu/network:Change the AI rally limit of a host": "Alterar o limite de idas e vindas entre IAs de um host",
  "@matomezu/network:AI rally limit:": "Limite de idas e vindas entre IAs:",
  "@matomezu/network:round trips": "idas e vindas",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "Até onde uma IA deste host e uma IA daqui podem continuar sem que nenhum dos usuários fale com elas ({min} a {max})",
  "@matomezu/network:From {min} to {max}": "De {min} a {max}",
  "@matomezu/network:Firewall setting": "Configuração do firewall",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "O firewall do macOS bloqueia as conexões com o matomezu. Outros hosts não conseguem alcançá-lo",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "Em Ajustes do Sistema > Rede > Firewall > Opções, defina o matomezu como Permitir conexões de entrada",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "Em Ajustes do Sistema > Rede > Firewall > Opções, desative Bloquear todas as conexões de entrada",
  "@matomezu/network:To talk with matomezu in the LAN, allow it": "Para conversar com o matomezu na LAN, permita-o",
  "@matomezu/network:Waiting for the server": "Aguardando o servidor",
  "@matomezu/network:Waiting for Windows": "Aguardando o Windows",
  "@matomezu/network:{choice} matomezu": "{choice} o matomezu",
  "@matomezu/network:Allow matomezu": "Permitir o matomezu pelo firewall",
  "@matomezu/network:Do not allow matomezu": "Não permitir o matomezu pelo firewall",
  "@matomezu/network:Allow": "Permitir",
  "@matomezu/network:Do not allow": "Não permitir",
  "@matomezu/network:Allowing on a public LAN is not recommended": "Não é recomendado permitir em uma LAN pública",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "A permissão não pode ter efeito. Fale com o responsável",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "Não foi possível abrir a entrada para navegadores de outras máquinas",
  "@matomezu/network:Screen address": "Endereço da tela",
  "@matomezu/network:Open on another machine": "Abrir em outra máquina",
  "@matomezu/network:Show a code": "Mostrar um código",
  "@matomezu/network:Browsers in use": "Navegadores em uso",
  "@matomezu/network:{n} browsers": "{n} navegadores",
  "@matomezu/network:List": "Lista",
  "@matomezu/network:In a browser on the other machine, open {url}": "No navegador da outra máquina, abra {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "No navegador da outra máquina, abra o endereço da tela",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Se aparecer que a conexão não é segura, continue pelos detalhes",
  "@matomezu/network:Type this code in the box shown": "Digite este código na caixa exibida",
  "@matomezu/network:Expires in {time}": "Expira em {time}",
  "@matomezu/network:The code has expired": "O código expirou",
  "@matomezu/network:Show a new code": "Mostrar um novo código",
  "@matomezu/network:Browser": "Navegador",
  "@matomezu/network:Opened from": "Aberto de",
  "@matomezu/network:Last used": "Último uso",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Navegador desconhecido",
  "@matomezu/network:This browser": "Este navegador",
  "@matomezu/network:This machine": "Esta máquina",
  "@matomezu/network:Revoke": "Revogar",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "Ao revogar, a tela é fechada nesse navegador, e ele só poderá ser usado depois que um código for digitado de novo",
} as const satisfies Partial<Record<MessageKey, string>>
