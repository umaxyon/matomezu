// 配布する原本の訳。追加の言語パックで書名や本文が変わらないよう、記事に含める。
export const CODEX_EDITIONS = {
  en: {
    title: "Codex settings",
    pages: [
      {
        id: "approval",
        title: "How to turn on automatic approval review in Codex",
        text: '# How to turn on automatic approval review in Codex\n\nCodex CLI may ask for permission in the terminal each time it creates a Git branch or commits changes.\n\nWith automatic review, another AI decides whether to allow these operations. **Approved operations proceed without waiting for your reply.** Network access and writes outside the working directory may also be reviewed.\n\nThe AI can make mistakes. If it denies a request or the review times out, the operation will not run and work may stop. Questions and close requests in matomezu still need your reply.\n\n## Setup\n\n1. Open `~/.codex/config.toml` in the environment where you run Codex CLI.\n2. Add the following line at the top of the file. If `approvals_reviewer` already appears before the first line starting with `[`, replace that setting.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Restart Codex CLI.\n\nThis applies to other work using the same configuration file. To review requests yourself again, change the line to `approvals_reviewer = "user"` and restart Codex CLI.\n\nAutomatic review works with settings that let Codex ask for permission when needed, such as `on-request`. It does not change what Codex can do without permission.\n\n[Official OpenAI guide (English)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  de: {
    title: "Codex-Einstellungen",
    pages: [
      {
        id: "approval",
        title: "Automatische Prüfung von Berechtigungen in Codex aktivieren",
        text: '# Automatische Prüfung von Berechtigungen in Codex aktivieren\n\nCodex CLI kann im Terminal jedes Mal um Erlaubnis fragen, wenn es einen Git-Branch erstellt oder Änderungen committet.\n\nBei der automatischen Prüfung entscheidet eine andere KI, ob sie den Vorgang erlaubt. **Genehmigte Vorgänge werden ausgeführt, ohne auf Ihre Antwort zu warten.** Auch Netzwerkzugriffe und Schreibvorgänge außerhalb des Arbeitsverzeichnisses können geprüft werden.\n\nDie KI kann Fehler machen. Bei einer Ablehnung oder Zeitüberschreitung wird der Vorgang nicht ausgeführt und die Arbeit kann zum Stillstand kommen. Fragen und Abschlussanfragen in matomezu müssen Sie weiterhin selbst beantworten.\n\n## Einrichtung\n\n1. Öffnen Sie `~/.codex/config.toml` in der Umgebung, in der Sie Codex CLI verwenden.\n2. Fügen Sie die folgende Zeile am Dateianfang ein. Steht `approvals_reviewer` bereits vor der ersten mit `[` beginnenden Zeile, ersetzen Sie den vorhandenen Eintrag.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Starten Sie Codex CLI neu.\n\nDie Einstellung gilt auch für andere Arbeiten mit derselben Konfigurationsdatei. Um wieder selbst zu entscheiden, ändern Sie die Zeile in `approvals_reviewer = "user"` und starten Sie Codex CLI neu.\n\nDie automatische Prüfung funktioniert mit Einstellungen wie `on-request`, bei denen Codex bei Bedarf um Erlaubnis fragt. Was Codex ohne Erlaubnis tun darf, bleibt unverändert.\n\n[Offizieller OpenAI-Leitfaden (Englisch)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  fr: {
    title: "Paramètres de Codex",
    pages: [
      {
        id: "approval",
        title: "Activer l’examen automatique des autorisations dans Codex",
        text: '# Activer l’examen automatique des autorisations dans Codex\n\nCodex CLI peut vous demander une autorisation dans le terminal à chaque création de branche Git ou enregistrement d’un commit.\n\nAvec l’examen automatique, une autre IA décide d’autoriser ou non ces opérations. **Les opérations autorisées se poursuivent sans attendre votre réponse.** L’accès au réseau et l’écriture en dehors du répertoire de travail peuvent aussi faire l’objet d’un examen.\n\nL’IA peut se tromper. Si elle refuse la demande ou si le délai expire, l’opération ne s’exécute pas et le travail peut s’arrêter. Les questions et les demandes de clôture dans matomezu nécessitent toujours votre réponse.\n\n## Configuration\n\n1. Ouvrez `~/.codex/config.toml` dans l’environnement où vous utilisez Codex CLI.\n2. Ajoutez la ligne suivante au début du fichier. Si `approvals_reviewer` figure déjà avant la première ligne commençant par `[`, remplacez ce réglage.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Redémarrez Codex CLI.\n\nCe réglage s’applique aussi aux autres travaux qui utilisent ce fichier. Pour reprendre la décision vous-même, remplacez la ligne par `approvals_reviewer = "user"` et redémarrez Codex CLI.\n\nL’examen automatique fonctionne avec les réglages qui permettent à Codex de demander une autorisation au besoin, comme `on-request`. Les opérations possibles sans autorisation restent les mêmes.\n\n[Guide officiel d’OpenAI (en anglais)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  es: {
    title: "Configuración de Codex",
    pages: [
      {
        id: "approval",
        title: "Cómo activar la revisión automática de permisos en Codex",
        text: '# Cómo activar la revisión automática de permisos en Codex\n\nCodex CLI puede pedirte permiso en la terminal cada vez que crea una rama de Git o hace un commit.\n\nCon la revisión automática, otra IA decide si permite estas operaciones. **Las operaciones aprobadas se ejecutan sin esperar tu respuesta.** También se pueden revisar el acceso a la red y la escritura fuera del directorio de trabajo.\n\nLa IA puede equivocarse. Si rechaza una solicitud o se agota el tiempo de revisión, la operación no se ejecuta y el trabajo puede detenerse. Las preguntas y solicitudes de cierre de matomezu siguen necesitando tu respuesta.\n\n## Configuración\n\n1. Abre `~/.codex/config.toml` en el entorno donde usas Codex CLI.\n2. Añade la siguiente línea al principio del archivo. Si ya aparece `approvals_reviewer` antes de la primera línea que empieza por `[`, sustituye ese ajuste.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Reinicia Codex CLI.\n\nEste ajuste también se aplica a otros trabajos que usan el mismo archivo de configuración. Para volver a decidir tú, cambia la línea a `approvals_reviewer = "user"` y reinicia Codex CLI.\n\nLa revisión automática funciona con ajustes como `on-request`, que permiten a Codex pedir permiso cuando lo necesita. No cambia lo que Codex puede hacer sin permiso.\n\n[Guía oficial de OpenAI (en inglés)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  "pt-BR": {
    title: "Configurações do Codex",
    pages: [
      {
        id: "approval",
        title: "Como ativar a análise automática de permissões no Codex",
        text: '# Como ativar a análise automática de permissões no Codex\n\nO Codex CLI pode pedir permissão no terminal sempre que cria uma branch do Git ou faz um commit.\n\nCom a análise automática, outra IA decide se permite essas operações. **As operações aprovadas são executadas sem esperar sua resposta.** O acesso à rede e a gravação fora do diretório de trabalho também podem passar por análise.\n\nA IA pode errar. Se a solicitação for negada ou o tempo de análise se esgotar, a operação não será executada e o trabalho poderá parar. As perguntas e os pedidos de encerramento no matomezu ainda precisam da sua resposta.\n\n## Configuração\n\n1. Abra `~/.codex/config.toml` no ambiente em que você usa o Codex CLI.\n2. Adicione a linha abaixo no início do arquivo. Se `approvals_reviewer` já aparecer antes da primeira linha que começa com `[`, substitua essa configuração.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Reinicie o Codex CLI.\n\nA configuração também vale para outros trabalhos que usam o mesmo arquivo. Para voltar a decidir por conta própria, altere a linha para `approvals_reviewer = "user"` e reinicie o Codex CLI.\n\nA análise automática funciona com opções como `on-request`, que permitem ao Codex pedir permissão quando necessário. O que o Codex pode fazer sem permissão continua igual.\n\n[Guia oficial da OpenAI (em inglês)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  vi: {
    title: "Cài đặt Codex",
    pages: [
      {
        id: "approval",
        title: "Cách bật tính năng tự động xét duyệt trong Codex",
        text: '# Cách bật tính năng tự động xét duyệt trong Codex\n\nCodex CLI có thể xin phép trong terminal mỗi khi tạo nhánh Git hoặc commit thay đổi.\n\nKhi bật tự động xét duyệt, một AI khác quyết định có cho phép các thao tác này hay không. **Thao tác được duyệt sẽ chạy mà không chờ bạn trả lời.** Việc truy cập mạng và ghi ra ngoài thư mục làm việc cũng có thể được xét duyệt.\n\nAI có thể nhầm. Nếu yêu cầu bị từ chối hoặc hết thời gian xét duyệt, thao tác sẽ không chạy và công việc có thể dừng lại. Câu hỏi và yêu cầu đóng trong matomezu vẫn cần bạn trả lời.\n\n## Thiết lập\n\n1. Mở `~/.codex/config.toml` trong môi trường bạn chạy Codex CLI.\n2. Thêm dòng sau vào đầu tệp. Nếu `approvals_reviewer` đã có trước dòng đầu tiên bắt đầu bằng `[`, hãy thay thế cài đặt đó.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Khởi động lại Codex CLI.\n\nCài đặt này cũng áp dụng cho các công việc khác dùng cùng tệp cấu hình. Để tự mình xét duyệt trở lại, đổi dòng đó thành `approvals_reviewer = "user"` rồi khởi động lại Codex CLI.\n\nTính năng tự động xét duyệt hoạt động với các cài đặt cho phép Codex xin phép khi cần, chẳng hạn `on-request`. Nó không thay đổi những gì Codex có thể làm mà không cần xin phép.\n\n[Hướng dẫn chính thức của OpenAI (tiếng Anh)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  it: {
    title: "Impostazioni di Codex",
    pages: [
      {
        id: "approval",
        title: "Come attivare la revisione automatica dei permessi in Codex",
        text: "# Come attivare la revisione automatica dei permessi in Codex\n\nCodex CLI può chiederti il permesso nel terminale ogni volta che crea un branch di Git o fa un commit.\n\nCon la revisione automatica, un'altra IA decide se consentire queste operazioni. **Le operazioni approvate vengono eseguite senza aspettare la tua risposta.** Possono essere esaminati anche l'accesso alla rete e la scrittura fuori dalla cartella di lavoro.\n\nL'IA può sbagliare. Se una richiesta viene rifiutata o il tempo per la revisione scade, l'operazione non viene eseguita e il lavoro può fermarsi. Le domande e le richieste di chiusura di matomezu hanno ancora bisogno della tua risposta.\n\n## Configurazione\n\n1. Apri `~/.codex/config.toml` nell'ambiente in cui usi Codex CLI.\n2. Aggiungi la riga seguente all'inizio del file. Se `approvals_reviewer` compare già prima della prima riga che inizia con `[`, sostituisci quell'impostazione.\n\n```toml\napprovals_reviewer = \"auto_review\"\n```\n\n3. Riavvia Codex CLI.\n\nL'impostazione vale anche per gli altri lavori che usano lo stesso file di configurazione. Per tornare a decidere di persona, cambia la riga in `approvals_reviewer = \"user\"` e riavvia Codex CLI.\n\nLa revisione automatica funziona con impostazioni come `on-request`, che permettono a Codex di chiedere il permesso quando serve. Non cambia ciò che Codex può fare senza permesso.\n\n[Guida ufficiale di OpenAI (in inglese)](https://learn.chatgpt.com/docs/agent-approvals-security)",
      },
    ],
  },
  ko: {
    title: "Codex 설정",
    pages: [
      {
        id: "approval",
        title: "Codex에서 작업 권한 자동 검토를 켜는 방법",
        text: '# Codex에서 작업 권한 자동 검토를 켜는 방법\n\nCodex CLI에서 Git 브랜치를 만들거나 변경 사항을 커밋할 때마다 터미널에서 권한을 요청할 수 있습니다.\n\n자동 검토를 켜면 다른 AI가 이러한 작업을 허용할지 결정합니다. **허용된 작업은 사용자의 답변을 기다리지 않고 진행됩니다.** 네트워크 연결이나 작업 폴더 외부에 파일을 쓰는 작업도 검토 대상이 될 수 있습니다.\n\nAI도 판단을 잘못할 수 있습니다. 요청이 거부되거나 검토 시간이 초과되면 해당 작업은 실행되지 않으며 진행이 멈출 수 있습니다. matomezu의 질문과 종료 요청에는 여전히 직접 답변해야 합니다.\n\n## 설정 방법\n\n1. Codex CLI를 사용하는 환경에서 `~/.codex/config.toml`을 엽니다.\n2. 파일 맨 위에 다음 줄을 추가합니다. `[`로 시작하는 첫 번째 줄보다 위에 이미 `approvals_reviewer`가 있다면 해당 줄을 바꿉니다.\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Codex CLI를 다시 시작합니다.\n\n같은 설정 파일을 사용하는 다른 작업에도 적용됩니다. 다시 직접 권한을 부여하려면 해당 줄을 `approvals_reviewer = "user"`로 바꾸고 Codex CLI를 다시 시작합니다.\n\n자동 검토는 필요할 때 권한을 요청할 수 있는 설정(예: `on-request`)에서 사용할 수 있습니다. Codex가 허가 없이 수행할 수 있는 작업 범위는 달라지지 않습니다.\n\n[OpenAI 공식 가이드(영어)](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  "zh-CN": {
    title: "Codex 设置",
    pages: [
      {
        id: "approval",
        title: "如何开启 Codex 操作权限的自动审核",
        text: '# 如何开启 Codex 操作权限的自动审核\n\n使用 Codex CLI 创建 Git 分支或提交更改时，终端可能每次都会请求你的许可。\n\n开启自动审核后，另一个 AI 会代你判断是否允许这些操作。**获准的操作会直接执行，无需等待你回复。** 连接网络和写入工作目录以外的位置也可能需要审核。\n\nAI 也可能判断错误。如果请求被拒绝或审核超时，该操作就不会执行，工作可能因此停下来。matomezu 中的问题和结束请求仍需要你回复。\n\n## 设置步骤\n\n1. 在使用 Codex CLI 的环境中打开 `~/.codex/config.toml`。\n2. 在文件开头添加以下一行。如果在第一个以 `[` 开头的行之前已有 `approvals_reviewer`，请替换已有的那一行。\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. 重启 Codex CLI。\n\n此设置也适用于使用同一配置文件的其他工作。要恢复为自己审批，请将这一行改为 `approvals_reviewer = "user"`，然后重启 Codex CLI。\n\n自动审核适用于允许 Codex 在需要时请求许可的设置（如 `on-request`）。Codex 无需许可即可执行的操作范围不变。\n\n[OpenAI 官方指南（英文）](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  "zh-TW": {
    title: "Codex 設定",
    pages: [
      {
        id: "approval",
        title: "如何開啟 Codex 操作權限的自動審核",
        text: '# 如何開啟 Codex 操作權限的自動審核\n\n使用 Codex CLI 建立 Git 分支或提交變更時，終端機可能每次都會要求你授權。\n\n開啟自動審核後，另一個 AI 會代你判斷是否允許這些操作。**獲准的操作會直接執行，無須等待你回覆。** 連線至網路和寫入工作資料夾以外的位置也可能需要審核。\n\nAI 也可能判斷錯誤。如果請求遭拒或審核逾時，該操作就不會執行，工作可能因此停下來。matomezu 中的問題和結案請求仍需要你回覆。\n\n## 設定步驟\n\n1. 在使用 Codex CLI 的環境中開啟 `~/.codex/config.toml`。\n2. 在檔案開頭新增以下一行。如果在第一個以 `[` 開頭的行之前已有 `approvals_reviewer`，請取代原有的那一行。\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. 重新啟動 Codex CLI。\n\n此設定也適用於使用同一設定檔的其他工作。若要恢復自行授權，請將這一行改為 `approvals_reviewer = "user"`，然後重新啟動 Codex CLI。\n\n自動審核適用於允許 Codex 在需要時要求授權的設定（例如 `on-request`）。Codex 無須授權即可執行的操作範圍不變。\n\n[OpenAI 官方指南（英文）](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
  ja: {
    title: "Codex の設定",
    pages: [
      {
        id: "approval",
        title: "Codex の操作の許可を「自動の判定」にするには",
        text: '# Codex の操作の許可を「自動の判定」にするには\n\nCodex CLI で Git のブランチを作ったり、変更をコミットしたりするたびに、端末で許可を求められることがあります。\n\n「自動の判定」にすると、こうした操作の許可を別の AI が代わりに判断します。**許可された操作は、あなたの返事を待たずに進みます。** ネットワークへの接続や作業フォルダの外への書き込みも、判定の対象になることがあります。\n\nAI が判断を誤ることもあります。操作が断られたり、判定が時間切れになったりすると、その操作は実行されず、作業が止まることがあります。matomezu で届く質問やクローズリクエストには、引き続きあなたの返事が必要です。\n\n## 設定の手順\n\n1. Codex CLI を使っている環境で `~/.codex/config.toml` を開きます。\n2. ファイルの先頭に次の 1 行を追加します。`[` で始まる最初の行より上に、すでに `approvals_reviewer` がある場合は、その行を書き換えます。\n\n```toml\napprovals_reviewer = "auto_review"\n```\n\n3. Codex CLI を起動し直します。\n\n同じ設定ファイルを使うほかの作業にも適用されます。自分で許可を出す設定に戻すには、この行を `approvals_reviewer = "user"` に書き換えて、Codex CLI を起動し直します。\n\n自動判定は、必要に応じて許可を求める設定（`on-request` など）で使えます。Codex が許可なしで操作できる範囲は変わりません。\n\n[OpenAI 公式ガイド（英語）](https://learn.chatgpt.com/docs/agent-approvals-security)',
      },
    ],
  },
}
