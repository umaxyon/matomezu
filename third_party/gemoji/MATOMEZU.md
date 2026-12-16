# gemoji の写し

絵文字の短い名前は [github/gemoji](https://github.com/github/gemoji/tree/fadaeaf1f1a9be82b321316a6c5502e43138b2f6) から取る。MIT ライセンス（LICENSE）。

- emoji.json は上流の db/emoji.json をそのまま写した物。scripts/emoji.ts が emoji で照合し、aliases を並べて画面の表に入れる。
- 更新時は同じコミットから db/emoji.json と LICENSE を写し、上のリンクを更新する。名前の先頭は入力候補に出るので、並びの変化も確認する。
