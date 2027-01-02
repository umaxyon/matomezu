package storage

// 表の形の移り変わり（SQL と Go の手順）と、開いたときにそれを行う migrateTo

import (
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// migrations は表の形の移り変わり。i 番目を行うと、表の形の版（PRAGMA user_version）が i+1 になる。足すのは末尾だけ
var migrations = []string{
	`CREATE TABLE books (
		id TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		version INTEGER NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE TABLE settings (
		user TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// ブックを開いた時刻（ブックの id ごと。ブックのデータとは別に持ち、ブックの版は進めない）
	`CREATE TABLE opened (
		id TEXT PRIMARY KEY,
		at TEXT NOT NULL
	);`,
	// ゴミ箱に入れた時刻（NULL ならふつうのブック）
	`ALTER TABLE books ADD COLUMN trashed_at TEXT;`,
	// ゴミ箱に入れた時刻は、ブックのデータ（土台のフィールド trashed）に移す
	`UPDATE books SET body = json_set(body, '$.trashed', trashed_at) WHERE trashed_at IS NOT NULL;
	ALTER TABLE books DROP COLUMN trashed_at;`,
	// ブックごとのアノテーションの並び（ブックのデータとは別に持ち、ブックの版は進めない）
	`CREATE TABLE annotations (
		book TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// 利用者ごとの郵便箱（郵便の並び。届いた順）
	`CREATE TABLE mailbox (
		user TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// ブックごとの、AI 編集チケットの並び（まだ見られていない物と、見られる前に消えた物。ブックのデータとは別に持ち、ブックの版は進めない）
	`CREATE TABLE ai_edit_tickets (
		book TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// 利用者ごとの参加者の表（参加者の並び。要求が届いた順）
	`CREATE TABLE participants (
		user TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// 利用者ごとの、常駐だけが持つ参加者の記録（参加者の id ごとのセッション id と、参加を伝えたかの印）
	`CREATE TABLE participant_notes (
		user TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// id が master の行を消す
	`DELETE FROM books WHERE id = 'master';
	DELETE FROM opened WHERE id = 'master';
	DELETE FROM annotations WHERE book = 'master';
	DELETE FROM ai_edit_tickets WHERE book = 'master';`,
	// ブックは土台のフィールド project、郵便は project、参加者は projects を持つ。project の無いブック・郵便・参加者は標準のプロジェクト default にする
	`UPDATE books SET body = json_set(body, '$.project', 'default') WHERE json_type(body, '$.project') IS NULL;
	UPDATE mailbox SET body = (SELECT json_group_array(json(CASE WHEN json_type(value, '$.project') IS NULL THEN json_set(value, '$.project', 'default') ELSE value END)) FROM json_each(mailbox.body));
	UPDATE participants SET body = (SELECT json_group_array(json(CASE WHEN json_type(value, '$.projects') IS NULL THEN json_set(value, '$.projects', json('["default"]')) ELSE value END)) FROM json_each(participants.body));`,
	// ワークルームの名前は 20 字まで。それより長い名前（参加者のワークルーム、参加の頼みの郵便の希望）は 20 字に切り詰める
	`UPDATE participants SET body = (SELECT json_group_array(json(CASE WHEN length(json_extract(value, '$.workroom')) > 20 THEN json_set(value, '$.workroom', trim(substr(json_extract(value, '$.workroom'), 1, 20))) ELSE value END)) FROM json_each(participants.body));
	UPDATE mailbox SET body = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.mail') = '@matomezu/base:join-request' AND length(json_extract(value, '$.props.workroom')) > 20 THEN json_set(value, '$.props.workroom', trim(substr(json_extract(value, '$.props.workroom'), 1, 20))) ELSE value END)) FROM json_each(mailbox.body));`,
	// ブック・郵便・参加者はプロジェクトを持たない。ブックと郵便の project、参加者の projects、参加の要求の郵便（join-request）の props の projects を外す
	`UPDATE books SET body = json_remove(body, '$.project');
	UPDATE mailbox SET body = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.mail') = '@matomezu/base:join-request' THEN json_remove(json_remove(value, '$.project'), '$.props.projects') ELSE json_remove(value, '$.project') END)) FROM json_each(mailbox.body));
	UPDATE participants SET body = (SELECT json_group_array(json(json_remove(value, '$.projects'))) FROM json_each(participants.body));`,
	// 対象の定義が足した種類のレコード（種類・id ごとに 1 行で、版つき）と、番号を振る種類の、区切りごとの次の番号
	`CREATE TABLE records (
		subject TEXT NOT NULL,
		id TEXT NOT NULL,
		body TEXT NOT NULL,
		version INTEGER NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (subject, id)
	);
	CREATE TABLE counters (
		subject TEXT NOT NULL,
		scope TEXT NOT NULL,
		next INTEGER NOT NULL,
		PRIMARY KEY (subject, scope)
	);`,
	// 参加者の表をやめ、参加者・ワークルーム・管理者の印をレコードにする（対象の定義。種類の id は @matomezu/base:participant・workroom・admin-mark）。
	// 受け入れ済みの参加者ごとに、ワークルーム（id は元の参加者の id。名前・鳥・配色は元の workroom・bird・palette）と、そこに入る参加者を作る。
	// 要求中はワークルームを持たず、望んだ名前（wantedName）に移す。参加者の表は捨てる
	`INSERT INTO records (subject, id, body, version, updated_at)
	SELECT '@matomezu/base:workroom', json_extract(j.value, '$.id'),
		json_remove(json_object('id', json_extract(j.value, '$.id'), 'name', json_extract(j.value, '$.workroom'), 'bird', json_extract(j.value, '$.bird'),
			'palette', json_extract(j.value, '$.palette'), 'createdAt', COALESCE(json_extract(j.value, '$.joinedAt'), json_extract(j.value, '$.requestedAt'))),
			CASE WHEN json_extract(j.value, '$.palette') IS NULL THEN '$.palette' ELSE '$.none' END), 1, p.updated_at
	FROM participants p, json_each(p.body) j
	WHERE json_extract(j.value, '$.state') = 'joined' AND json_extract(j.value, '$.workroom') IS NOT NULL;
	INSERT INTO records (subject, id, body, version, updated_at)
	SELECT '@matomezu/base:participant', json_extract(j.value, '$.id'),
		CASE WHEN json_extract(j.value, '$.state') = 'joined' AND json_extract(j.value, '$.workroom') IS NOT NULL
			THEN json_object('id', json_extract(j.value, '$.id'), 'state', 'joined', 'ai', json_extract(j.value, '$.ai'), 'model', json_extract(j.value, '$.model'),
				'env', json_extract(j.value, '$.env'), 'sessionName', json_extract(j.value, '$.sessionName'), 'link', json_extract(j.value, '$.link'),
				'workroom', json_extract(j.value, '$.id'), 'requestedAt', json_extract(j.value, '$.requestedAt'),
				'joinedAt', COALESCE(json_extract(j.value, '$.joinedAt'), json_extract(j.value, '$.requestedAt')))
			ELSE json_remove(json_object('id', json_extract(j.value, '$.id'), 'state', 'requested', 'ai', json_extract(j.value, '$.ai'), 'model', json_extract(j.value, '$.model'),
				'env', json_extract(j.value, '$.env'), 'sessionName', json_extract(j.value, '$.sessionName'), 'link', json_extract(j.value, '$.link'),
				'wantedName', json_extract(j.value, '$.workroom'), 'requestedAt', json_extract(j.value, '$.requestedAt')),
				CASE WHEN json_extract(j.value, '$.workroom') IS NULL THEN '$.wantedName' ELSE '$.none' END) END, 1, p.updated_at
	FROM participants p, json_each(p.body) j;
	DROP TABLE participants;`,
	// 利用者の設定「段落の中の改行」の保存した値は、設定の項目の id を @matomezu/markdown:soft-break から @matomezu/base:soft-break に付け替える
	`UPDATE settings SET body = json_remove(json_set(body, '$."@matomezu/base:soft-break"', json_extract(body, '$."@matomezu/markdown:soft-break"')), '$."@matomezu/markdown:soft-break"')
	WHERE json_type(body, '$."@matomezu/markdown:soft-break"') IS NOT NULL;`,
	// 初めて起動したときに 1 度だけ行うアクション（runsOnceAtStart）の、行ったという記録
	`CREATE TABLE ran_once (action TEXT PRIMARY KEY);`,
	// 郵便箱の表をやめ、郵便を 1 通ずつレコードにする（対象の定義。種類の id は @matomezu/base:mail）。読むのは利用者 me の行だけ。
	// 届いた順 order は郵便箱の並びの位置の順に 1 から（id の無い郵便とオブジェクトでない物は飛ばし、その番号は空ける。同じ id は先の物を残す）。
	// 番号の表は、区切り mail の次の番号を、いちばん大きい order の次にする（郵便が無ければ書かない）。郵便箱の表は捨てる
	`INSERT OR IGNORE INTO records (subject, id, body, version, updated_at)
	SELECT '@matomezu/base:mail', json_extract(j.value, '$.id'), json_set(j.value, '$.order', j.key + 1), 1, m.updated_at
	FROM mailbox m, json_each(CASE WHEN json_valid(m.body) AND json_type(m.body) = 'array' THEN m.body ELSE '[]' END) j
	WHERE m.user = 'me' AND j.type = 'object' AND json_type(j.value, '$.id') = 'text' AND json_extract(j.value, '$.id') != ''
	ORDER BY j.key;
	INSERT OR REPLACE INTO counters (subject, scope, next)
	SELECT '@matomezu/base:mail', 'mail', MAX(json_extract(body, '$.order')) + 1 FROM records WHERE subject = '@matomezu/base:mail' HAVING COUNT(*) > 0;
	DROP TABLE mailbox;`,
	// key で見分ける AI 編集チケット（変更提案郵便が開いた物）のうち、失敗にも消えたことにもしておらず、同じ id の郵便のレコード（@matomezu/base:mail）が
	// もう無い物は、閉じる者がいないので閉じる（AI には渡さない）。ほかの AI 編集チケットは並びの順のまま残し、1 つも残らないブックの行は消す
	`UPDATE ai_edit_tickets SET body = (
		SELECT json_group_array(json(value)) FROM (
			SELECT j.value FROM json_each(ai_edit_tickets.body) j
			WHERE NOT (j.type = 'object' AND json_type(j.value, '$.key') IS 'text' AND json_extract(j.value, '$.key') != ''
				AND COALESCE(json_extract(j.value, '$.failed'), 0) = 0
				AND COALESCE(json_extract(j.value, '$.removed'), '') = ''
				AND NOT EXISTS (SELECT 1 FROM records r WHERE r.subject = '@matomezu/base:mail' AND r.id = json_extract(j.value, '$.key')))
			ORDER BY j.key))
	WHERE json_valid(body) AND json_type(body) = 'array';
	DELETE FROM ai_edit_tickets WHERE json_valid(body) AND json_type(body) = 'array' AND json_array_length(body) = 0;`,
	// 種類ごとの表の一覧（n 番目の種類のレコードは表 rec_<n> に置く。spec は索引キーの宣言の並び）。伝えられたことの無い種類のレコードは records に置いたまま
	`CREATE TABLE kinds (
		n INTEGER PRIMARY KEY AUTOINCREMENT,
		subject TEXT NOT NULL UNIQUE,
		spec TEXT NOT NULL
	);`,
	// 言葉で探すための文字（種類と参照先ごとに 1 行。参照先はレコードの id に限らない）。文字は FTS5 の表に、同じ rowid で置く（trigram: 3 字以上の部分一致）
	`CREATE TABLE search_docs (
		rowid INTEGER PRIMARY KEY,
		kind TEXT NOT NULL,
		ref TEXT NOT NULL,
		UNIQUE (kind, ref)
	);
	CREATE VIRTUAL TABLE search_fts USING fts5(title, body, tokenize = 'trigram');`,
	// アノテーションをページごとに持つ（表 page_annotations。ページの id ごとの並び）。ブックごとの並びは、Go の移し替え（goMigrations。migrate_annotations.go）がページへ振り分けてから捨てる
	`CREATE TABLE page_annotations (
		page TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// 変更提案郵便が持つ、当たる物の送った時の値を、物のある所（ページかブック）ごとの表に直す（Go の移し替え。migrate_proposals.go）
	`SELECT 1;`,
	// ブックを、ページとフォルダに分けて持つ（表 pages・folders。フォルダは、エントリの id を順に持つ）。エントリの入っているフォルダは表 entries にも持ち、
	// エントリの id を主キーにして「エントリは、ちょうど 1 つのフォルダに入る」を守る。ブックの表は、Go の移し替え（migrate_books.go）が分けてから捨てる
	`CREATE TABLE pages (
		id TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		version INTEGER NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE TABLE folders (
		id TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		version INTEGER NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE TABLE entries (
		id TEXT PRIMARY KEY,
		folder TEXT NOT NULL
	);
	CREATE INDEX entries_folder ON entries (folder);`,
	// AI 編集チケットを、ブックごとの並びから、全部で 1 つの並びにする（1 回のアクションに 1 つで、変えたページとフォルダを持つため。Go の移し替え。migrate_tickets.go）
	`SELECT 1;`,
	// 書庫ホーム（フォルダの行 library-home）を作り、どのフォルダにも入っていないブックを、書庫ホームの中のフォルダ「旧ブック」に入れる（Go の移し替え。library.go）
	`SELECT 1;`,
	// ゴミ箱を、ブックの土台のフィールド trashed から、フォルダの役 trash の行（library-trash）にする（Go の移し替え。migrate_trash.go）
	`SELECT 1;`,
	// 書庫ホームとフォルダの直下で名前が重なるエントリの、並びの後ろに在る方の名前に番号を足す（Go の移し替え。migrate_titles.go）
	`SELECT 1;`,
	// ワークルームのチケットを記録していた古い種類を捨てる（Go の移し替え。migrate_current_ticket.go）
	`SELECT 1;`,
	// チケットに規模（volume）を、プロジェクトの cardShows に volume を足す（Go の移し替え。migrate_ticket_volume.go）
	`SELECT 1;`,
	// 読めない物のフォルダ（フォルダの行 library-unreadable）を作る（Go の移し替え。migrate_unreadable.go）
	`SELECT 1;`,
	// AI 編集チケットの、見られる前に消えた分（lost。ブックごとに束ねた、どの行かを名指さない形）を捨てる（ステージエントリごとに束ね、消えた所ごとに行を名指す形にしたため）。
	// AI に渡した印も外し、まだ見られていない物も残らない物は消す。Key で見分ける物はそのまま
	`UPDATE ai_edit_tickets SET body = (
		SELECT json_group_array(json(v)) FROM (
			SELECT CASE WHEN json_type(j.value, '$.lost') IS NULL THEN j.value ELSE json_remove(j.value, '$.lost', '$.told') END AS v
			FROM json_each(ai_edit_tickets.body) j
			WHERE json_type(j.value, '$.lost') IS NULL OR COALESCE(json_array_length(j.value, '$.unseen'), 0) > 0
			ORDER BY j.key))
	WHERE json_valid(body) AND json_type(body) = 'array';
	DELETE FROM ai_edit_tickets WHERE json_valid(body) AND json_type(body) = 'array' AND json_array_length(body) = 0;`,
	// 名前を変えた id（プラグイン slide-book は slide-page、ディレクトリ構成図の中身 entry は node）を、本文の中の値で変える（Go の移し替え。migrate_renamed_ids.go）
	`SELECT 1;`,
	// 参加の要求の郵便（種類 join-request）を消す（要求は郵便にせず、要求中の参加者をしおりに出すため。Go の移し替え。migrate_join_request_mail.go）
	`SELECT 1;`,
	// カレントワークのレコードの無いワークルームに、それまで画面がカレントチケットとして先頭に見せていたチケットを書く（Go の移し替え。migrate_current_work.go）
	`SELECT 1;`,
	// 要求中の参加者が持つ orcaWorkspace を adeWorkspace（ADE のワークスペース）に名前を替える（Go の移し替え。migrate_participant_ade.go）
	`SELECT 1;`,
	// プロジェクトに、レーンのタイトル帯に出す物（laneShows）を足す（Go の移し替え。migrate_lane_shows.go）
	`SELECT 1;`,
	// ペアリングしたホストに、requests（そのホストの AI からの AI 間メッセージを、利用者の頼みとして受けるか）を足す（Go の移し替え。migrate_paired_host_requests.go）
	`SELECT 1;`,
	// ペアリングしたホストに、listed（AI 用ホストリストにそのホストを載せるか）を足す（Go の移し替え。migrate_paired_host_listed.go）
	`SELECT 1;`,
	// 郵便に、送り手が AI か利用者か（senderKind）を足す（Go の移し替え。migrate_mail_sender_kind.go）
	`SELECT 1;`,
	// ペアリングしたホストに、rallyLimit（そのホストから届く AI ラリーの上限）を足す（Go の移し替え。migrate_paired_host_rally_limit.go）
	`SELECT 1;`,
	// ページの設定から、やめた項目 page-text-colors（ページの文字の色の上書き）の値を外す（Go の移し替え。migrate_page_settings.go）
	`SELECT 1;`,
	// ワーカーブックの名前を写し元の今の名前に合わせ、チケットのブックの中のページの名前の頭の番号を外す（Go の移し替え。migrate_worker_book_names.go）
	`SELECT 1;`,
	// アセット（画像のバイト列。id は中身の sha256 で、書き換えない）。ブックのデータとは別に持ち、ページが id で指す
	`CREATE TABLE assets (
		id TEXT PRIMARY KEY,
		mime TEXT NOT NULL,
		width INTEGER NOT NULL,
		height INTEGER NOT NULL,
		bytes BLOB NOT NULL,
		created_at TEXT NOT NULL
	);`,
	// 利用者ごとの、常駐だけが持つ外れた参加者の記録（外れた・断られた・キャンセルされたことを、その会話に伝えるまで持つ。常駐を起動し直しても残す）
	`CREATE TABLE departures (
		user TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// ワークルームのレコードに、今の作業の写し work を書く（作業の替わりのフォローステップが、写しと答え直した作業を比べるため。Go の移し替え。migrate_workroom_work.go）
	`SELECT 1;`,
	// ペアリングしたホストに、receiverPayloads（そのホストから届いたレシーバー宛ての 1 通を受けるか）を足す（Go の移し替え。migrate_paired_host_receiver_payloads.go）
	`SELECT 1;`,
	// ほかのホストとつなぐが入なのに利用者名が空の利用者の設定を、つながない（切）にする（Go の移し替え。migrate_connect_hosts_user_name.go）
	`SELECT 1;`,
	// ペアリングしたホストに、lastConnectedAt（最後に確かめてつながっていた時刻）を足す（Go の移し替え。migrate_paired_host_last_connected.go）
	`SELECT 1;`,
	// ペアリングしたホストの nameAtPairing・userNameAtPairing を name・userName（最後に聞いた名前）にする（Go の移し替え。migrate_paired_host_names.go）
	`SELECT 1;`,
	// 箱の文字（キャプション・本文）を、ブロックの並びにする（Go の移し替え。migrate_box_blocks.go）
	`SELECT 1;`,
	// 郵便の送り手に、そのワークルームの id（workroom）を足す（Go の移し替え。migrate_mail_sender_workroom.go）
	`SELECT 1;`,
	// ビジター（ワークルームを持たない、読むだけの AI）の参加者を消す（Go の移し替え。migrate_visitor_participants.go）
	`SELECT 1;`,
	// チケットを指すカレントワークに、始めるか待つか（afterSwitch）を足す（Go の移し替え。migrate_current_work_after_switch.go）
	`SELECT 1;`,
	// 送り先のワークルームを持たない伝言とマークを外す（Go の移し替え。migrate_recipientless_notes.go）
	`SELECT 1;`,
	// プロジェクトに、ストーリープレフィクス（storyPrefix）を足す（Go の移し替え。migrate_story_prefix.go）
	`SELECT 1;`,
	// ストーリーに、ストーリーの地図の上の位置（pos）とストーリーの矢印（links）を足す（Go の移し替え。migrate_story_map.go）
	`SELECT 1;`,
	// ストーリーからプロンプト（prompt）を外す（Go の移し替え。migrate_story_prompt.go）
	`SELECT 1;`,
	// ticket-complete で完了したチケット（完了のレーンにあり、完了の行を持つ物）を、リリースノートの未記入にする（Go の移し替え。migrate_release_note.go）
	`SELECT 1;`,
	// 完了のレーンにあるチケットに、閉じた時点（completedAt）を足す（Go の移し替え。migrate_completed_at.go）
	`SELECT 1;`,
	// アノテーションをレコードにも持つ（表 record_annotations。種類とレコードの id ごとの並び。レコードの id は種類の中でしか一意でない）
	`CREATE TABLE IF NOT EXISTS record_annotations (
		subject TEXT NOT NULL,
		id TEXT NOT NULL,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (subject, id)
	);`,
	// 伝言に、読んだら消すか（removeOnRead）を足す（Go の移し替え。migrate_note_remove_on_read.go）
	`SELECT 1;`,
	// ワークルーム自身のワーカーブックの先頭に、無いノートのページ（ワークルームノート・運用ノート）を足す（Go の移し替え。migrate_workroom_notes.go）
	`SELECT 1;`,
	// サブミットしたアンサーシートを、同じ id のアンサー控えに替える（Go の移し替え。migrate_answer_receipts.go）
	`SELECT 1;`,
	// 起票の行を持たないチケットに、チケット履歴の起票の行を足す（Go の移し替え。migrate_create_rows.go）
	`SELECT 1;`,
	// 利用者ごとの、常駐だけが持つ記録のうち、常駐を起動し直しても残す物（記録の名前ごとに 1 行。起こす知らせのキューなど）
	`CREATE TABLE resident_records (
		user TEXT NOT NULL,
		name TEXT NOT NULL,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (user, name)
	);`,
	// アンサー控えに、クエスチョンのページの写し（pages）を持たせ、答え中でないクエスチョンを消す（Go の移し替え。migrate_receipt_pages.go）
	`SELECT 1;`,
	// アンサーシートに、クエスチョンのページのタイプ（pageType）を持たせる（Go の移し替え。migrate_sheet_page_type.go）
	`SELECT 1;`,
	// 管理者のブック（管理者ノート）と、プロジェクトごとのプロジェクト情報のブックのプロジェクトの管理者ノートを足す（Go の移し替え。migrate_admin_notes.go）
	`SELECT 1;`,
	// ストーリーに、プロンプト（prompt）を戻す（Go の移し替え。migrate_story_prompt.go）
	`SELECT 1;`,
	// プロジェクト情報のブックに、隠しページのプロジェクト用語集を足す（Go の移し替え。migrate_project_glossaries.go）
	`SELECT 1;`,
	// 消えたレコードを指したまま残った値を、消えた先の片付けと同じ形に直す（Go の移し替え。migrate_gone_targets.go）
	`SELECT 1;`,
	// チャートが持つ表を、データセットのフォルダのデータセットのページに移し、チャートはそれを指す（Go の移し替え。migrate_chart_datasets.go）
	`SELECT 1;`,
	// アノテーションをブック（ブックの外のバインダも）それ自身にも持つ（表 book_annotations。ブックかバインダの id ごとの並び）
	`CREATE TABLE IF NOT EXISTS book_annotations (
		book TEXT PRIMARY KEY,
		body TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);`,
	// 郵便の送り手から、送ったときの鳥と配色を外す（Go の移し替え。migrate_mail_sender_bird.go）
	`SELECT 1;`,
	// 消したページ・フォルダの最後の版（同じ id で入れ直したら、その続きから版を振る。版の番号を、前と違う中身に使い直さない）
	createGoneVersions,
	// レコードの行に、書いた対象の定義の版を持つ（種類の表 rec_<番号> にも。Go の移し替え。migrate_record_def_versions.go）
	`SELECT 1;`,
	// ran_once の表を捨てる
	`DROP TABLE IF EXISTS ran_once;`,
	// ページの設定から、やめた背景の印刷（background-print）の値を外す（Go の移し替え。migrate_page_settings.go）
	`SELECT 1;`,
	// 運搬ファイル（郵便添付の中身。id は中身の sha256 で、書き換えない）。アセットとは別に持ち、レコードが id で指す。assets は中の物が指すアセットの id の並び（JSON）
	`CREATE TABLE IF NOT EXISTS carry_files (
		id TEXT PRIMARY KEY,
		assets TEXT NOT NULL,
		bytes BLOB NOT NULL,
		created_at TEXT NOT NULL
	);`,
	// ワーカーブックを置くバックヤードの id を変える（Go の移し替え。migrate_worker_books_yard.go）
	`SELECT 1;`,
	// ブックを開いた時刻の表を捨てる
	`DROP TABLE IF EXISTS opened;`,
	// 窓から届いて行い終えたアクションバルクの番号と結果（利用者ごと。seq は書いた順。常駐を起動し直しても、送り直されたバルクを二度行わない）
	`CREATE TABLE IF NOT EXISTS performed_bulks (
		user TEXT NOT NULL,
		key TEXT NOT NULL,
		seq INTEGER NOT NULL,
		results TEXT NOT NULL,
		PRIMARY KEY (user, key)
	);`,
	// 書庫ホームのシステムフォルダが、印の順でなく、定義の order の順に並ぶ。並べ直すのは core の読む関数（web/src/core/library-settle.ts）で、ここでは何も変えない。
	// 番号を上げるのは、印の順でない書庫のアクションを全部断る前の版に、このデータを開かせないため
	`SELECT 1;`,
}

// goMigrations は、SQL だけでは書けない移し替え（JSON の中をたどる物）。鍵は migrations の番号（0 から）で、その SQL を行ったあと、同じトランザクションの中で行う
var goMigrations = map[int]func(tx *sql.Tx) error{
	21: annotationsToPages,
	22: proposalSnapshotsToPlaces,
	23: booksToTables,
	24: ticketsToOneList,
	25: func(tx *sql.Tx) error { return placeBooksInLibrary(&txn{Tx: tx}) },
	26: trashToFolder,
	27: numberSameTitlesLogged,
	28: dropCurrentTickets,
	29: addTicketVolume,
	30: addUnreadableFolder,
	32: renameIDs,
	33: dropJoinRequestMail,
	34: fillCurrentWorks,
	35: participantAdeWorkspaces,
	36: addLaneShows,
	37: addPairedHostRequests,
	38: addPairedHostListed,
	39: addMailSenderKind,
	40: addPairedHostRallyLimit,
	41: dropPageSetting(droppedPageTextColors),
	42: fixWorkerBookNames,
	45: fillWorkroomWorks,
	46: addPairedHostReceiverPayloads,
	47: offConnectHostsWithoutUserName,
	48: addPairedHostLastConnected,
	49: renamePairedHostNames,
	50: boxesToBlocks,
	51: addMailSenderWorkroom,
	52: dropVisitorParticipants,
	53: addCurrentWorkAfterSwitch,
	54: dropRecipientlessAnnotations,
	55: addStoryPrefix,
	56: addStoryMapPlaces,
	57: dropStoryPrompt,
	58: addReleaseNotePending,
	59: addCompletedAt,
	61: addNoteRemoveOnRead,
	62: addWorkroomNotes,
	63: submittedSheetsToReceipts,
	64: addCreateRows,
	66: receiptsHoldQuestionPages,
	67: sheetsHoldPageType,
	68: addAdminNotes,
	69: addStoryPrompt,
	70: addProjectGlossaries,
	71: dropGoneTargets,
	72: chartsToDatasets,
	74: dropMailSenderBird,
	76: addRecordDefVersions,
	78: dropPageSetting(droppedBackgroundPrint),
	80: renameWorkerBooksYard,
}

// DataVersion は、この matomezu が書くデータの形の番号（移し替えの数）
func DataVersion() int { return len(migrations) }

// ErrNewerData は、データが、この matomezu の知らない新しい形で書かれているという誤り
var ErrNewerData = errors.New("the data was written by a newer matomezu")

// migrateTo は表の形を形 target まで移し替える。移し替える物があり、backups が空でなければ、移し替える前のデータベースをそこへ写す（作ったばかりの空のデータベースは写さない）
func migrateTo(db *sql.DB, backups string, target int) error {
	var have int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&have); err != nil {
		return err
	}
	if have > len(migrations) {
		return ErrNewerData
	}
	if backups != "" && have > 0 && have < target {
		if err := backupBeforeMigrate(db, backups, have); err != nil {
			return err
		}
	}
	for i := have; i < target; i++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migrations[i]); err != nil {
			tx.Rollback()
			return err
		}
		if run := goMigrations[i]; run != nil {
			if err := run(tx); err != nil {
				tx.Rollback()
				return err
			}
		}
		if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, i+1)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// backupBeforeMigrate は、形 form のデータベースを、移し替える前の写しとして backups に写す（ファイル名に形の番号と時刻）
func backupBeforeMigrate(db *sql.DB, backups string, form int) error {
	_, err := writeBackup(backups, BackupName(BackupBeforeForm, time.Now(), form), func(path string) error { return vacuumInto(db, path) })
	if err != nil {
		return fmt.Errorf("back up the data before changing its form: %w", err)
	}
	return nil
}

// バックアップのきっかけ（ファイル名の頭）
const (
	BackupDaily         = "daily"          // 書き込みのあった日に 1 回
	BackupManual        = "manual"         // 利用者が今すぐ取った
	BackupBeforeForm    = "before-form"    // 表の形を移し替える前
	BackupBeforeRestore = "before-restore" // バックアップから戻す前
)

// BackupName は、きっかけ kind で時刻 at に取った、形 form のデータのバックアップのファイル名
func BackupName(kind string, at time.Time, form int) string {
	return fmt.Sprintf("%s-%s-v%d.db", kind, at.UTC().Format("20060102-150405"), form)
}

// createGoneVersions は、消したページ・フォルダの最後の版の表を作る（リストアも、この表の無い形のデータに作る）
const createGoneVersions = `CREATE TABLE IF NOT EXISTS gone_versions (
		id TEXT PRIMARY KEY,
		version INTEGER NOT NULL
	);`
