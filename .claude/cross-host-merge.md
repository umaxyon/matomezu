# ホストをまたぐ取り込みの決め

ほかのホストの AI と組んで作業するときの、integration へ入れる決め（規約 `conventions/workflow.md` の「コミット」）。各ホストの管理者が send_message で決め、変えたらここを直す。

## integration を持つホスト

- WSL の開発のホスト（管理者は main_manager）

## integration を持たないホスト

- Mac のホスト（mac_uma@…MacBook-Air.local。ワークルーム mac_work など）

## integration を持たないホストからの渡し方

1. worktree のブランチにコミットし、`git fetch origin integration:integration` のあと `bun scripts/merge-request.ts --sync` で integration の最新を取り込んでから、`git log --format='%ae %ce' origin/integration..HEAD | sort -u` に umaxyon のメールだけが出るのを見て、ブランチを origin に push する（違うメールが出たら、push せずに main_manager に知らせる。決まりは workflow.md の「コミット」）
2. integration を持つホストの管理者（main_manager）に send_message で、ブランチ名・先頭のコミット・チケット・最後の取り込みの頼みか・流したテストを知らせる
3. main_manager がブランチを integration を持つホストの worktree に出して、`merge-request.ts --ticket <チケット> [--done] --host <ホスト> --workroom <ワークルーム>` で並べる。入った・落ちたなどの結果も、テスターが落ちたと知らせるのも、渡した側のワークルームへテスターが送る
4. 入ったと届いたら、渡した側は手順 1 と同じに integration を取り込む

## integration を持つホストから、確かめだけを頼むとき

Mac でしか流せないテスト（WebKit の e2e など）を、integration へ入れる前に流してもらうとき。WebKit の e2e をいつ流すかと、落ちたときの扱いは、workflow.md の「テスト」のとおり。

1. 確かめる作業のブランチだけを origin に push する（main と integration は push しない）
2. 頼む側の担当が mac_work に send_message で、ブランチ名・先頭のコミット・流すテストを知らせる。受けた側は流して結果を返し、直しもコミットもしない
3. integration へ入れるのは、頼んだ側が自分の merge-request.ts で行う。入ったら origin のブランチを消す
