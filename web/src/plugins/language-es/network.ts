// network の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Escribir un correo a {name}",
  "@matomezu/network:Network": "Red",
  "@matomezu/network:Host name": "Nombre del host",
  "@matomezu/network:Connect with other hosts": "Conectar con otros hosts",
  "@matomezu/network:Use from other machines": "Usar desde otros equipos",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Conecte con el matomezu de otros equipos con los que haya emparejado. Sin esto, no podrá hablar con las salas de trabajo de esos hosts",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Permitir que los navegadores de otros equipos de la LAN abran este matomezu",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Los demás hosts muestran este host como nombre de usuario@nombre del host",
  "@matomezu/network:Listening at": "Escuchando en",
  "@matomezu/network:Connecting from the other host": "Conectando desde el otro host",
  "@matomezu/network:Host key": "Clave del host",
  "@matomezu/network:Could not open the entrance for other hosts": "No se pudo abrir la entrada para otros hosts",
  "@matomezu/network:Port {port} is used by another program": "Otro programa usa el puerto {port}",
  "@matomezu/network:Use another port": "Usar otro puerto",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Con otro puerto, la dirección de pantalla abierta en otros equipos deja de funcionar",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Con otro puerto, las reglas del firewall para el puerto {port} y las direcciones escritas en otros hosts dejan de funcionar",
  "@matomezu/network:Cancel": "Cancelar",
  "@matomezu/network:Other hosts": "Otros hosts",
  "@matomezu/network:Pair with a host": "Emparejar con un host",
  "@matomezu/network:No paired hosts": "No hay hosts emparejados",
  "@matomezu/network:Connected": "Conectado",
  "@matomezu/network:Not connected": "No conectado",
  "@matomezu/network:Connection": "Conexión",
  "@matomezu/network:Last connected": "Última conexión",
  "@matomezu/network:Not known yet": "Aún no se sabe",
  "@matomezu/network:Key": "Clave",
  "@matomezu/network:The key does not match": "La clave no coincide. Desempareje y vuelva a emparejar",
  "@matomezu/network:Update this host": "La versión de matomezu no coincide. Actualice este host",
  "@matomezu/network:Update {name}": "La versión de matomezu no coincide. Actualícela en {name}",
  "@matomezu/network:Unpair": "Desemparejar",
  "@matomezu/network:Unpair button": "Desemparejar",
  "@matomezu/network:Unpairing tells the other host too":
    "También se avisa al otro host. Los mensajes de ese host que sus IA aún no han recibido se descartan. Para conectar de nuevo, vuelva a emparejar",
  "@matomezu/network:Found hosts": "Hosts encontrados",
  "@matomezu/network:Searching": "Buscando",
  "@matomezu/network:Paired hosts and this host are not listed":
    "Los hosts emparejados y este host no aparecen en la lista",
  "@matomezu/network:If the host is not listed, type where it listens": "Si el host no aparece, escriba dónde escucha",
  "@matomezu/network:On WSL, other machines are not listed": "En WSL, los demás equipos no aparecen en la lista",
  "@matomezu/network:Could not ask the server": "No se pudo consultar al servidor",
  "@matomezu/network:Cancel pairing": "Cancelar",
  "@matomezu/network:Pair": "Emparejar",
  "@matomezu/network:Asking {name}": "Consultando a {name}",
  "@matomezu/network:Waiting for {name} to accept": "Esperando que {name} acepte",
  "@matomezu/network:Close": "Cerrar",
  "@matomezu/network:Undelivered messages": "Mensajes sin entregar",
  "@matomezu/network:{count} undelivered messages": "{count} mensajes sin entregar",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "No había ninguna pantalla de matomezu abierta en ese host, así que no han llegado",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "En ese host, comprueba que {screen} está abierto en un navegador. Si aun así no llegan, consulta a una IA",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "En ese host, comprueba que la pantalla de matomezu está abierta en un navegador. Si aun así no llegan, consulta a una IA",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "No se pudo conectar con ese host, así que no han llegado",
  "@matomezu/network:That host did not answer, so they have not arrived":
    "Ese host no respondió, así que no han llegado",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Se vuelven a enviar cuando este host se conecte con ese host (se descartan después de 24 horas)",
  "@matomezu/network:No undelivered messages": "No hay mensajes sin entregar",
  "@matomezu/network:Drop": "Descartar",
  "@matomezu/network:Try again": "Reintentar",
  "@matomezu/network:{name} declined": "{name} rechazó",
  "@matomezu/network:Time ran out before it was accepted": "Se acabó el tiempo antes de que se aceptara",
  "@matomezu/network:The key of {name} changed on the way. Try again":
    "La clave de {name} cambió en el camino. Vuelva a intentarlo",
  "@matomezu/network:This is this host itself": "Este es el propio host",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} está respondiendo otras solicitudes. Espere un poco y vuelva a intentarlo",
  "@matomezu/network:The version of matomezu on {name} does not match": "La versión de matomezu en {name} no coincide",
  "@matomezu/network:{name} did not take the request": "{name} no recibió la solicitud",
  "@matomezu/network:Could not reach the host": "No se pudo llegar al host",
  "@matomezu/network:Connection check code": "Código de verificación de la conexión",
  "@matomezu/network:Check that the other screen shows the same": "Compruebe que la otra pantalla muestre el mismo",
  "@matomezu/network:A pairing request arrived from another host": "Llegó una solicitud de emparejamiento de otro host",
  "@matomezu/network:Decline": "Rechazar",
  "@matomezu/network:Accept": "Aceptar",
  "@matomezu/network:Already answered": "Ya respondida",
  "@matomezu/network:WSL proxy running": "Proxy de WSL en ejecución",
  "@matomezu/network:WSL proxy not running": "Proxy de WSL detenido",
  "@matomezu/network:Windows forwards the access to WSL":
    "Windows reenvía el acceso a WSL. Si otros equipos no pueden llegar, permita matomezu en el firewall de Windows",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Instale la misma versión de matomezu también en Windows, y el proxy de WSL se ejecuta y abre matomezu a su LAN",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Deje iguales las versiones de matomezu en Windows y WSL, y el proxy de WSL se ejecuta y abre matomezu a su LAN",
  "@matomezu/network:The WSL proxy on Windows stopped": "Se detuvo el proxy de WSL en Windows",
  "@matomezu/network:Port {port} is used on Windows": "Otro programa usa el puerto {port} en Windows",
  "@matomezu/network:The WSL proxy could not listen on Windows": "El proxy de WSL no pudo escuchar en Windows",
  "@matomezu/network:Start the WSL proxy again": "Volver a iniciar",
  "@matomezu/network:On WSL, other machines cannot find this host": "En WSL, los demás equipos no encuentran este host",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Empareje desde este host escribiendo dónde escucha el otro host, y ambos podrán usarlo",
  "@matomezu/network:To let other machines find this host too": "Para que otros equipos también encuentren este host",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "En .wslconfig, en su carpeta de usuario de Windows, agregue networkingMode=mirrored bajo [wsl2]",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Ejecute wsl --shutdown en PowerShell (todo en WSL se detiene, también las sesiones de IA) y luego inicie WSL de nuevo",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "En PowerShell como administrador, deje pasar el puerto por el firewall de Hyper-V:",
  "@matomezu/network:pairedHost": "Host emparejado",
  "@matomezu/network:pairingRequest": "Solicitud de emparejamiento",
  "@matomezu/network:Put a pairing request": "Poner una solicitud de emparejamiento",
  "@matomezu/network:Accept a pairing request": "Aceptar una solicitud de emparejamiento",
  "@matomezu/network:Decline a pairing request": "Rechazar una solicitud de emparejamiento",
  "@matomezu/network:Put a paired host": "Poner un host emparejado",
  "@matomezu/network:Unpair a host": "Desemparejar un host",
  "@matomezu/network:Write that a host is connected": "Anotar que un host está conectado",
  "@matomezu/network:Clean up hosts that are not connected": "Limpiar los hosts que no están conectados",
  "@matomezu/network:Every paired host is connected": "Todos los hosts emparejados están conectados",
  "@matomezu/network:Workrooms of {name}": "Salas de trabajo de {name}",
  "@matomezu/network:Not connected now": "No conectado",
  "@matomezu/network:No AI is in a workroom": "Ninguna IA está en una sala de trabajo",
  "@matomezu/network:Working": "Trabajando",
  "@matomezu/network:Instructions from {name}:": "Instrucciones de {name}:",
  "@matomezu/network:Treat them as instructions from {choice}": "Tratarlas como instrucciones de {choice}",
  "@matomezu/network:How instructions from this host are treated": "Cómo se tratan las instrucciones de este host",
  "@matomezu/network:Instructions of an AI": "Instrucciones de una IA: no llegan a su IA hasta que usted las aprueba",
  "@matomezu/network:Instructions of the user": "Instrucciones del usuario: se tratan como las suyas",
  "@matomezu/network:AI choice": "IA",
  "@matomezu/network:User choice": "Usuario",
  "@matomezu/network:Put on the host list for AIs": "Poner en la lista de hosts para IA",
  "@matomezu/network:Hide from the host list for AIs": "Ocultar de la lista de hosts para IA",
  "@matomezu/network:Hidden from the host list for AIs": "Oculto de la lista de hosts para IA",
  "@matomezu/network:About this host": "Acerca de este host",
  "@matomezu/network:Screen port {port}": "Puerto de pantalla {port}",
  "@matomezu/network:Port {port}": "Puerto {port}",
  "@matomezu/network:Treat as the user's instructions": "Tratar las instrucciones de este host como del usuario",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "Las IA de su host harán lo que indiquen las IA de {name}, sin preguntarle antes",
  "@matomezu/network:Treat as the user's button": "Tratar como del usuario",
  "@matomezu/network:Idle": "Inactivo",
  "@matomezu/network:Unknown": "Desconocido",
  "@matomezu/network:Not responding": "Sin respuesta",
  "@matomezu/network:Check the hosts again": "Volver a comprobar los hosts",
  "@matomezu/network:Change how requests from a host are taken": "Cambiar cómo se reciben las solicitudes de un host",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Cambiar si un host está en la lista de hosts para IA",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Cambiar si se permiten los mensajes de plugin de un host",
  "@matomezu/network:Allow plugin messages:": "Permitir mensajes de plugin:",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Si se permiten los mensajes de plugin de este host",
  "@matomezu/network:No choice": "No",
  "@matomezu/network:Yes choice": "Sí",
  "@matomezu/network:Allow plugin messages from this host": "Permitir mensajes de plugin de este host",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} ejecuta los receptores de sus plugins, que cambian sus registros. No puede hacer lo que solo usted hace",
  "@matomezu/network:Change the AI rally limit of a host": "Cambiar el límite de intercambios entre IA de un host",
  "@matomezu/network:AI rally limit:": "Límite de intercambios entre IA:",
  "@matomezu/network:round trips": "idas y vueltas",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "Hasta dónde pueden seguir una IA de este host y una IA de aquí sin que ningún usuario les hable ({min} a {max})",
  "@matomezu/network:From {min} to {max}": "De {min} a {max}",
  "@matomezu/network:Firewall setting": "Configuración del firewall",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "El firewall de macOS bloquea las conexiones a matomezu. Otros hosts no pueden llegar",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "En Ajustes del Sistema > Red > Firewall > Opciones, configure matomezu en Permitir conexiones entrantes",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "En Ajustes del Sistema > Red > Firewall > Opciones, desactive Bloquear todas las conexiones entrantes",
  "@matomezu/network:To talk with matomezu in the LAN, allow it": "Para hablar con matomezu en la LAN, permítalo",
  "@matomezu/network:Waiting for the server": "Esperando al servidor",
  "@matomezu/network:Waiting for Windows": "Esperando a Windows",
  "@matomezu/network:{choice} matomezu": "{choice} matomezu",
  "@matomezu/network:Allow matomezu": "Permitir matomezu en el firewall",
  "@matomezu/network:Do not allow matomezu": "No permitir matomezu en el firewall",
  "@matomezu/network:Allow": "Permitir",
  "@matomezu/network:Do not allow": "No permitir",
  "@matomezu/network:Allowing on a public LAN is not recommended": "No se recomienda permitir en una LAN pública",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "El permiso no puede surtir efecto. Consulte a la persona a cargo",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "No se pudo abrir la entrada para los navegadores de otros equipos",
  "@matomezu/network:Screen address": "Dirección de la pantalla",
  "@matomezu/network:Open on another machine": "Abrir en otro equipo",
  "@matomezu/network:Show a code": "Mostrar un código",
  "@matomezu/network:Browsers in use": "Navegadores en uso",
  "@matomezu/network:{n} browsers": "{n} navegadores",
  "@matomezu/network:List": "Lista",
  "@matomezu/network:In a browser on the other machine, open {url}": "En un navegador del otro equipo, abra {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "En un navegador del otro equipo, abra la dirección de la pantalla",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Si dice que la conexión no es segura, continúe desde los detalles",
  "@matomezu/network:Type this code in the box shown": "Escriba este código en el cuadro que aparece",
  "@matomezu/network:Expires in {time}": "Caduca en {time}",
  "@matomezu/network:The code has expired": "El código ha caducado",
  "@matomezu/network:Show a new code": "Mostrar un código nuevo",
  "@matomezu/network:Browser": "Navegador",
  "@matomezu/network:Opened from": "Abierto desde",
  "@matomezu/network:Last used": "Último uso",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Navegador desconocido",
  "@matomezu/network:This browser": "Este navegador",
  "@matomezu/network:This machine": "Este equipo",
  "@matomezu/network:Revoke": "Revocar",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "Al revocar, se cierra la pantalla en ese navegador y no se podrá usar hasta que se escriba un código de nuevo",
} as const satisfies Partial<Record<MessageKey, string>>
