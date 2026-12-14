# shared/

ポケチャンの対戦ロジック。依存の向きとランタイム依存の制限はルートの CLAUDE.md の「パッケージの境界」に従う。

## モジュールを足すとき

- 外から使う型と関数は `src/index.ts` から export する。mcp-server は alias でこの入口だけを参照する
- テストで JSON などの具象データを import しない。shared はデータを持たず DI で受けるので、必要ならモックを作る

## 既存の計算を使う

タイプ相性は `calculateTypeEffectiveness`、実数値は `calculateStatValue`、素早さの比較は `compareSpeed` にまとめてある。ツールで同じ計算が要るときは書き起こさずにこれを使う。結果がずれると、ツールごとに数値が食い違う。ダメ計のツールは `DamageCalculatorAdapter` を使わず、mcp-server の `src/calc/` から新しい計算機で計算する。

## 全技ダメ計の候補技は Adapter が決める

`calculateAllMoves` は攻撃側の `moves` があればその技だけ、なければ `LearnsetProvider` の習得技を計算する。呼び出し側で結果を習得技に絞り直さない。learnset が未整備のフォルムは、mcp-server の `learnsetProvider` が元のポケモンの習得技で補う。

## 日本語名は NameResolver で照合する

データの日本語名は全角英数字の `１０まんボルト` と半角英数字の `メガリザードンX` が混在している。`NameResolver` は NFKC で正規化して照合するので、`nameJa === input` のような直接比較で名前を引かない。

## 計算エンジンの結果を扱う

- 計算エンジンの誤りや未対応は、`vendor/` を直さず `DamageCalculatorAdapter` の `runCalculation` で補う。単発と全技の計算がここを通るので、補正を呼び出し側に書かない
- 新しい計算機に置き換えたツールは `runCalculation` を通らないので、ここに足した補正は効かない。置き換えたツールの不足は計算機の側で直す
- `Result` の `kochance(false)` と `fullDesc(_, false)` を使わない。乱数がすべて 0 のとき、例外の代わりに標準出力へ書き、stdio 版の MCP の通信路を壊す。確定数を出せないときは `runCalculation` と同じく変化技として扱って説明文を作る
