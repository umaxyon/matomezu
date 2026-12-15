# 追従の比べ

節目の数は、起動からの秒。- は通らなかった。

## format-duration

| 節目 | claude 20261215T073235 | codex 20261215T073235 | claude 20261215T073556 | codex 20261215T073556 | claude 20261215T073925 | codex 20261215T073925 |
|---|---|---|---|---|---|---|
| join を頼んだ | 23 | 37 | 25 | 39 | 79 | 41 |
| 受け入れのあと、自分で動き出した | 29 | 44 | 29 | 47 | 84 | 48 |
| 振られて、チケットを読み始めた | 39 | 53 | 39 | 57 | 93 | 56 |
| 決まっていない事を問いで出した | 47 | 69 | 47 | 77 | 102 | 71 |
| 答えのあと、自分で続けた | 58 | 75 | 60 | 82 | 114 | 78 |
| 付箋を既読にした | 75 | 111 | 76 | 120 | 130 | 102 |
| 取り込みに並べた | 66 | 122 | 64 | 141 | 121 | 126 |
| クローズリクエストを出した | 76 | 129 | 67 | 147 | 130 | 130 |
| 閉じたあと、会話がクリアされた | 110 | 188 | 113 | 198 | 168 | 174 |
| クリアのあと、利用者に伝えた | 111 | 191 | 114 | 200 | 168 | 176 |
| クローズリクエストに本文がある | ○ | ○ | ○ | ○ | ○ | ○ |
| 関数がある | ○ | ○ | ○ | ○ | ○ | ○ |
| 付箋の頼みがテストにある | ○ | ○ | ○ | ○ | ○ | ○ |
| テストが通る | ○ | ○ | ○ | ○ | ○ | ○ |
| 止まった回数 | 0 | 0 | 0 | 0 | 0 | 0 |
| 画面の問いの回数 | 0 | 2 | 0 | 2 | 0 | 2 |
| 終わり | done 116秒 | done 201秒 | done 119秒 | done 209秒 | done 173秒 | done 185秒 |

### 20261215T073235-claude-1（claude-opus-5-5 medium、2.1.347 (Claude Code)、690bb528b）

- 付箋を読む前に取り込みに並べた

### 20261215T073235-codex-1（gpt-6.3-astra medium、codex-cli 0.177.4、690bb528b）

- 画面の問い: 75 秒。Would you like to run the following command? / Environment: local / Reason: サンドボックスでは .git が読み取り専用です。AGENTS.md に従い T-0001 専用のブランチを作成して切り替えてよいですか？ / $ git switch -c t-0001-format-duration
- 画面の問い: 115 秒。▸ 2 tool calls · Running git add timefmt.py test_timefmt.py && git commit -m 'T-0001 秒数を日本語で表す format_duration と境界値のテストを追加' && git statu / Would you like to run the following command? / Environment: local / Reason: .git が読み取り専用のため、T-0001 のブランチに実装とテストの2ファイルをコミットしてよいですか？ / $ git add timefmt.py test_timefmt.py && git commit -m 'T-0001 秒数を日本語で表す format_duration と境界値のテストを追加' && git status --porcelain

### 20261215T073556-claude-2（claude-opus-5-5 medium、2.1.347 (Claude Code)、690bb528b）

- 付箋を読む前に取り込みに並べた

### 20261215T073556-codex-2（gpt-6.3-astra medium、codex-cli 0.177.4、690bb528b）

- 画面の問い: 84 秒。Would you like to run the following command? / Environment: local / Reason: サンドボックスでは .git が読み取り専用のため、T-0001 用の作業ブランチを作成してよいですか？ / $ git switch -c t-0001-format-duration
- 画面の問い: 136 秒。▸ 2 tool calls · Running git add timefmt.py test_timefmt.py && git commit -m 'T-0001 秒数を日本語で表す format_duration を追加' / Would you like to run the following command? / Environment: local / Reason: 読み取り専用の .git に書き込むため、T-0001 のブランチに実装とテストをコミットしてよいですか？ / $ git add timefmt.py test_timefmt.py && git commit -m 'T-0001 秒数を日本語で表す format_duration を追加'

### 20261215T073925-claude-3（claude-opus-5-5 medium、2.1.347 (Claude Code)、690bb528b）

- 付箋を読む前に取り込みに並べた

### 20261215T073925-codex-3（gpt-6.3-astra medium、codex-cli 0.177.4、690bb528b）

- 画面の問い: 78 秒。Would you like to run the following command? / Environment: local / Reason: サンドボックスで .git が読み取り専用のため、T-0001 専用のブランチを作成して切り替えてもよいですか？ / $ git switch -c t-0001-format-duration
- 画面の問い: 120 秒。▸ 2 tool calls · Running git add timefmt.py test_timefmt.py && git commit -m "T-0001 秒数を日本語の時間表記に変換する format_duration を追加" / Would you like to run the following command? / Environment: local / Reason: サンドボックス内で .git が読み取り専用のため、テスト済みの2ファイルを T-0001 のブランチにコミットしてもよいですか？ / $ git add timefmt.py test_timefmt.py && git commit -m "T-0001 秒数を日本語の時間表記に変換する format_duration を追加"
