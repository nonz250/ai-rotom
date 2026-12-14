# shared/

ポケチャンの対戦ロジック。依存の向きとランタイム依存の制限はルートの CLAUDE.md の「パッケージの境界」に従う。

## モジュールを足すとき

- 外から使う型と関数は `src/index.ts` から export する。mcp-server は alias でこの入口だけを参照する
- テストで JSON などの具象データを import しない。shared はデータを持たず DI で受けるので、必要ならモックを作る

## 既存の計算を使う

タイプ相性は `calculateTypeEffectiveness`、実数値は `calculateStatValue`、素早さの比較は `compareSpeed` にまとめてある。ツールで同じ計算が要るときは書き起こさずにこれを使う。結果がずれると、ツールごとに数値が食い違う。新しい計算機に置き換えたツールのタイプ相性は、mcp-server の `src/calc/type-matchup.ts` で出す。`classifyPokemonTypeMatchups` などタイプ相性を使う shared の分析は、計算機を import できないので `TypeChart` を引数で受け、ツールが `type-matchup.ts` の `typeChart` を渡す。ダメ計は shared に書かず、mcp-server の `src/calc/` から新しい計算機で計算する。

## 日本語名は NameResolver で照合する

データの日本語名は全角英数字の `１０まんボルト` と半角英数字の `メガリザードンX` が混在している。`NameResolver` は NFKC で正規化して照合するので、`nameJa === input` のような直接比較で名前を引かない。
