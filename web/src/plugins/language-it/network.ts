// network の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Scrivi posta a {name}",
  "@matomezu/network:Network": "Rete",
  "@matomezu/network:Host name": "Nome dell'host",
  "@matomezu/network:Connect with other hosts": "Connetti con altri host",
  "@matomezu/network:Use from other machines": "Usa da altre macchine",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Si connette con il matomezu di altre macchine abbinate. Senza, non si può parlare con le stanze di lavoro di quegli host",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Permetti ai browser di altre macchine nella LAN di aprire questo matomezu",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Gli altri host mostrano questo host come nome utente@nome host",
  "@matomezu/network:Listening at": "In ascolto su",
  "@matomezu/network:Connecting from the other host": "Connessione dall'altro host",
  "@matomezu/network:Host key": "Chiave dell'host",
  "@matomezu/network:Could not open the entrance for other hosts": "Impossibile aprire l'ingresso per gli altri host",
  "@matomezu/network:Port {port} is used by another program": "La porta {port} è usata da un altro programma",
  "@matomezu/network:Use another port": "Usa un'altra porta",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Con un'altra porta, l'indirizzo della schermata aperto su altre macchine smette di funzionare",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Con un'altra porta, le regole del firewall per la porta {port} e gli indirizzi digitati su altri host smettono di funzionare",
  "@matomezu/network:Cancel": "Annulla",
  "@matomezu/network:Other hosts": "Altri host",
  "@matomezu/network:Pair with a host": "Abbina un host",
  "@matomezu/network:No paired hosts": "Nessun host abbinato",
  "@matomezu/network:Connected": "Connesso",
  "@matomezu/network:Not connected": "Non connesso",
  "@matomezu/network:Connection": "Connessione",
  "@matomezu/network:Last connected": "Ultima connessione",
  "@matomezu/network:Not known yet": "Non ancora noto",
  "@matomezu/network:Key": "Chiave",
  "@matomezu/network:The key does not match": "La chiave non corrisponde. Disabbina e abbina di nuovo",
  "@matomezu/network:Update this host": "La versione di matomezu non corrisponde. Aggiorna questo host",
  "@matomezu/network:Update {name}": "La versione di matomezu non corrisponde. Aggiornala su {name}",
  "@matomezu/network:Unpair": "Disabbina",
  "@matomezu/network:Unpair button": "Disabbina",
  "@matomezu/network:Unpairing tells the other host too":
    "Viene avvisato anche l'altro host. I messaggi di quell'host che le tue IA non hanno ancora preso vengono scartati. Per riconnetterti, abbina di nuovo",
  "@matomezu/network:Found hosts": "Host trovati",
  "@matomezu/network:Searching": "Ricerca in corso",
  "@matomezu/network:Paired hosts and this host are not listed": "Gli host abbinati e questo host non sono elencati",
  "@matomezu/network:If the host is not listed, type where it listens":
    "Se l'host non è elencato, digita dove è in ascolto",
  "@matomezu/network:On WSL, other machines are not listed": "Su WSL le altre macchine non sono elencate",
  "@matomezu/network:Could not ask the server": "Impossibile chiedere al server",
  "@matomezu/network:Cancel pairing": "Annulla",
  "@matomezu/network:Pair": "Abbina",
  "@matomezu/network:Asking {name}": "Richiesta a {name}",
  "@matomezu/network:Waiting for {name} to accept": "In attesa che {name} accetti",
  "@matomezu/network:Close": "Chiudi",
  "@matomezu/network:Undelivered messages": "Messaggi non consegnati",
  "@matomezu/network:{count} undelivered messages": "Messaggi non consegnati: {count}",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "Su quell'host non era aperta una schermata di matomezu: non sono arrivati",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "Su quell'host, controlla di avere {screen} in un browser. Se ancora non arrivano, chiedi a un'IA",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "Su quell'host, controlla che la schermata di matomezu sia aperta in un browser. Se ancora non arrivano, chiedi a un'IA",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "Impossibile raggiungere quell'host: non sono arrivati",
  "@matomezu/network:That host did not answer, so they have not arrived":
    "Quell'host non ha risposto: non sono arrivati",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Vengono inviati di nuovo quando questo host si connette con quello (scartati dopo 24 ore)",
  "@matomezu/network:No undelivered messages": "Nessun messaggio non consegnato",
  "@matomezu/network:Drop": "Scarta",
  "@matomezu/network:Try again": "Riprova",
  "@matomezu/network:{name} declined": "{name} ha rifiutato",
  "@matomezu/network:Time ran out before it was accepted": "Tempo scaduto prima dell'accettazione",
  "@matomezu/network:The key of {name} changed on the way. Try again":
    "La chiave di {name} è cambiata nel frattempo. Riprova",
  "@matomezu/network:This is this host itself": "Questo è proprio questo host",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} sta rispondendo ad altre richieste. Attendi un po' e riprova",
  "@matomezu/network:The version of matomezu on {name} does not match":
    "La versione di matomezu su {name} non corrisponde",
  "@matomezu/network:{name} did not take the request": "{name} non ha preso la richiesta",
  "@matomezu/network:Could not reach the host": "Impossibile raggiungere l'host",
  "@matomezu/network:Connection check code": "Codice di verifica della connessione",
  "@matomezu/network:Check that the other screen shows the same": "Controlla che l'altra schermata mostri lo stesso",
  "@matomezu/network:A pairing request arrived from another host":
    "È arrivata una richiesta di abbinamento da un altro host",
  "@matomezu/network:Decline": "Rifiuta",
  "@matomezu/network:Accept": "Accetta",
  "@matomezu/network:Already answered": "Già risposto",
  "@matomezu/network:WSL proxy running": "Proxy WSL attivo",
  "@matomezu/network:WSL proxy not running": "Proxy WSL non attivo",
  "@matomezu/network:Windows forwards the access to WSL":
    "Windows inoltra l'accesso a WSL. Se le altre macchine non lo raggiungono, consenti matomezu nel firewall di Windows",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Installa la stessa versione di matomezu anche su Windows: il proxy WSL si avvia e apre matomezu alla tua LAN",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Usa la stessa versione di matomezu su Windows e WSL: il proxy WSL si avvia e apre matomezu alla tua LAN",
  "@matomezu/network:The WSL proxy on Windows stopped": "Il proxy WSL su Windows si è fermato",
  "@matomezu/network:Port {port} is used on Windows": "La porta {port} è usata da un altro programma su Windows",
  "@matomezu/network:The WSL proxy could not listen on Windows":
    "Il proxy WSL non ha potuto mettersi in ascolto su Windows",
  "@matomezu/network:Start the WSL proxy again": "Riavvia",
  "@matomezu/network:On WSL, other machines cannot find this host":
    "Su WSL le altre macchine non possono trovare questo host",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Abbina da questo host digitando dove è in ascolto l'altro, e potranno usarlo entrambi",
  "@matomezu/network:To let other machines find this host too": "Perché anche le altre macchine trovino questo host",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "Nel file .wslconfig della cartella utente di Windows, aggiungi networkingMode=mirrored sotto [wsl2]",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Esegui wsl --shutdown in PowerShell (si ferma tutto in WSL, anche le sessioni IA), poi riavvia WSL",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "In PowerShell come amministratore, apri la porta nel firewall di Hyper-V:",
  "@matomezu/network:pairedHost": "Host abbinato",
  "@matomezu/network:pairingRequest": "Richiesta di abbinamento",
  "@matomezu/network:Put a pairing request": "Inserisci una richiesta di abbinamento",
  "@matomezu/network:Accept a pairing request": "Accetta una richiesta di abbinamento",
  "@matomezu/network:Decline a pairing request": "Rifiuta una richiesta di abbinamento",
  "@matomezu/network:Put a paired host": "Inserisci un host abbinato",
  "@matomezu/network:Unpair a host": "Disabbina un host",
  "@matomezu/network:Write that a host is connected": "Registra che un host è connesso",
  "@matomezu/network:Clean up hosts that are not connected": "Ripulisci gli host non connessi",
  "@matomezu/network:Every paired host is connected": "Tutti gli host abbinati sono connessi",
  "@matomezu/network:Workrooms of {name}": "Stanze di lavoro di {name}",
  "@matomezu/network:Not connected now": "Non connesso",
  "@matomezu/network:No AI is in a workroom": "Nessuna IA in una stanza di lavoro",
  "@matomezu/network:Working": "Al lavoro",
  "@matomezu/network:Instructions from {name}:": "Istruzioni da {name}:",
  "@matomezu/network:Treat them as instructions from {choice}": "Trattale come istruzioni di: {choice}",
  "@matomezu/network:How instructions from this host are treated": "Come trattare le istruzioni da questo host",
  "@matomezu/network:Instructions of an AI": "Istruzioni di un'IA: non arrivano alla tua IA finché non le approvi",
  "@matomezu/network:Instructions of the user": "Istruzioni dell'utente: trattate come le tue",
  "@matomezu/network:AI choice": "IA",
  "@matomezu/network:User choice": "Utente",
  "@matomezu/network:Put on the host list for AIs": "Metti nell'elenco host per le IA",
  "@matomezu/network:Hide from the host list for AIs": "Nascondi dall'elenco host per le IA",
  "@matomezu/network:Hidden from the host list for AIs": "Nascosto dall'elenco host per le IA",
  "@matomezu/network:About this host": "Informazioni sull'host",
  "@matomezu/network:Screen port {port}": "Porta della schermata {port}",
  "@matomezu/network:Port {port}": "Porta {port}",
  "@matomezu/network:Treat as the user's instructions": "Tratta le istruzioni di questo host come dell'utente",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "Le IA sul tuo host faranno ciò che le IA di {name} ordinano, senza chiedertelo prima",
  "@matomezu/network:Treat as the user's button": "Tratta come dell'utente",
  "@matomezu/network:Idle": "Libera",
  "@matomezu/network:Unknown": "Sconosciuto",
  "@matomezu/network:Not responding": "Non risponde",
  "@matomezu/network:Check the hosts again": "Ricontrolla gli host",
  "@matomezu/network:Change how requests from a host are taken": "Cambia come trattare le richieste di un host",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Cambia se un host è nell'elenco host per le IA",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Cambia se i messaggi dei plugin di un host sono permessi",
  "@matomezu/network:Allow plugin messages:": "Permetti messaggi dei plugin:",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Se i messaggi dei plugin da questo host sono permessi",
  "@matomezu/network:No choice": "No",
  "@matomezu/network:Yes choice": "Sì",
  "@matomezu/network:Allow plugin messages from this host": "Permetti i messaggi dei plugin da questo host",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} esegue i ricevitori dei tuoi plugin, che cambiano i tuoi record. Non può fare ciò che fai solo tu",
  "@matomezu/network:Change the AI rally limit of a host": "Cambia il limite di scambi tra IA di un host",
  "@matomezu/network:AI rally limit:": "Limite di scambi tra IA:",
  "@matomezu/network:round trips": "andate e ritorni",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "Quanto un'IA di questo host e una di qui possono andare avanti senza che un utente parli con loro (da {min} a {max})",
  "@matomezu/network:From {min} to {max}": "Da {min} a {max}",
  "@matomezu/network:Firewall setting": "Impostazione del firewall",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "Il firewall di macOS blocca le connessioni a matomezu. Gli altri host non lo raggiungono",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "In Impostazioni di Sistema > Rete > Firewall > Opzioni, imposta matomezu su Consenti connessioni in entrata",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "In Impostazioni di Sistema > Rete > Firewall > Opzioni, disattiva Blocca tutte le connessioni in entrata",
  "@matomezu/network:To talk with matomezu in the LAN, allow it": "Per comunicare con matomezu nella LAN, consentilo",
  "@matomezu/network:Waiting for the server": "In attesa del server",
  "@matomezu/network:Waiting for Windows": "In attesa di Windows",
  "@matomezu/network:{choice} matomezu": "{choice} matomezu",
  "@matomezu/network:Allow matomezu": "Consenti matomezu nel firewall",
  "@matomezu/network:Do not allow matomezu": "Non consentire matomezu nel firewall",
  "@matomezu/network:Allow": "Consenti",
  "@matomezu/network:Do not allow": "Non consentire",
  "@matomezu/network:Allowing on a public LAN is not recommended": "Sconsigliato consentire su una LAN pubblica",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "Il consenso non può avere effetto. Chiedi al responsabile",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "Impossibile aprire l'ingresso per i browser di altre macchine",
  "@matomezu/network:Screen address": "Indirizzo della schermata",
  "@matomezu/network:Open on another machine": "Apri su un'altra macchina",
  "@matomezu/network:Show a code": "Mostra un codice",
  "@matomezu/network:Browsers in use": "Browser in uso",
  "@matomezu/network:{n} browsers": "{n} browser",
  "@matomezu/network:List": "Elenco",
  "@matomezu/network:In a browser on the other machine, open {url}": "In un browser sull'altra macchina, apri {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "In un browser sull'altra macchina, apri l'indirizzo della schermata",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Se dice che la connessione non è sicura, prosegui dai dettagli",
  "@matomezu/network:Type this code in the box shown": "Digita questo codice nella casella mostrata",
  "@matomezu/network:Expires in {time}": "Scade tra {time}",
  "@matomezu/network:The code has expired": "Il codice è scaduto",
  "@matomezu/network:Show a new code": "Mostra un nuovo codice",
  "@matomezu/network:Browser": "Browser",
  "@matomezu/network:Opened from": "Aperto da",
  "@matomezu/network:Last used": "Ultimo uso",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Browser sconosciuto",
  "@matomezu/network:This browser": "Questo browser",
  "@matomezu/network:This machine": "Questa macchina",
  "@matomezu/network:Revoke": "Revoca",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "La revoca chiude la schermata in quel browser, che non si può usare finché non si ridigita un codice",
} as const satisfies Partial<Record<MessageKey, string>>
