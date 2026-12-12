# 描き方の指針の比べ

書いた時刻: 2026-12-12T17:03:56.580Z。数は「平均 / 最悪」。overlaps〜reenters は少ないほど、typeOk〜paperUse は多いほど良い。
お題 tune は指針を直すのに使った物、check は確かめるだけの物。差し込みは中身のハッシュ（指針の文を直すと別の行）。製品から届くが × の行は、頼みの文の前後など製品が差し込めない所を使う（効き目の上限を測る物）。全文を取ったは、actions で図面のタイプの全文（指針はここ）を取った回。

| プログラム | モデル | effort | モード | ストラテジ | 差し込み | 製品から届く | お題 | 回数 | 全文を取った | overlaps | truncated | crossings | crossesBox | edgeRuns | endText | reenters | typeOk | words | linesOk | nestOk | paperUse | 呼んだ回数 | 秒 | USD |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| claude | haiku |  | default | choose-v1 | 72b107935fb8 | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.15 / 0 | 11.67 | 29.33 | 0.01 |
| claude | haiku |  | default | choose-v1 | 72b107935fb8 | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 1.33 / 4 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.33 / 0 | 15.67 | 66.33 | 0.02 |
| claude | haiku |  | default | choose-v2 | 3757cc5b670d | ○ | check | 3 | 2/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.33 / 1 | 0 / 0 | 1 / 1 | 0.87 / 0.60 | 1 / 1 | 1 / 1 | 0.43 / 0 | 12.33 | 35 | 0.01 |
| claude | haiku |  | default | choose-v2 | 3757cc5b670d | ○ | tune | 3 | 2/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.15 / 0 | 10.33 | 28.67 | 0.01 |
| claude | haiku |  | default | guide-v1 | 21ca3835ace1 | ○ | check | 1 | 1/1 | 1 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.88 / 0.88 | 1 / 1 | 0.58 / 0.58 | 27 | 149 | 0.04 |
| claude | haiku |  | default | guide-v1 | 21ca3835ace1 | ○ | tune | 2 | 2/2 | 0.50 / 1 | 0 / 0 | 1.50 / 2 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.86 / 0.73 | 1 / 1 | 0.65 / 0.48 | 13.50 | 80 | 0.02 |
| claude | haiku |  | default | guide-v1 | 21ca3835ace1 |  | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.89 / 0.67 | 1 / 1 | 0.55 / 0.36 | 12.33 | 195 | 0.02 |
| claude | haiku |  | default | none | 4f53cda18c2b | ○ | check | 4 | 3/4 | 0.75 / 3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.50 / 1 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.32 / 0 | 12.50 | 41.75 | 0.01 |
| claude | haiku |  | default | none | 4f53cda18c2b | ○ | tune | 5 | 4/5 | 1.20 / 4 | 0 / 0 | 1.20 / 3 | 0 / 0 | 0 / 0 | 0.40 / 1 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.37 / 0 | 13 | 48.80 | 0.02 |
| claude | haiku |  | default | none | 4f53cda18c2b |  | tune | 3 | 1/3 | 0 / 0 | 0 / 0 | 1 / 3 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 2 | - | 0.93 / 0.80 | 0.78 / 0.33 | 1 / 1 | 0.48 / 0.27 | 16.67 | 59.67 | 0.02 |
| claude | sonnet |  | default | choose-v1 | 72b107935fb8 | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 0.87 / 0.60 | 1 / 1 | 1 / 1 | 0.36 / 0 | 10.33 | 102.33 | 0.17 |
| claude | sonnet |  | default | choose-v1 | 72b107935fb8 | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.12 / 0 | 8.33 | 26 | 0.15 |
| claude | sonnet |  | default | choose-v2 | 3757cc5b670d | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 0.80 / 0.40 | 1 / 1 | 1 / 1 | 0.41 / 0 | 12.33 | 47.33 | 0.18 |
| claude | sonnet |  | default | choose-v2 | 3757cc5b670d | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.11 / 0 | 10.33 | 29.67 | 0.17 |
| claude | sonnet |  | default | guide-v1 | 21ca3835ace1 | ○ | check | 1 | 1/1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.82 / 0.82 | 21 | 95 | 0.39 |
| claude | sonnet |  | default | guide-v1 | 21ca3835ace1 | ○ | tune | 2 | 2/2 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.84 / 0.78 | 1 / 1 | 0.75 / 0.69 | 18 | 74.50 | 0.31 |
| claude | sonnet |  | default | guide-v1 | 21ca3835ace1 |  | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.78 / 0.33 | 1 / 1 | 0.51 / 0.26 | 18.33 | 59.33 | 0.26 |
| claude | sonnet |  | default | none | 4f53cda18c2b | ○ | check | 4 | 4/4 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 0.90 / 0.60 | 1 / 1 | 1 / 1 | 0.50 / 0 | 15.75 | 51.50 | 0.24 |
| claude | sonnet |  | default | none | 4f53cda18c2b | ○ | tune | 5 | 5/5 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 0.94 / 0.78 | 1 / 1 | 0.42 / 0 | 13 | 49.80 | 0.24 |
| claude | sonnet |  | default | none | 4f53cda18c2b |  | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.38 / 0.29 | 16.33 | 54.33 | 0.26 |
| codex | gpt-6.3-astra | high | default | choose-v1 | 72b107935fb8 | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.23 / 0 | 11.33 | 72.67 | - |
| codex | gpt-6.3-astra | high | default | choose-v1 | 72b107935fb8 | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 0.22 / 0 | 12.67 | 89.67 | - |
| codex | gpt-6.3-astra | high | default | choose-v2 | 3757cc5b670d | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 0.87 / 0.60 | 1 / 1 | 1 / 1 | 0.50 / 0 | 11.33 | 74 | - |
| codex | gpt-6.3-astra | high | default | choose-v2 | 3757cc5b670d | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 0.20 / 0 | 12 | 78 | - |
| codex | gpt-6.3-astra | high | default | guide-v1 | 21ca3835ace1 | ○ | check | 1 | 1/1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.82 / 0.82 | 27 | 154 | - |
| codex | gpt-6.3-astra | high | default | guide-v1 | 21ca3835ace1 | ○ | tune | 2 | 2/2 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.89 / 0.78 | 1 / 1 | 0.80 / 0.79 | 29.50 | 148 | - |
| codex | gpt-6.3-astra | high | default | guide-v1 | 21ca3835ace1 |  | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.78 / 0.33 | 1 / 1 | 0.75 / 0.69 | 18.67 | 105 | - |
| codex | gpt-6.3-astra | high | default | none | 4f53cda18c2b | ○ | check | 4 | 4/4 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 0.90 / 0.60 | 1 / 1 | 1 / 1 | 0.57 / 0 | 18.75 | 109.50 | - |
| codex | gpt-6.3-astra | high | default | none | 4f53cda18c2b | ○ | tune | 5 | 5/5 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 1 / 1 | 0.96 / 0.78 | 1 / 1 | 0.45 / 0 | 14.60 | 97.40 | - |
| codex | gpt-6.3-astra | high | default | none | 4f53cda18c2b |  | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.78 / 0.33 | 1 / 1 | 0.65 / 0.56 | 17 | 95.33 | - |
| codex | gpt-6.3-astra | low | default | choose-v1 | 72b107935fb8 | ○ | check | 3 | 2/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.15 / 0 | 12 | 55 | - |
| codex | gpt-6.3-astra | low | default | choose-v1 | 72b107935fb8 | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.22 / 0 | 7.67 | 49 | - |
| codex | gpt-6.3-astra | low | default | choose-v2 | 3757cc5b670d | ○ | check | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.15 / 0 | 11 | 63 | - |
| codex | gpt-6.3-astra | low | default | choose-v2 | 3757cc5b670d | ○ | tune | 3 | 3/3 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.67 / 0 | 1 / 1 | 1 / 1 | 1 / 1 | 0.23 / 0 | 8.33 | 59.67 | - |
| codex | gpt-6.3-astra | low | default | guide-v1 | 21ca3835ace1 | ○ | check | 1 | 1/1 | 0 / 0 | 0 / 0 | 2 / 2 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.77 / 0.77 | 20 | 89 | - |
| codex | gpt-6.3-astra | low | default | guide-v1 | 21ca3835ace1 | ○ | tune | 2 | 1/2 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 0.80 / 0.78 | 1 / 1 | 0.74 / 0.71 | 31.50 | 96.50 | - |
| codex | gpt-6.3-astra | low | default | guide-v1 | 21ca3835ace1 |  | tune | 3 | 2/3 | 0 / 0 | 0 / 0 | 0.33 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.46 / 0.37 | 20.67 | 72.67 | - |
| codex | gpt-6.3-astra | low | default | none | 4f53cda18c2b | ○ | check | 4 | 4/4 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0.33 / 0 | 1 / 1 | 0.72 / 0 | 0.75 / 0 | 0.20 / 0 | 11.50 | 71.25 | - |
| codex | gpt-6.3-astra | low | default | none | 4f53cda18c2b | ○ | tune | 5 | 4/5 | 0 / 0 | 0 / 0 | 0.20 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 1 | 1 / 1 | 0.96 / 0.78 | 1 / 1 | 0.44 / 0 | 15.60 | 81.40 | - |
| codex | gpt-6.3-astra | low | default | none | 4f53cda18c2b |  | tune | 3 | 1/3 | 0 / 0 | 0 / 0 | 0.33 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | - | 1 / 1 | 1 / 1 | 1 / 1 | 0.47 / 0.42 | 14 | 65.33 | - |

## 選んだタイプ

| ストラテジ | お題 | 選んだタイプ（回数） |
|---|---|---|
| choose-v1 | check-choose-monthly | × @matomezu/markdown:markdown（1）、@matomezu/drawing:drawing + @matomezu/data:shape-data（1）、× @matomezu/html:html（2） |
| choose-v1 | check-choose-org | @matomezu/tree:tree（4） |
| choose-v1 | check-choose-system | @matomezu/drawing:drawing（4） |
| choose-v1 | tune-choose-approval | @matomezu/flowchart:flowchart（4） |
| choose-v1 | tune-choose-minutes | @matomezu/markdown:markdown（4） |
| choose-v1 | tune-choose-plans | × @matomezu/markdown:markdown（3）、@matomezu/html:html（1） |
| choose-v2 | check-choose-monthly | @matomezu/drawing:drawing + @matomezu/data:shape-data（3）、× @matomezu/html:html（1） |
| choose-v2 | check-choose-org | @matomezu/tree:tree（4） |
| choose-v2 | check-choose-system | @matomezu/drawing:drawing（4） |
| choose-v2 | tune-choose-approval | @matomezu/flowchart:flowchart（4） |
| choose-v2 | tune-choose-minutes | @matomezu/markdown:markdown（4） |
| choose-v2 | tune-choose-plans | × @matomezu/drawing:drawing（1）、× @matomezu/markdown:markdown（2）、@matomezu/html:html（1） |
| none | check-choose-monthly | × @matomezu/markdown:markdown（1）、@matomezu/drawing:drawing + @matomezu/data:shape-data（2）、× @matomezu/html:html（1） |
| none | check-choose-org | @matomezu/tree:tree（4） |
| none | check-choose-system | @matomezu/drawing:drawing（3）、× @matomezu/html:html（1） |
| none | tune-choose-approval | @matomezu/flowchart:flowchart（4） |
| none | tune-choose-minutes | @matomezu/markdown:markdown（4） |
| none | tune-choose-plans | × @matomezu/drawing:drawing（2）、@matomezu/html:html（2） |
