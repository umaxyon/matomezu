# ホストをまたぐ取り込みの決め

ほかのホストの AI と組んで作業するときの、main へ入れる決め（規約 `conventions/workflow.md` の「コミット」）。各ホストの管理者が send_message で決め、変えたらここを直す。

## キューを持つホスト

- WSL の開発のホスト（管理者は main_manager）

## キューを持たないホスト

- Mac のホスト（mac_uma@…MacBook-Air.local。ワークルーム mac_work など）

## キューを持たないホストからの渡し方

1. worktree のブランチにコミットし、main の最新（origin/main）を取り込んでから、ブランチを origin に push する（決まりは workflow.md の「コミット」）
2. キューを持つホストの管理者（main_manager）に send_message で、ブランチ名・先頭のコミット・流したテストを知らせる
3. main_manager がブランチをキューを持つホストの worktree に出して merge-request.ts で並べ、結果を返す
4. 入ったら、渡した側は origin/main を取り込む
