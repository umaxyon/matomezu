// network の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Post an {name} schreiben",
  "@matomezu/network:Network": "Netzwerk",
  "@matomezu/network:Host name": "Hostname",
  "@matomezu/network:Connect with other hosts": "Mit anderen Hosts verbinden",
  "@matomezu/network:Use from other machines": "Von anderen Rechnern nutzen",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Verbindung mit dem matomezu anderer Rechner, mit denen Sie gekoppelt sind. Ohne sie können Sie nicht mit den Arbeitsräumen dieser Hosts sprechen",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Browsern auf anderen Rechnern im LAN erlauben, dieses matomezu zu öffnen",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Andere Hosts zeigen diesen Host als Benutzername@Hostname",
  "@matomezu/network:Listening at": "Lauscht auf",
  "@matomezu/network:Connecting from the other host": "Verbindung vom anderen Host",
  "@matomezu/network:Host key": "Host-Schlüssel",
  "@matomezu/network:Could not open the entrance for other hosts":
    "Der Zugang für andere Hosts konnte nicht geöffnet werden",
  "@matomezu/network:Port {port} is used by another program": "Port {port} wird von einem anderen Programm verwendet",
  "@matomezu/network:Use another port": "Anderen Port verwenden",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Mit einem anderen Port funktioniert die Bildschirmadresse, die auf anderen Rechnern geöffnet wird, nicht mehr",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Mit einem anderen Port funktionieren Firewall-Regeln für Port {port} und auf anderen Hosts eingegebene Adressen nicht mehr",
  "@matomezu/network:Cancel": "Abbrechen",
  "@matomezu/network:Other hosts": "Andere Hosts",
  "@matomezu/network:Pair with a host": "Mit einem Host koppeln",
  "@matomezu/network:No paired hosts": "Keine gekoppelten Hosts",
  "@matomezu/network:Connected": "Verbunden",
  "@matomezu/network:Not connected": "Nicht verbunden",
  "@matomezu/network:Connection": "Verbindung",
  "@matomezu/network:Last connected": "Zuletzt verbunden",
  "@matomezu/network:Not known yet": "Noch nicht bekannt",
  "@matomezu/network:Key": "Schlüssel",
  "@matomezu/network:The key does not match":
    "Der Schlüssel stimmt nicht überein. Kopplung aufheben und erneut koppeln",
  "@matomezu/network:Update this host": "Die Version von matomezu stimmt nicht überein. Diesen Host aktualisieren",
  "@matomezu/network:Update {name}": "Die Version von matomezu stimmt nicht überein. Auf {name} aktualisieren",
  "@matomezu/network:Unpair": "Kopplung aufheben",
  "@matomezu/network:Unpair button": "Kopplung aufheben",
  "@matomezu/network:Unpairing tells the other host too":
    "Der andere Host wird ebenfalls informiert. Nachrichten von diesem Host, die Ihre KIs noch nicht abgeholt haben, werden verworfen. Um wieder zu verbinden, koppeln Sie erneut",
  "@matomezu/network:Found hosts": "Gefundene Hosts",
  "@matomezu/network:Searching": "Suche läuft",
  "@matomezu/network:Paired hosts and this host are not listed":
    "Gekoppelte Hosts und dieser Host werden nicht aufgelistet",
  "@matomezu/network:If the host is not listed, type where it listens":
    "Wenn der Host nicht aufgelistet ist, geben Sie ein, wo er lauscht",
  "@matomezu/network:On WSL, other machines are not listed": "Unter WSL werden andere Rechner nicht aufgelistet",
  "@matomezu/network:Could not ask the server": "Der Server konnte nicht angefragt werden",
  "@matomezu/network:Cancel pairing": "Abbrechen",
  "@matomezu/network:Pair": "Koppeln",
  "@matomezu/network:Asking {name}": "{name} wird angefragt",
  "@matomezu/network:Waiting for {name} to accept": "Warten, bis {name} annimmt",
  "@matomezu/network:Close": "Schließen",
  "@matomezu/network:Undelivered messages": "Nicht zugestellte Nachrichten",
  "@matomezu/network:{count} undelivered messages": "{count} nicht zugestellte Nachrichten",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "Auf jenem Host war kein matomezu-Bildschirm geöffnet, daher sind sie nicht angekommen",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "Prüfen Sie auf jenem Host, ob {screen} in einem Browser geöffnet ist. Wenn sie dann noch nicht ankommen, fragen Sie eine KI",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "Prüfen Sie auf jenem Host, ob der matomezu-Bildschirm in einem Browser geöffnet ist. Wenn sie dann noch nicht ankommen, fragen Sie eine KI",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "Jener Host war nicht erreichbar, daher sind sie nicht angekommen",
  "@matomezu/network:That host did not answer, so they have not arrived":
    "Jener Host hat nicht geantwortet, daher sind sie nicht angekommen",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Sie werden erneut gesendet, wenn sich dieser Host mit jenem Host verbindet (nach 24 Stunden verworfen)",
  "@matomezu/network:No undelivered messages": "Keine nicht zugestellten Nachrichten",
  "@matomezu/network:Drop": "Verwerfen",
  "@matomezu/network:Try again": "Erneut versuchen",
  "@matomezu/network:{name} declined": "{name} hat abgelehnt",
  "@matomezu/network:Time ran out before it was accepted": "Die Zeit ist abgelaufen, bevor angenommen wurde",
  "@matomezu/network:The key of {name} changed on the way. Try again":
    "Der Schlüssel von {name} hat sich unterwegs geändert. Erneut versuchen",
  "@matomezu/network:This is this host itself": "Das ist dieser Host selbst",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} beantwortet andere Anfragen. Warten Sie kurz und versuchen Sie es erneut",
  "@matomezu/network:The version of matomezu on {name} does not match":
    "Die Version von matomezu auf {name} stimmt nicht überein",
  "@matomezu/network:{name} did not take the request": "{name} hat die Anfrage nicht angenommen",
  "@matomezu/network:Could not reach the host": "Der Host ist nicht erreichbar",
  "@matomezu/network:Connection check code": "Code zur Verbindungsprüfung",
  "@matomezu/network:Check that the other screen shows the same": "Prüfen Sie, ob der andere Bildschirm dasselbe zeigt",
  "@matomezu/network:A pairing request arrived from another host":
    "Eine Kopplungsanfrage von einem anderen Host ist eingegangen",
  "@matomezu/network:Decline": "Ablehnen",
  "@matomezu/network:Accept": "Annehmen",
  "@matomezu/network:Already answered": "Bereits beantwortet",
  "@matomezu/network:WSL proxy running": "WSL-Proxy läuft",
  "@matomezu/network:WSL proxy not running": "WSL-Proxy läuft nicht",
  "@matomezu/network:Windows forwards the access to WSL":
    "Windows leitet den Zugriff an WSL weiter. Wenn andere Rechner ihn nicht erreichen, erlauben Sie matomezu in der Windows-Firewall",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Installieren Sie dieselbe Version von matomezu auch unter Windows, dann läuft der WSL-Proxy und öffnet matomezu für Ihr LAN",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Machen Sie die Versionen von matomezu unter Windows und WSL gleich, dann läuft der WSL-Proxy und öffnet matomezu für Ihr LAN",
  "@matomezu/network:The WSL proxy on Windows stopped": "Der WSL-Proxy unter Windows wurde beendet",
  "@matomezu/network:Port {port} is used on Windows":
    "Port {port} wird unter Windows von einem anderen Programm verwendet",
  "@matomezu/network:The WSL proxy could not listen on Windows": "Der WSL-Proxy konnte unter Windows nicht lauschen",
  "@matomezu/network:Start the WSL proxy again": "Erneut starten",
  "@matomezu/network:On WSL, other machines cannot find this host":
    "Unter WSL können andere Rechner diesen Host nicht finden",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Koppeln Sie von diesem Host aus, indem Sie eingeben, wo der andere Host lauscht, dann können beide ihn nutzen",
  "@matomezu/network:To let other machines find this host too": "Damit andere Rechner diesen Host auch finden",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "Fügen Sie in .wslconfig in Ihrem Windows-Benutzerordner unter [wsl2] networkingMode=mirrored hinzu",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Führen Sie in PowerShell wsl --shutdown aus (alles in WSL wird beendet, auch KI-Sitzungen) und starten Sie WSL dann erneut",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "Lassen Sie in PowerShell als Administrator den Port durch die Hyper-V-Firewall:",
  "@matomezu/network:pairedHost": "Gekoppelter Host",
  "@matomezu/network:pairingRequest": "Kopplungsanfrage",
  "@matomezu/network:Put a pairing request": "Kopplungsanfrage ablegen",
  "@matomezu/network:Accept a pairing request": "Kopplungsanfrage annehmen",
  "@matomezu/network:Decline a pairing request": "Kopplungsanfrage ablehnen",
  "@matomezu/network:Put a paired host": "Gekoppelten Host ablegen",
  "@matomezu/network:Unpair a host": "Kopplung eines Hosts aufheben",
  "@matomezu/network:Write that a host is connected": "Festhalten, dass ein Host verbunden ist",
  "@matomezu/network:Clean up hosts that are not connected": "Nicht verbundene Hosts aufräumen",
  "@matomezu/network:Every paired host is connected": "Jeder gekoppelte Host ist verbunden",
  "@matomezu/network:Workrooms of {name}": "Arbeitsräume von {name}",
  "@matomezu/network:Not connected now": "Nicht verbunden",
  "@matomezu/network:No AI is in a workroom": "Keine KI ist in einem Arbeitsraum",
  "@matomezu/network:Working": "Arbeitet",
  "@matomezu/network:Instructions from {name}:": "Anweisungen von {name}:",
  "@matomezu/network:Treat them as instructions from {choice}": "Als Anweisungen von {choice} behandeln",
  "@matomezu/network:How instructions from this host are treated": "Behandlung von Anweisungen dieses Hosts",
  "@matomezu/network:Instructions of an AI": "Anweisungen einer KI: erreichen Ihre KI erst, wenn Sie sie genehmigen",
  "@matomezu/network:Instructions of the user": "Anweisungen des Benutzers: wie Ihre eigenen behandelt",
  "@matomezu/network:AI choice": "KI",
  "@matomezu/network:User choice": "Benutzer",
  "@matomezu/network:Put on the host list for AIs": "In die Hostliste für KIs aufnehmen",
  "@matomezu/network:Hide from the host list for AIs": "In der Hostliste für KIs ausblenden",
  "@matomezu/network:Hidden from the host list for AIs": "In der Hostliste für KIs ausgeblendet",
  "@matomezu/network:About this host": "Über diesen Host",
  "@matomezu/network:Screen port {port}": "Bildschirm-Port {port}",
  "@matomezu/network:Port {port}": "Port {port}",
  "@matomezu/network:Treat as the user's instructions":
    "Anweisungen dieses Hosts als Anweisungen des Benutzers behandeln",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "Die KIs auf Ihrem Host führen aus, was die KIs von {name} anweisen, ohne Sie vorher zu fragen",
  "@matomezu/network:Treat as the user's button": "Als Benutzer behandeln",
  "@matomezu/network:Idle": "Untätig",
  "@matomezu/network:Unknown": "Unbekannt",
  "@matomezu/network:Not responding": "Antwortet nicht",
  "@matomezu/network:Check the hosts again": "Hosts erneut prüfen",
  "@matomezu/network:Change how requests from a host are taken": "Behandlung von Anfragen eines Hosts ändern",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Ändern, ob ein Host in der Hostliste für KIs steht",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Ändern, ob Plugin-Nachrichten eines Hosts erlaubt sind",
  "@matomezu/network:Allow plugin messages:": "Plugin-Nachrichten erlauben:",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Ob Plugin-Nachrichten dieses Hosts erlaubt sind",
  "@matomezu/network:No choice": "Nein",
  "@matomezu/network:Yes choice": "Ja",
  "@matomezu/network:Allow plugin messages from this host": "Plugin-Nachrichten dieses Hosts erlauben",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} führt die Empfänger Ihrer Plugins aus, die Ihre Datensätze ändern. Es kann nicht tun, was nur Sie tun",
  "@matomezu/network:Change the AI rally limit of a host": "KI-Wechselgrenze eines Hosts ändern",
  "@matomezu/network:AI rally limit:": "KI-Wechselgrenze:",
  "@matomezu/network:round trips": "Hin und Her",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "Wie lange eine KI dieses Hosts und eine KI hier weitermachen dürfen, ohne dass ein Benutzer mit ihnen spricht ({min} bis {max})",
  "@matomezu/network:From {min} to {max}": "Von {min} bis {max}",
  "@matomezu/network:Firewall setting": "Firewall-Einstellung",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "Die macOS-Firewall blockiert Verbindungen zu matomezu. Andere Hosts können es nicht erreichen",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "Stellen Sie in Systemeinstellungen > Netzwerk > Firewall > Optionen matomezu auf „Eingehende Verbindungen erlauben“",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "Schalten Sie in Systemeinstellungen > Netzwerk > Firewall > Optionen „Alle eingehenden Verbindungen blockieren“ aus",
  "@matomezu/network:To talk with matomezu in the LAN, allow it": "Um mit matomezu im LAN zu sprechen, erlauben Sie es",
  "@matomezu/network:Waiting for the server": "Warten auf den Server",
  "@matomezu/network:Waiting for Windows": "Warten auf Windows",
  "@matomezu/network:{choice} matomezu": "matomezu {choice}",
  "@matomezu/network:Allow matomezu": "matomezu in der Firewall zulassen",
  "@matomezu/network:Do not allow matomezu": "matomezu in der Firewall nicht zulassen",
  "@matomezu/network:Allow": "Zulassen",
  "@matomezu/network:Do not allow": "Nicht zulassen",
  "@matomezu/network:Allowing on a public LAN is not recommended":
    "Zulassen in einem öffentlichen LAN wird nicht empfohlen",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "Die Freigabe kann nicht wirksam werden. Fragen Sie den Verantwortlichen",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "Der Zugang für Browser auf anderen Rechnern konnte nicht geöffnet werden",
  "@matomezu/network:Screen address": "Bildschirmadresse",
  "@matomezu/network:Open on another machine": "Auf einem anderen Rechner öffnen",
  "@matomezu/network:Show a code": "Code anzeigen",
  "@matomezu/network:Browsers in use": "Verwendete Browser",
  "@matomezu/network:{n} browsers": "{n} Browser",
  "@matomezu/network:List": "Liste",
  "@matomezu/network:In a browser on the other machine, open {url}":
    "Öffnen Sie in einem Browser auf dem anderen Rechner {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "Öffnen Sie in einem Browser auf dem anderen Rechner die Bildschirmadresse",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Wenn die Verbindung als nicht sicher gemeldet wird, fahren Sie über die Details fort",
  "@matomezu/network:Type this code in the box shown": "Geben Sie diesen Code in das angezeigte Feld ein",
  "@matomezu/network:Expires in {time}": "Läuft in {time} ab",
  "@matomezu/network:The code has expired": "Der Code ist abgelaufen",
  "@matomezu/network:Show a new code": "Neuen Code anzeigen",
  "@matomezu/network:Browser": "Browser",
  "@matomezu/network:Opened from": "Geöffnet von",
  "@matomezu/network:Last used": "Zuletzt verwendet",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Unbekannter Browser",
  "@matomezu/network:This browser": "Dieser Browser",
  "@matomezu/network:This machine": "Dieser Rechner",
  "@matomezu/network:Revoke": "Widerrufen",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "Beim Widerrufen wird der Bildschirm in diesem Browser geschlossen, und er kann erst wieder verwendet werden, wenn erneut ein Code eingegeben wird",
} as const satisfies Partial<Record<MessageKey, string>>
