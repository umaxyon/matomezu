// network の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_NETWORK = {
  "@matomezu/network:Write mail to {name}": "Écrire un courrier à {name}",
  "@matomezu/network:Network": "Réseau",
  "@matomezu/network:Host name": "Nom d'hôte",
  "@matomezu/network:Connect with other hosts": "Se connecter à d'autres hôtes",
  "@matomezu/network:Use from other machines": "Utiliser depuis d'autres machines",
  "@matomezu/network:Connect with the matomezu of other machines you paired with. Without it, you cannot talk with the workrooms of those hosts":
    "Se connecter au matomezu des autres machines appairées. Sans cela, vous ne pouvez pas dialoguer avec les salles de travail de ces hôtes",
  "@matomezu/network:Let browsers on other machines in the LAN open this matomezu":
    "Laisser les navigateurs des autres machines du LAN ouvrir ce matomezu",
  "@matomezu/network:Other hosts show this host as user name@host name":
    "Les autres hôtes affichent cet hôte sous la forme nom d'utilisateur@nom d'hôte",
  "@matomezu/network:Listening at": "À l'écoute sur",
  "@matomezu/network:Connecting from the other host": "Connexion depuis l'autre hôte",
  "@matomezu/network:Host key": "Clé de l'hôte",
  "@matomezu/network:Could not open the entrance for other hosts": "Impossible d'ouvrir l'entrée pour les autres hôtes",
  "@matomezu/network:Port {port} is used by another program": "Le port {port} est utilisé par un autre programme",
  "@matomezu/network:Use another port": "Utiliser un autre port",
  "@matomezu/network:With another port, the screen address opened on other machines stops working":
    "Avec un autre port, l'adresse d'écran ouverte sur les autres machines ne fonctionne plus",
  "@matomezu/network:With another port, firewall rules for port {port} and addresses typed in on other hosts stop working":
    "Avec un autre port, les règles de pare-feu pour le port {port} et les adresses saisies sur les autres hôtes ne fonctionnent plus",
  "@matomezu/network:Cancel": "Annuler",
  "@matomezu/network:Other hosts": "Autres hôtes",
  "@matomezu/network:Pair with a host": "Appairer avec un hôte",
  "@matomezu/network:No paired hosts": "Aucun hôte appairé",
  "@matomezu/network:Connected": "Connecté",
  "@matomezu/network:Not connected": "Non connecté",
  "@matomezu/network:Connection": "Connexion",
  "@matomezu/network:Last connected": "Dernière connexion",
  "@matomezu/network:Not known yet": "Pas encore connue",
  "@matomezu/network:Key": "Clé",
  "@matomezu/network:The key does not match": "La clé ne correspond pas. Désappairez-le puis appairez à nouveau",
  "@matomezu/network:Update this host": "La version de matomezu ne correspond pas. Mettez à jour cet hôte",
  "@matomezu/network:Update {name}": "La version de matomezu ne correspond pas. Mettez-le à jour sur {name}",
  "@matomezu/network:Unpair": "Désappairer",
  "@matomezu/network:Unpair button": "Désappairer",
  "@matomezu/network:Unpairing tells the other host too":
    "L'autre hôte en est informé aussi. Les messages de cet hôte que vos IA n'ont pas encore pris sont abandonnés. Pour se reconnecter, appairez à nouveau",
  "@matomezu/network:Found hosts": "Hôtes trouvés",
  "@matomezu/network:Searching": "Recherche en cours",
  "@matomezu/network:Paired hosts and this host are not listed":
    "Les hôtes appairés et cet hôte ne figurent pas dans la liste",
  "@matomezu/network:If the host is not listed, type where it listens":
    "Si l'hôte n'est pas listé, saisissez son adresse d'écoute",
  "@matomezu/network:On WSL, other machines are not listed": "Sous WSL, les autres machines ne sont pas listées",
  "@matomezu/network:Could not ask the server": "Impossible d'interroger le serveur",
  "@matomezu/network:Cancel pairing": "Annuler",
  "@matomezu/network:Pair": "Appairer",
  "@matomezu/network:Asking {name}": "Demande à {name}",
  "@matomezu/network:Waiting for {name} to accept": "En attente de l'acceptation de {name}",
  "@matomezu/network:Close": "Fermer",
  "@matomezu/network:Undelivered messages": "Messages non remis",
  "@matomezu/network:{count} undelivered messages": "{count} messages non remis",
  "@matomezu/network:No matomezu screen was open on that host, so they have not arrived":
    "Aucun écran matomezu n'était ouvert sur cet hôte, ils ne sont donc pas arrivés",
  "@matomezu/network:On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI":
    "Sur cet hôte, vérifiez que {screen} est ouvert dans un navigateur. S'ils n'arrivent toujours pas, demandez à une IA",
  "@matomezu/network:On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI":
    "Sur cet hôte, vérifiez que l'écran matomezu est ouvert dans un navigateur. S'ils n'arrivent toujours pas, demandez à une IA",
  "@matomezu/network:That host could not be reached, so they have not arrived":
    "Cet hôte n'a pas pu être joint, ils ne sont donc pas arrivés",
  "@matomezu/network:That host did not answer, so they have not arrived":
    "Cet hôte n'a pas répondu, ils ne sont donc pas arrivés",
  "@matomezu/network:They are sent again when this host connects with that host (dropped after 24 hours)":
    "Ils sont renvoyés quand cet hôte se connecte à l'autre (abandonnés après 24 heures)",
  "@matomezu/network:No undelivered messages": "Aucun message non remis",
  "@matomezu/network:Drop": "Abandonner",
  "@matomezu/network:Try again": "Réessayer",
  "@matomezu/network:{name} declined": "{name} a refusé",
  "@matomezu/network:Time ran out before it was accepted": "Le délai a expiré avant l'acceptation",
  "@matomezu/network:The key of {name} changed on the way. Try again": "La clé de {name} a changé en route. Réessayez",
  "@matomezu/network:This is this host itself": "C'est cet hôte lui-même",
  "@matomezu/network:{name} is answering other requests. Wait a little and try again":
    "{name} répond à d'autres demandes. Patientez un peu et réessayez",
  "@matomezu/network:The version of matomezu on {name} does not match":
    "La version de matomezu sur {name} ne correspond pas",
  "@matomezu/network:{name} did not take the request": "{name} n'a pas pris la demande",
  "@matomezu/network:Could not reach the host": "Impossible de joindre l'hôte",
  "@matomezu/network:Connection check code": "Code de vérification de la connexion",
  "@matomezu/network:Check that the other screen shows the same": "Vérifiez que l'autre écran affiche le même",
  "@matomezu/network:A pairing request arrived from another host":
    "Une demande d'appairage est arrivée d'un autre hôte",
  "@matomezu/network:Decline": "Refuser",
  "@matomezu/network:Accept": "Accepter",
  "@matomezu/network:Already answered": "Déjà répondu",
  "@matomezu/network:WSL proxy running": "Proxy WSL en marche",
  "@matomezu/network:WSL proxy not running": "Proxy WSL à l'arrêt",
  "@matomezu/network:Windows forwards the access to WSL":
    "Windows transmet l'accès à WSL. Si d'autres machines ne peuvent pas l'atteindre, autorisez matomezu dans le pare-feu Windows",
  "@matomezu/network:Install matomezu on Windows for the WSL proxy":
    "Installez la même version de matomezu sur Windows aussi, et le proxy WSL se lance et ouvre matomezu à votre LAN",
  "@matomezu/network:Match the versions of matomezu for the WSL proxy":
    "Mettez la même version de matomezu sur Windows et sur WSL, et le proxy WSL se lance et ouvre matomezu à votre LAN",
  "@matomezu/network:The WSL proxy on Windows stopped": "Le proxy WSL sur Windows s'est arrêté",
  "@matomezu/network:Port {port} is used on Windows": "Le port {port} est utilisé par un autre programme sur Windows",
  "@matomezu/network:The WSL proxy could not listen on Windows": "Le proxy WSL n'a pas pu écouter sur Windows",
  "@matomezu/network:Start the WSL proxy again": "Redémarrer",
  "@matomezu/network:On WSL, other machines cannot find this host":
    "Sous WSL, les autres machines ne trouvent pas cet hôte",
  "@matomezu/network:Pair from this host by typing where the other host listens, and both can use it":
    "Appairez depuis cet hôte en saisissant l'adresse d'écoute de l'autre hôte, et les deux pourront l'utiliser",
  "@matomezu/network:To let other machines find this host too": "Pour que les autres machines trouvent aussi cet hôte",
  "@matomezu/network:In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]":
    "Dans .wslconfig, dans le dossier utilisateur Windows, ajoutez networkingMode=mirrored sous [wsl2]",
  "@matomezu/network:Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again":
    "Exécutez wsl --shutdown dans PowerShell (tout s'arrête dans WSL, sessions d'IA comprises), puis relancez WSL",
  "@matomezu/network:In PowerShell as administrator, let the port in through the Hyper-V firewall:":
    "Dans PowerShell en administrateur, laissez passer le port dans le pare-feu Hyper-V :",
  "@matomezu/network:pairedHost": "Hôte appairé",
  "@matomezu/network:pairingRequest": "Demande d'appairage",
  "@matomezu/network:Put a pairing request": "Déposer une demande d'appairage",
  "@matomezu/network:Accept a pairing request": "Accepter une demande d'appairage",
  "@matomezu/network:Decline a pairing request": "Refuser une demande d'appairage",
  "@matomezu/network:Put a paired host": "Déposer un hôte appairé",
  "@matomezu/network:Unpair a host": "Désappairer un hôte",
  "@matomezu/network:Write that a host is connected": "Noter qu'un hôte est connecté",
  "@matomezu/network:Clean up hosts that are not connected": "Nettoyer les hôtes non connectés",
  "@matomezu/network:Every paired host is connected": "Tous les hôtes appairés sont connectés",
  "@matomezu/network:Workrooms of {name}": "Salles de travail de {name}",
  "@matomezu/network:Not connected now": "Non connecté",
  "@matomezu/network:No AI is in a workroom": "Aucune IA dans une salle de travail",
  "@matomezu/network:Working": "Au travail",
  "@matomezu/network:Instructions from {name}:": "Instructions de {name} :",
  "@matomezu/network:Treat them as instructions from {choice}": "Les traiter comme des instructions de {choice}",
  "@matomezu/network:How instructions from this host are treated": "Comment sont traitées les instructions de cet hôte",
  "@matomezu/network:Instructions of an AI":
    "Instructions d'une IA : elles n'arrivent à votre IA qu'après votre approbation",
  "@matomezu/network:Instructions of the user": "Instructions de l'utilisateur : traitées comme les vôtres",
  "@matomezu/network:AI choice": "IA",
  "@matomezu/network:User choice": "Utilisateur",
  "@matomezu/network:Put on the host list for AIs": "Mettre dans la liste des hôtes pour les IA",
  "@matomezu/network:Hide from the host list for AIs": "Masquer de la liste des hôtes pour les IA",
  "@matomezu/network:Hidden from the host list for AIs": "Masqué de la liste des hôtes pour les IA",
  "@matomezu/network:About this host": "À propos de cet hôte",
  "@matomezu/network:Screen port {port}": "Port de l’écran {port}",
  "@matomezu/network:Port {port}": "Port {port}",
  "@matomezu/network:Treat as the user's instructions":
    "Traiter les instructions de cet hôte comme celles de l'utilisateur",
  "@matomezu/network:Your AIs do what the AIs of {name} ask, without asking you":
    "Les IA de votre hôte feront ce que les IA de {name} demandent, sans vous le demander d'abord",
  "@matomezu/network:Treat as the user's button": "Traiter comme celles de l'utilisateur",
  "@matomezu/network:Idle": "Inactif",
  "@matomezu/network:Unknown": "Inconnu",
  "@matomezu/network:Not responding": "Ne répond pas",
  "@matomezu/network:Check the hosts again": "Revérifier les hôtes",
  "@matomezu/network:Change how requests from a host are taken": "Changer la façon de prendre les demandes d'un hôte",
  "@matomezu/network:Change whether a host is on the host list for AIs":
    "Changer si un hôte figure dans la liste des hôtes pour les IA",
  "@matomezu/network:Change whether a host's plugin messages are allowed":
    "Changer si les messages de plugin d'un hôte sont autorisés",
  "@matomezu/network:Allow plugin messages:": "Autoriser les messages de plugin :",
  "@matomezu/network:Whether plugin messages from this host are allowed":
    "Si les messages de plugin de cet hôte sont autorisés",
  "@matomezu/network:No choice": "Non",
  "@matomezu/network:Yes choice": "Oui",
  "@matomezu/network:Allow plugin messages from this host": "Autoriser les messages de plugin de cet hôte",
  "@matomezu/network:{name} runs the receivers of your plugins, which change your records. It cannot do what only you do":
    "{name} exécute les récepteurs de vos plugins, qui modifient vos enregistrements. Il ne peut pas faire ce que vous seul faites",
  "@matomezu/network:Change the AI rally limit of a host": "Changer la limite d'échanges entre IA d'un hôte",
  "@matomezu/network:AI rally limit:": "Limite d'échanges entre IA :",
  "@matomezu/network:round trips": "allers-retours",
  "@matomezu/network:How far an AI of this host and an AI here may go on without either user talking to them ({min} to {max})":
    "Jusqu'où une IA de cet hôte et une IA d'ici peuvent continuer sans que l'un ou l'autre utilisateur leur parle ({min} à {max})",
  "@matomezu/network:From {min} to {max}": "De {min} à {max}",
  "@matomezu/network:Firewall setting": "Paramètre du pare-feu",
  "@matomezu/network:The macOS firewall stops connections to matomezu. Other hosts cannot reach it":
    "Le pare-feu macOS bloque les connexions vers matomezu. Les autres hôtes ne peuvent pas l'atteindre",
  "@matomezu/network:In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections":
    "Dans Réglages Système > Réseau > Pare-feu > Options, réglez matomezu sur Autoriser les connexions entrantes",
  "@matomezu/network:In System Settings > Network > Firewall > Options, turn off Block all incoming connections":
    "Dans Réglages Système > Réseau > Pare-feu > Options, désactivez Bloquer toutes les connexions entrantes",
  "@matomezu/network:To talk with matomezu in the LAN, allow it":
    "Pour dialoguer avec matomezu dans le LAN, autorisez-le",
  "@matomezu/network:Waiting for the server": "En attente du serveur",
  "@matomezu/network:Waiting for Windows": "En attente de Windows",
  "@matomezu/network:{choice} matomezu": "{choice} matomezu",
  "@matomezu/network:Allow matomezu": "Autoriser matomezu dans le pare-feu",
  "@matomezu/network:Do not allow matomezu": "Ne pas autoriser matomezu dans le pare-feu",
  "@matomezu/network:Allow": "Autoriser",
  "@matomezu/network:Do not allow": "Ne pas autoriser",
  "@matomezu/network:Allowing on a public LAN is not recommended": "Autoriser sur un LAN public n'est pas recommandé",
  "@matomezu/network:The allowance cannot take effect. Ask the person in charge":
    "L'autorisation ne peut pas prendre effet. Demandez à la personne responsable",
  "@matomezu/network:Could not open the entrance for browsers on other machines":
    "Impossible d'ouvrir l'entrée pour les navigateurs des autres machines",
  "@matomezu/network:Screen address": "Adresse de l'écran",
  "@matomezu/network:Open on another machine": "Ouvrir sur une autre machine",
  "@matomezu/network:Show a code": "Afficher un code",
  "@matomezu/network:Browsers in use": "Navigateurs utilisés",
  "@matomezu/network:{n} browsers": "{n} navigateurs",
  "@matomezu/network:List": "Liste",
  "@matomezu/network:In a browser on the other machine, open {url}":
    "Dans un navigateur de l'autre machine, ouvrez {url}",
  "@matomezu/network:In a browser on the other machine, open the screen address":
    "Dans un navigateur de l'autre machine, ouvrez l'adresse de l'écran",
  "@matomezu/network:If it says the connection is not secure, go on from the details":
    "Si un message indique que la connexion n'est pas sécurisée, continuez depuis les détails",
  "@matomezu/network:Type this code in the box shown": "Saisissez ce code dans la case affichée",
  "@matomezu/network:Expires in {time}": "Expire dans {time}",
  "@matomezu/network:The code has expired": "Le code a expiré",
  "@matomezu/network:Show a new code": "Afficher un nouveau code",
  "@matomezu/network:Browser": "Navigateur",
  "@matomezu/network:Opened from": "Ouvert depuis",
  "@matomezu/network:Last used": "Dernière utilisation",
  "@matomezu/network:{browser} ({os})": "{browser} ({os})",
  "@matomezu/network:Unknown browser": "Navigateur inconnu",
  "@matomezu/network:This browser": "Ce navigateur",
  "@matomezu/network:This machine": "Cette machine",
  "@matomezu/network:Revoke": "Révoquer",
  "@matomezu/network:Revoking closes the screen in that browser, and it cannot be used until a code is typed again":
    "La révocation ferme l'écran dans ce navigateur, qui ne pourra plus servir tant qu'un code n'est pas saisi de nouveau",
} as const satisfies Partial<Record<MessageKey, string>>
