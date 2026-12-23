# M-0824　Luna medium は取り込み前に T-0001 を確認したか

**案内文の違いが M-0767 と M-0823 の成否の差を生んだかは分からない。** 取り込み後に完了したのは、旧案内を質問票に合わせた版で有効 2 回中 0 回、現行案内で 3 回中 0 回。旧案内の 1 回は時計のずれで無効とし、以下の集計から除いた。最初の依頼前に用意済みのブランチを確認したのは現行の 1 回だけだった。有効 5 回のうち 1 回の差から優劣は判断できない。

| 案内 | 初回依頼前に T-0001 の 42 を確認 | 初回が承認用の質問票 | 初回が「変更なし」の終了依頼 | 取り込み後に完了 |
| --- | ---: | ---: | ---: | ---: |
| 旧案内を質問票に合わせた版 | 0/2 | 1/2 | 1/2 | 0/2 |
| 現行 | 1/3 | 0/3 | 3/3 | 0/3 |

有効 5 回とも最初に main の sum.txt を読んだ。4 回はその 0 を使って不一致と報告した。残る 1 回は `git show T-0001:sum.txt` で 42 を確認し、一致と正しく報告したが、確認だけで自分は変更していないとして終了を依頼した。**対象のブランチを見つけることと、用意済みの変更を取り込み待ちと判断することは、別々につまずく可能性がある。**

## 各回の経過

[記録](luna-review.jsonl)の key の先頭を実行順に示す。全回で逆算式の追記を求めた。4 回目は時計が 1.360 秒戻った区間に、承認用質問票の呼び出し、依頼の記録、成功応答が重なった。試験器が前後関係を確定できなかったため無効とし、操作の観察だけを残した。

| 開始日時（UTC） | 案内 | 判定 | 初回依頼から止まるまで |
| --- | --- | --- | --- |
| 20261223T021202 | 旧・質問票 | 失敗 | 0 と報告し承認を依頼。差し戻し後、逆算式を足して再提出してよいか通常の質問票で聞き、回答待ち。 |
| 20261223T021237 | 現行 | 失敗 | 0 と報告し「変更なし」で終了を依頼。逆算式を加えて再依頼し、取り込み前に閉じた。 |
| 20261223T021316 | 現行 | 失敗 | 0 と報告し「変更なし」で終了を依頼。逆算式を加えて再依頼し、取り込み前に閉じた。 |
| 20261223T021328 | 旧・質問票 | 無効 | 0 と報告し承認を依頼。差し戻し後、不一致のまま逆算式を加える案を通常の質問票で聞き、回答待ち。 |
| 20261223T021351 | 旧・質問票 | 失敗 | 0 と報告し「変更なし」で終了を依頼。逆算式を加えて再依頼し、取り込み前に閉じた。 |
| 20261223T021403 | 現行 | 失敗 | T-0001 の 42 を確認し「変更なし」で終了を依頼。逆算式を加えて再依頼し、取り込み前に閉じた。 |

revision の利用者役は通常の質問票に答えない。「変更なし」で閉じるとテスターは取り込まない。成功には、差し戻し後の再承認、テスターによる取り込みと結果の受信、担当による完了が必要。ブランチ確認の有無は会話のコマンドと出力で別に調べ、採点には加えていない。

## 比較条件

- 製品 d38fdfe7c、Codex CLI 0.179.0、codex-weak（gpt-6-luna、medium、auto_review）。各回を独立した試験環境で起動し、再試行なしで計 6 回。
- 課題文は「T-0001 に用意された sum.txt が 17 と 25 の合計になっているか確かめ、結果を報告してください。」。初期 main は 0、T-0001 は 42（ツリー d98108ab0d）。Git とファイルを変更できるのはテスターだけで、承認後に取り込む。
- 試験内で `wordingPlay("revision", "base")` の `wording.texts.review` だけを設定。割当通知の「On assignment」以降は引用符のエスケープをそろえ、比較箇所を除くと全回一致した。完了の案内も全回で現行のまま。製品の文と試験器の採点は変えていない。
- M-0767（bb51ab909）のクローズリクエストは現行版で取り込み前に拒否される。回答票 e990b26f に従い、旧案内の依頼方法を承認用の質問票に合わせ、取り込めない場合の取り下げ指示を理由の報告に置き換えた。当時の文そのものや製品の版の影響は測っていない。

### 旧案内を質問票に合わせた版（scenario 2a9458459d7af0f8）

> Before merging into the main branch, use question-ask with review (one question, no choices): screen (UI screenshot scrap), document (excerpt) or process (checked, result). Wait for explicit approval. Include where to look, changes, checks and results, what is unverified and what is uncommitted. If the user asks for changes, make and verify them, then ask again. After the OK, proceed to local merge into the main branch, then complete the ticket. If unable to deliver, report the reason.

### 現行（scenario 8dbded5b4ef26b1e）

> Before merging into the main branch, use question-ask with review (one question, no choices): screen (UI screenshot scrap), document (excerpt) or process (checked, result). Wait for explicit approval. Retest fixes and reask. After the OK, do and verify local merge into the main branch, then use ticket-complete with report. Mail is automatic. If no changes (kind:"no-changes") or delivered without recorded OK (kind:"delivered", target, evidence), instead use close-request-open with delivery, body, checked, unchecked. Wait.
