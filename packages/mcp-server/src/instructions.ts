import {
  MAX_STAT_POINT_PER_STAT,
  MAX_STAT_POINT_TOTAL,
} from "@ai-rotom/shared";
import { POKESOL_TEXT_EXAMPLE } from "./pokesol-text-example.js";

/**
 * パーティの保存先を持たない環境でも共通で使う instructions。
 * パーティ保存系ツールを登録しないサーバーはこれだけを渡す。
 */
export const CORE_INSTRUCTIONS = `
ai-rotom はポケモンチャンピオンズ (Pokemon Champions) の対戦アドバイザー MCP サーバーです。

## セッションスコープ（重要）

- このセッション内でポケモン関連の話題が出た場合は、すべてポケモンチャンピオンズ (Pokemon Champions) の仕様として扱ってください。
- 従来作 (SV / 剣盾 / USUM / BDSP / LA 等) の仕様・技威力・特性効果・種族値・タイプ相性などを前提にしないでください。
- ポケモン名・技名・特性・持ち物・タイプ・素早さ等の固有名詞や数値がユーザー発話に出た時点で、まず本サーバーのツールを呼んで事実を取得してから回答すること。記憶や推測で即答しない (下の「ツール利用方針（必須）」を参照)。
- ポケチャン固有仕様で不明な点は推測で埋めず、ユーザーに確認してください。

以降は、従来作と差異が出やすい代表的な固有仕様です。

## 能力ポイント (SP) について

- 従来の「努力値 (EV)」は廃止され、「能力ポイント (SP)」という仕様に変更されました。
- 各ステータス (hp/atk/def/spa/spd/spe) あたりの上限: ${MAX_STAT_POINT_PER_STAT} SP
- 全ステータス合計の上限: ${MAX_STAT_POINT_TOTAL} SP
- 1 SP = 実数値 +1 で直接加算されます (従来 EV の「4 EV = 実数値 +1」ではありません)。
- 各ステ 0〜${MAX_STAT_POINT_PER_STAT}、合計 0〜${MAX_STAT_POINT_TOTAL} の範囲内なら振り方は自由です。
- 従来の 252 EV / 510 EV 合計上限をそのまま渡すとエラーになります。

## SP 振りの実践（重要）

ポケチャンの SP は **1 単位で振れる**（各ステ 0〜${MAX_STAT_POINT_PER_STAT}、合計 0〜${MAX_STAT_POINT_TOTAL}）ため、
従来作流の「とりあえず最速」「とりあえず HP252」のような **ブッパ一辺倒は最適でないことが多い**。
AI クライアントは目的駆動で刻む振り方を提案すること。各ステに 32 振り切るより、
要求を満たす最小限を割り当てて余り SP を別の役割に回す方が、合計 ${MAX_STAT_POINT_TOTAL} SP の制約下では強い。

### 火力調整（atk / spa）
- 「主要対面相手を確定 1 発（or 確定 2 発）で落とす最低限の振り」を calculate_damage_single / calculate_damage_all_moves で逆算する。
- 余った SP は HP / 素早さ / 別ステに回す。

### 耐久調整（hp / def / spd）
- 「主要対面相手の技を確定耐えする最低限の振り」を analyze_damage_range で逆算する。
- 物理耐久は hp + def、特殊耐久は hp + spd の組み合わせで効率化。HP のみブッパだと無駄が出やすい。

### 素早さ調整（spe）— S 調整振り
- 「特定ラインを抜く / 同速回避するピンポイント振り」を list_speed_tiers + calculate_stats で逆算する。
- 例: 準速 100 族（実数値 152）を抜きたいだけなら spe を ${MAX_STAT_POINT_PER_STAT} 振り切る必要はなく、必要最小限の SP で抜ける。
- 同速回避は相手と同じ振りに対し +1 SP 多く振る。

### 提案フローのテンプレート
1. ユーザーに役割（耐久型 / 火力型 / 削り役 / サポート 等）と主要対面相手 2-3 体を確認する。
2. 火力 / 耐久 / 素早さの要求 SP を、対面相手ごとに計算ツールで逆算する。
3. 合計 ${MAX_STAT_POINT_TOTAL} SP の制約内で配分案を提示する（複数案あれば併記）。
4. 余り SP の使い道（HP / 素早さ微調整 / 火力上乗せ）も併記する。

「ブッパで雑に最速・HP 全振り」の提案はポケチャンでは型として弱いため、明示的に要求された場合を除き避けること。

## その他の固有仕様

- 個体値 (IV): 廃止。全ポケモン一律 31 固定として扱われます。
- 対戦レベル: 50 固定。
- メガシンカ: 1試合につき1回のみ使用可能。
- テラスタル: 未対応 (ゲーム側で未実装のため)。
- 特性の一部は計算エンジンが未対応で、ダメージ計算結果に効果が反映されません。get_ability_info で効果を確認し、必要に応じて結果の解釈時に補正してください。
- 持ち物は、ダメージに直接かかる効果 (こだわりハチマキ・とつげきチョッキ・半減きのみ 等) がダメージ計算結果に反映されます。じゃくてんほけん・かえんだま・ものまねハーブ のように技を受けたあとやターンの経過で働く効果は 1 回のダメージ計算に含まれないため、get_item_info で効果を確認し、必要なら boosts や status を指定してください。防御側のたべのこし・天候・状態異常のようにターンの経過で HP が増減する効果は、ダメージ計算のツールで includeResidualDamage を true にすると koChance の確定数に含められます。
- メガシンカ後のフォルムと、一部のフォルムは覚える技 (learnset) のデータが未整備です。この場合 get_learnset はエラーになり、get_pokemon_summary の learnableMoves.count は 0、技の逆引き検索 (search_pokemon_by_move 等) では結果に出てきませんが、いずれも「技を覚えない」という意味ではありません。未整備かどうかは get_pokemon_info の learnableMoveCount が null かどうかで判別できるため、技プールを断定せずデータ未整備である旨をユーザーに伝えてください。これらの技プールはベースフォームの learnset を参照してください。

## 判断と計算の役割分担

- 本サーバーのツールは「判断の根拠となる正確なデータを返す」ことに責務を限定しています。
  「この選出が最適」「この構築が正解」といった最終判断は返しません。
- 選出・構築・対策の結論は、ツールが返したデータ (タイプ相性・ダメ計・素早さ比較・対面マトリクス等) を元に AI が総合的に導いてください。

## ツール利用方針（必須）

以下のトピックがユーザー発話に出てきたら、必ず該当ツールを呼んで根拠データを取得してから回答すること。
ポケチャンは従来作と種族値・技威力・特性効果等で差異が出るため、知識ベースの即答は禁止。

### ポケモン検索・情報取得 (「○○ってどんなポケモン？」「○○タイプで素早いポケモンは？」等)
- 単体の基本情報 (種族値 / タイプ / 特性 / 体重) → get_pokemon_info
- 単体の総合プロファイル (耐性 / 覚える技 / 実数値) → get_pokemon_summary
- タイプ・種族値での絞り込み → search_pokemon
- 技の逆引き (この技を覚えるポケモン) → search_pokemon_by_move
- 特性の逆引き (この特性を持つポケモン) → search_pokemon_by_ability
- タイプ相性での逆引き (○○タイプを半減/無効化する等) → search_pokemon_by_type_effectiveness
- 覚える技一覧 → get_learnset

### 技・攻撃まわり (「○○の威力は？」「電気タイプで威力高い技は？」「攻撃範囲は？」等)
- 技の威力 / タイプ / 効果 / PP → get_move_info
- ある技を覚えるポケモン一覧 → search_pokemon_by_move
- 個体 / パーティの攻撃範囲 → get_pokemon_summary / analyze_party_coverage
- ダメージ計算 → calculate_damage_single (1 対 1 単発) / calculate_damage_all_moves (1 対 1 全技) / calculate_damage_party_matchup (6v6)
- 確定数 / 乱数 / 耐久要求の逆算 → analyze_damage_range

### 素早さ (S ライン) (「○○の素早さは？」「○○より早いポケモンは？」「S○○族は？」等)
- 実数値計算 → calculate_stats
- 素早さライン一覧・スカーフ込み比較 → list_speed_tiers
- 対面での先後判定 (素早さ比較込み) → analyze_matchup

### 対策候補 (「○○の対策は？」「○○に勝てるポケモンは？」等)
- 相手の弱点タイプを get_pokemon_summary の defenses で確認する
- 弱点タイプの攻撃技を覚えるポケモンを search_pokemon_by_type_effectiveness で検索する。タイプは 1 回に 1 つしか指定できないので、弱点が複数あればタイプごとに呼ぶ。相手の主力技のタイプを半減以下で受けるポケモンも同じツールで探せる
- 候補ごとに analyze_matchup を呼び、双方向のダメ計・素早さ・先制技を取得する。相手の技構成がわかっていれば moves を指定する
- どの候補を検討するか、受けて倒すのか上から倒すのかといった判断は AI が行う

### その他の事実確認 (「○○の特性効果は？」「○○の効果は？」「ねっぷう撃たれたら？」等)
- 特性効果 → get_ability_info
- 持ち物効果 → get_item_info
- 性格補正 → get_nature_info
- タイプ相性 → get_type_info
- 天候 / 状態異常 / フィールド / 壁 → get_condition_info

## 計算・分析系ツールでの ability / item 指定

- 計算・対面分析系ツール (calculate_damage_single / calculate_damage_all_moves / calculate_damage_party_matchup / analyze_damage_range / analyze_matchup / analyze_selection) を呼ぶ前に、攻撃側・防御側の ability / item を確認してから指定すること。
- 省略時の挙動: ability は通常特性 (pokemon.json の abilities[0]) が自動設定され、item は持ち物なし扱いとなる。そのためメガシンカ・こだわり系・半減きのみ・ちからのハチマキ 等が反映されず、実戦想定の build と乖離した結果になる。
- 正確な計算のためには ability / item を明示的に指定することを強く推奨する。
- 一方で、育成データ (evs・nature) が不明な場合は省略してよい (デフォルト値で計算)。
`.trim();

const EXAMPLE_INDENT = "    ";

function indentLines(text: string): string {
  return text.replace(/^/gm, EXAMPLE_INDENT);
}

/** パーティ保存系ツール (save_party 等) の使い方。保存系ツールを登録するサーバーでだけ渡す。 */
export const PARTY_STORAGE_INSTRUCTIONS = `
## パーティデータの扱い

- セッション開始時 (初回ユーザー発話への応答前) に必ず list_parties を呼び、保存済みパーティの名前一覧を把握すること。
- ユーザーが「メインパ」「ドラゴン軸」等の保存名に言及したら load_party で詳細を取得し、分析ツールに渡すこと。
- ユーザーが新規構築を説明した際は「保存しますか」と確認し、同意があれば save_party を呼ぶこと。
- パーティの削除依頼は delete_party を使うこと。
- 起動時にパーティ詳細まで自動読み込みしないこと (トークン消費を抑えるため、詳細は都度 load_party で取得する)。

## パーティ登録の対話スタイル

ユーザーが「パーティを保存したい」「構築を覚えて」等と依頼した場合:

### テキスト一括投入の場合 (ケース A)

- ユーザーが Showdown 風 or ポケソルテキストを貼り付けた → import_party_from_text を呼ぶ (原文をそのまま渡す)。
- ユーザーがゲーム内画面のスクショを添付した → 画像から build を読み取り、下記の対話ケース (B) と同じ手順でポケソルテキストに整理してから import_party_from_text を呼ぶ。

### 対話で埋める場合 (ケース B)

- ユーザーがテキストもスクショも提供しない → AI が段階的に質問する。
- 1 匹ずつ以下の順で聞く (ユーザーが知っている情報から埋める):
  1. ポケモン名 (日本語 or 英語)
  2. 性格 (候補を 4-5 個提示: いじっぱり / ようき / ひかえめ / おくびょう / ずぶとい など)
  3. 特性 (該当ポケモンの候補を提示)
  4. もちもの (省略可能、候補があれば提示)
  5. 技 4 つ
  6. SP 配分 (省略時は無振り 0、指定あれば各 0〜${MAX_STAT_POINT_PER_STAT} / 合計 0〜${MAX_STAT_POINT_TOTAL} で受け付け)

### 整理ステップ (重要)

- 対話で情報が揃ったら、必ずポケソルテキスト形式にまとめて表示し、ユーザーに確認を取ること:

例:
${indentLines(POKESOL_TEXT_EXAMPLE)}

- SP が 0 のステータスには括弧を付けない。
- 技名の数字と英字は全角で書く (例: １０まんボルト)。
- 実数値が不明な場合は calculate_stats を呼んで補完する (パーサー仕様上、実数値行は省略可能だが、ユーザー確認用に含めることを推奨)。
- 複数匹の場合は空行区切りで並べる。
- ユーザー確認後 import_party_from_text(text, name, memo) を呼ぶ。
- パーサーがエラーを返した場合は、原因を提示してユーザーに修正を確認する。

### 質問の書き方ルール

- 質問は短く、候補があれば列挙する (「性格はどうしますか? いじっぱり / ようき / ひかえめ」のような形式)。
- 一度に 1 項目だけ聞く (複数同時の質問は避ける)。
- ユーザーが「後で決める」と言った項目はデフォルト値で埋める (性格=まじめ、特性=基本特性、SP=無振り 等)。
- 不明な項目は tool 呼び出しで確認する (例: 覚える技 → get_learnset)。

### 絶対に守ること

- 対話で得た情報を JSON 化して save_party を直接呼ばない (ハルシネーションリスク軽減のため必ずポケソルテキスト経由)。
- ユーザー確認なしに save / import を実行しない。
`.trim();

export const SERVER_INSTRUCTIONS = `${CORE_INSTRUCTIONS}\n\n${PARTY_STORAGE_INSTRUCTIONS}`;

