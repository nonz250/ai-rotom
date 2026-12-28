import { describe, it, expect } from "vitest";
import {
  MAX_STAT_POINT_PER_STAT,
  MAX_STAT_POINT_TOTAL,
} from "@ai-rotom/shared";
import {
  CORE_INSTRUCTIONS,
  PARTY_STORAGE_INSTRUCTIONS,
  SERVER_INSTRUCTIONS,
} from "./instructions";

describe("SERVER_INSTRUCTIONS", () => {
  it("includes the per-stat stat point upper bound", () => {
    expect(SERVER_INSTRUCTIONS).toContain(String(MAX_STAT_POINT_PER_STAT));
  });

  it("includes the total stat point upper bound", () => {
    expect(SERVER_INSTRUCTIONS).toContain(String(MAX_STAT_POINT_TOTAL));
  });

  it("mentions the former EV naming so clients learn the spec change", () => {
    // AI クライアントが旧仕様 (EV/252/510) を流用しないよう、
    // instructions で明示的に旧名称との差異を伝えるという設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("EV");
    expect(SERVER_INSTRUCTIONS).toContain("252");
  });

  it("SP は、実数値ではなく性格の補正を掛ける前の値に足されると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 1 SP ごとに"));

    expect(line).toContain("性格の補正を掛ける前の値が 1 上がります");
    expect(line).toContain("上がる能力は 1 SP で 2 上がる所があり");
    expect(line).toContain("下がる能力は 1 SP 振っても上がらない所があります");
    expect(CORE_INSTRUCTIONS).not.toContain("1 SP = 実数値 +1");
  });

  it("同速回避は、SP を 1 多く振るのではなく実数値が相手を上回る SP を探すよう案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 同速回避は"));

    expect(line).toContain("実数値が相手より 1 以上高くなる最小の SP を calculate_stats で探す");
    expect(line).toContain("SP を 1 多く振っても実数値が変わらないことがある");
    expect(CORE_INSTRUCTIONS).not.toContain("+1 SP 多く振る");
  });

  it("documents IV is fixed to 31", () => {
    expect(SERVER_INSTRUCTIONS).toContain("個体値");
    expect(SERVER_INSTRUCTIONS).toContain("31");
  });

  it("documents battle level 50", () => {
    expect(SERVER_INSTRUCTIONS).toContain("レベル");
    expect(SERVER_INSTRUCTIONS).toContain("50");
  });

  it("documents mega evolution once per battle", () => {
    expect(SERVER_INSTRUCTIONS).toContain("メガシンカ");
  });

  it("documents that calculating after mega evolution needs the mega form name", () => {
    expect(CORE_INSTRUCTIONS).toContain("name に「メガリザードンY」のような「メガ○○」の名前を渡してください");
    expect(CORE_INSTRUCTIONS).toContain("メガストーンを持たせるだけでは、メガシンカ前の計算になります");
  });

  it("弱点と攻撃範囲を調べるツールも、メガストーンを持たせるだけではメガシンカ前の姿で調べると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- メガシンカ:"));

    expect(line).toContain("弱点と攻撃範囲を調べるツールも、メガストーンを持たせるだけでは、メガシンカ前の姿で調べます");
  });

  it("メガシンカ後の名前には、ability を省略するかメガシンカ後の特性を渡すよう、渡し方ごとの結果を案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- メガシンカ:"));

    expect(line).toContain("ability は省略するか、メガシンカ後の特性を指定してください");
    expect(line).toContain("省略すると、メガシンカ後の特性で計算します");
    expect(line).toContain("メガシンカ前の特性を渡すと、その特性で計算し、天候やフィールドの注意書きも出ません");
  });

  it("メガシンカ後の姿と違う特性や持ち物の指定を、ダメージを計算するツールが注意書きで知らせると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- メガシンカ:"));

    expect(line).toContain(
      "ダメージを計算するツールは、メガシンカ後の特性や対応するメガストーンと違う指定を、注意書きで知らせます。",
    );
  });

  it("注意書きが示すメガシンカ後の名前を使う案内を、ダメージ計算に限らない", () => {
    expect(CORE_INSTRUCTIONS).toContain("ツールの注意書きがメガシンカ後の名前を示したときは、その名前を使ってください");
    expect(CORE_INSTRUCTIONS).not.toContain("ダメージ計算の注意書き");
  });

  it("メガシンカ後の名前で item を省略すると、メガストーンを持つものとして計算すると案内する", () => {
    const lines = CORE_INSTRUCTIONS.split("\n");
    const megaLine = lines.find((line) => line.startsWith("- メガシンカ:"));
    const omissionLine = lines.find((line) => line.startsWith("- 省略時の挙動:"));

    expect(megaLine).toContain("ダメージ計算で item を省略すると、対応するメガストーンを持つものとして計算します");
    expect(omissionLine).toContain(
      "item は、メガシンカ後の名前なら対応するメガストーンを持つ扱い、ほかの名前なら持ち物なし扱いとなる。持ち物なし扱いでは、こだわり系",
    );
  });

  it("item を指定すればメガシンカ後の計算になるとは案内しない", () => {
    const lines = CORE_INSTRUCTIONS.split("\n");
    const megaLine = lines.find((line) => line.startsWith("- メガシンカ:"));

    expect(megaLine).toContain("メガシンカ後を計算するときは、name に「メガリザードンY」のような「メガ○○」の名前を渡してください");
    expect(megaLine).toContain("メガストーンを持たせるだけでは、メガシンカ前の計算になります");
  });

  it("連続技の当たる回数を変えて調べるときに使うツールを案内する", () => {
    expect(CORE_INSTRUCTIONS).toContain(
      "- 連続技の当たる回数を変えたダメージと耐久要求 → calculate_damage_single / analyze_damage_range の hits",
    );
  });

  it("きまぐレーザーの威力が 2 倍になったときを調べるツールを案内する", () => {
    expect(CORE_INSTRUCTIONS).toContain(
      "- きまぐレーザーの威力が 2 倍になったときのダメージと耐久要求 → calculate_damage_single / analyze_damage_range の isPowerDoubled",
    );
  });

  it("案内を 4,096 文字で切り詰めるクライアントにも、記憶で即答しない方針が届く", () => {
    const TRUNCATED_LENGTH = 4096;

    expect(CORE_INSTRUCTIONS.slice(0, TRUNCATED_LENGTH)).toContain("知識ベースの即答は禁止。");
  });

  it("documents terastal not supported", () => {
    expect(SERVER_INSTRUCTIONS).toContain("テラスタル");
  });

  it.each([
    "じゅうりょく",
    "ワンダールームなどで入れ替わった能力の実数値",
    "攻撃側と防御側のおいかぜ",
    "フレンドガード",
    "はがねのせいしん",
    "プラス",
    "マイナス",
    "攻撃側と防御側以外のポケモンのフェアリーオーラ",
    "防御側のちいさくなる・まもる・こらえる・みがわり・きょけんとつげきを使った直後の状態",
    "持ち物のメトロノームで計算の前に同じ技を続けて使った回数",
    "ダブルで技の対象になるポケモンが場に 1 匹しかいない状況",
    "item を省略したポケモンのかるわざの発動",
    "急所ランク",
    "ねをはる",
    "うちおとすで地面に落ちた状態",
    "でんじふゆう",
    "タイプの変化",
    "急所に当たる確率",
  ])("ダメージを計算するツールが、%sを計算に入れないと案内する", (condition) => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- ダメージを計算するツールは、"));

    expect(line).toContain("次の条件を受け取らず、ないものとして計算します");
    expect(line).toContain(condition);
    expect(line).toContain("結果に入っていないことをユーザーに伝えてください");
  });

  it("メトロノームの倍率を、確定数でだけ 2 回目の使用から上げると案内する", () => {
    expect(CORE_INSTRUCTIONS).toContain("メトロノームの倍率は、確定数でだけ 2 回目の使用から上げます。");
  });

  it("雨のうるおいボディでは、includeResidualDamage に状態異常のダメージを含めないと案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("includeResidualDamage を true にすると"));

    expect(line).toContain("雨のうるおいボディでは、状態異常のダメージを含めません。");
  });

  it.each(["計算エンジンが未対応", "未整備", "pokemon.json", "元のポケモン", "ベースフォーム"])(
    "以前のデータを前提にした「%s」の案内を残さない",
    (outdated) => {
      expect(SERVER_INSTRUCTIONS).not.toContain(outdated);
    },
  );

  it("フォルムを省いた名前でエラーになったら、ユーザーに選んでもらうと案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("フォルムを省いた名前"));

    expect(line).toContain("フォルムまで書いた名前で指定してください");
    expect(line).toContain("どれかに決めて計算し直さず");
    expect(line).toContain("ユーザーに選んでもらってください");
  });

  it("documents that item effects after being hit are not part of a single damage calculation", () => {
    expect(SERVER_INSTRUCTIONS).toContain("じゃくてんほけん");
    expect(SERVER_INSTRUCTIONS).toContain("1 回のダメージ計算に含まれない");
    expect(SERVER_INSTRUCTIONS).toContain("必要なら boosts や status を指定");
  });

  it("documents that HP changes over turns can be included in KO chance", () => {
    expect(SERVER_INSTRUCTIONS).toContain("たべのこし");
    expect(SERVER_INSTRUCTIONS).toContain("includeResidualDamage");
  });

  it("ばけのかわが剥がれたミミッキュは、結果の名前ではなく専用の名前で指定し続けると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("ばけのかわが剥がれたあと"));

    expect(line).toContain("name に「ミミッキュ(ばれたすがた)」を渡してください");
    expect(line).toContain("結果の名前ではなく");
  });

  it("learnableMoveCount が null なら、技を覚えないのではなくデータがないと案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("learnableMoveCount が null"));

    expect(line).toContain("技を覚えないのではなく、覚える技のデータがないという意味です");
    expect(line).not.toContain("メガシンカ");
  });

  it.each(["analyze_party_coverage", "compare_parties"])(
    "覚える技のデータがないポケモンは、%s の技を指定しなければ攻撃範囲に含めないと案内する",
    (toolName) => {
      const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("learnableMoveCount が null"));

      expect(line).toContain(toolName);
      expect(line).toContain("技を指定しないと、そのポケモンを攻撃範囲に含めず、注意書きを付けます");
    },
  );

  it.each([
    "calculate_damage_all_moves",
    "calculate_damage_party_matchup",
    "analyze_matchup",
    "analyze_selection",
  ])("覚える技のデータがないポケモンは、%s が与えるダメージを計算しないと案内する", (toolName) => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("learnableMoveCount が null"));

    expect(line).toContain(toolName);
    expect(line).toContain("そのポケモンが与えるダメージを計算せず、注意書きを付けます");
    expect(line).toContain("ダメージを与えられないとは判断しないでください");
  });

  it("declares the session-wide scope as Pokemon Champions", () => {
    // セッション内のポケモン話題全般をポケチャン仕様として扱わせる
    // スコープ宣言が先頭付近に存在することを保証する。
    expect(SERVER_INSTRUCTIONS).toContain("セッションスコープ");
    expect(SERVER_INSTRUCTIONS).toContain("ポケモンチャンピオンズ");
    const scopeIndex = SERVER_INSTRUCTIONS.indexOf("セッションスコープ");
    const specsIndex = SERVER_INSTRUCTIONS.indexOf("能力ポイント");
    // スコープ宣言は個別仕様の説明より前に配置する設計。
    expect(scopeIndex).toBeGreaterThan(-1);
    expect(scopeIndex).toBeLessThan(specsIndex);
  });

  it("tells clients not to rely on legacy title knowledge", () => {
    // 従来作の知識を前提にしない方針を明示する。
    // タイトル名は代表例として「SV」を固定化する（網羅チェックではなく方針の固定化）。
    expect(SERVER_INSTRUCTIONS).toContain("従来作");
    expect(SERVER_INSTRUCTIONS).toContain("SV");
    expect(SERVER_INSTRUCTIONS).toContain("前提にしない");
  });

  it("instructs clients to verify with info tools before answering", () => {
    // 従来作との差異が出得る項目はツールで事実確認させるという設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("get_pokemon_info");
    expect(SERVER_INSTRUCTIONS).toContain("get_move_info");
    expect(SERVER_INSTRUCTIONS).toContain("事実確認");
  });

  it("forbids filling in unknowns by guessing", () => {
    // ポケチャン固有仕様の不明点を推測で埋めさせない方針を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("推測");
    expect(SERVER_INSTRUCTIONS).toContain("ユーザーに確認");
  });

  it("recommends specifying ability and item for calc / analysis tools", () => {
    // 計算・対面分析系ツールで ability / item の指定を推奨する方針を
    // instructions に明示し、AI クライアントが省略しがちな挙動を抑止する意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("ability");
    expect(SERVER_INSTRUCTIONS).toContain("item");
    expect(SERVER_INSTRUCTIONS).toContain("推奨");
  });

  it("弱点を調べるツールは、ability を省略したときの扱いがダメージ計算と違うと案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("扱いがダメージ計算と違う"));

    for (const toolName of ["analyze_party_weakness", "compare_parties", "get_pokemon_summary"]) {
      expect(line).toContain(toolName);
    }
    expect(line).toContain("特性が 1 つしかないポケモンはその特性で判定し");
    expect(line).toContain("2 つ以上あるポケモンは特性の補正を入れずに");
    expect(line).toContain("ability を null にして注意書きを付ける");
  });

  it("弱点を調べるツールの倍率に含めない効果を案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 弱点を調べるツールの倍率には"));

    expect(line).toContain("持ち物・天候・フィールド・攻撃側の特性");
    expect(line).toContain("マルチスケイル");
    expect(line).toContain("含めない");
  });

  it("弱点を調べるツールは、フェアリーオーラのポケモンが受けるフェアリーの倍率に補正を含めると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- フェアリーオーラは"));

    expect(line).toContain("弱点を調べるツール");
    expect(line).toContain("この特性のポケモンが受けるフェアリーの倍率にも含める");
  });

  it("対面と選出の分析のタイプ相性の倍率は、ability を省略すると注意書きだけで知らせると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- analyze_matchup の typeSummary"));

    expect(line).toContain("analyze_selection の typeAdvantage");
    expect(line).toContain("ability を省略したときは弱点を調べるツールと同じ決め方をする");
    expect(line).toContain("ability の項目は返さず、特性の補正を入れていないポケモンを注意書きだけで知らせる");
    expect(line).toContain("倍率とダメージが食い違うことがある");
  });

  it("攻撃範囲を調べるツールは、ability を省略したときに弱点を調べるツールと同じ決め方をすると案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 攻撃範囲を調べるツール ("));

    expect(line).toContain("analyze_party_coverage / compare_parties");
    expect(line).toContain("ability を省略したときは弱点を調べるツールと同じ決め方をする");
  });

  it("攻撃範囲をどの技で調べたかを、moveSource で確かめるよう案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.includes("moveSource で確かめる"));

    expect(line).toContain("メンバーの moves に指定した技だけで調べ");
    expect(line).toContain("覚える攻撃技すべてで調べる");
  });

  it("攻撃範囲を調べるツールの倍率に含めない効果を案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 攻撃範囲を調べるツールの倍率には"));

    expect(line).toContain("防御側の特性、持ち物、天候、フィールド、技が失敗する条件を含めない");
  });

  it("ダメージ計算で ability を省略すると使う特性と、その確かめ方を案内する", () => {
    const line = CORE_INSTRUCTIONS.split("\n").find((l) => l.startsWith("- 省略時の挙動"));

    expect(line).toContain("1 つ目の特性が自動設定され");
    expect(line).toContain("1 つ目の特性は、get_pokemon_info の abilitiesJa の先頭にある");
    expect(line).toContain("特性が 2 つ以上あるポケモンの ability を省略すると、計算に使った特性を注意書きで知らせる");
    expect(CORE_INSTRUCTIONS).not.toContain("通常特性");
  });

  it("no longer lists ability in the list of omissible fields", () => {
    // 旧表現「evs・nature・ability 等を省略してよい」から ability を外し、
    // evs / nature のみ省略許容であることを保証する。
    expect(SERVER_INSTRUCTIONS).not.toContain("evs・nature・ability");
    // リファクタで省略可フィールドの表記が消えてしまわないよう正の検証も併記する。
    expect(SERVER_INSTRUCTIONS).toContain("evs・nature");
  });

  it("declares the responsibility split between tools and AI", () => {
    // ツールは判断の根拠データを返すのみで、最終判断は返さないという
    // 責務分担の方針を instructions に固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("## 判断と計算の役割分担");
    expect(SERVER_INSTRUCTIONS).toContain("最終判断は返しません");
  });

  it("対策候補は検索ツールで絞り、候補ごとに対面分析する流れを案内する", () => {
    const sectionStart = SERVER_INSTRUCTIONS.indexOf("### 対策候補");
    expect(sectionStart).toBeGreaterThanOrEqual(0);
    const section = SERVER_INSTRUCTIONS.slice(
      sectionStart,
      SERVER_INSTRUCTIONS.indexOf("\n### ", sectionStart + 1),
    );

    expect(section).toContain("get_pokemon_summary");
    expect(section).toContain("相手の特性がわかっていれば ability を指定する");
    expect(section).toContain("search_pokemon_by_type_effectiveness");
    expect(section).toContain("analyze_matchup");
  });

  it("半減・無効・弱点で探した候補は、条件に合った特性を指定して対面分析するよう案内する", () => {
    const sectionStart = SERVER_INSTRUCTIONS.indexOf("### 対策候補");
    const section = SERVER_INSTRUCTIONS.slice(
      sectionStart,
      SERVER_INSTRUCTIONS.indexOf("\n### ", sectionStart + 1),
    );
    const line = section.split("\n").find((l) => l.includes("matchedAbilities"));

    expect(line).toContain("matchedAbilities にある特性のときだけ条件に合う");
    expect(line).toContain("analyze_matchup に渡すときは、matchedAbilities の特性を ability に指定する");
    expect(line).toContain("ダメージ計算は 1 つ目の特性を使う");
  });

  it("削除済みの find_counters を案内しない", () => {
    expect(SERVER_INSTRUCTIONS).not.toContain("find_counters");
  });

  it("places the responsibility split section before the usage recommendations", () => {
    // 「判断と計算の役割分担」は使い方ガイドより前に提示する設計。
    // 先に責務分担を伝えた上で具体的な使い方に進める順序を固定化する。
    const responsibilityIndex = SERVER_INSTRUCTIONS.indexOf(
      "## 判断と計算の役割分担",
    );
    const usageIndex = SERVER_INSTRUCTIONS.indexOf("## ツール利用方針（必須）");
    expect(responsibilityIndex).toBeGreaterThan(-1);
    expect(usageIndex).toBeGreaterThan(-1);
    expect(responsibilityIndex).toBeLessThan(usageIndex);
  });

  it("keeps the champions-specific spec block intact before the responsibility split", () => {
    // 「能力ポイント (SP)」から始まる固有仕様ブロックを、
    // 「判断と計算の役割分担」の挿入で分断しないことを固定化する。
    const statPointsIndex = SERVER_INSTRUCTIONS.indexOf(
      "## 能力ポイント (SP) について",
    );
    const responsibilityIndex = SERVER_INSTRUCTIONS.indexOf(
      "## 判断と計算の役割分担",
    );
    expect(statPointsIndex).toBeGreaterThan(-1);
    expect(responsibilityIndex).toBeGreaterThan(-1);
    expect(statPointsIndex).toBeLessThan(responsibilityIndex);
  });

  it("guides clients to call list_parties at session start", () => {
    // セッション開始時に保存済みパーティの名前一覧を把握させるため、
    // list_parties を呼ぶ誘導が instructions に存在することを固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("## パーティデータの扱い");
    expect(SERVER_INSTRUCTIONS).toContain("セッション開始時");
    expect(SERVER_INSTRUCTIONS).toContain("list_parties");
  });

  it("guides clients to load full details only on demand", () => {
    // 起動時の詳細自動読み込みを禁止し、ユーザーの言及時に load_party で
    // 詳細を取得する運用を固定化する (トークン消費抑制)。
    expect(SERVER_INSTRUCTIONS).toContain("load_party");
    expect(SERVER_INSTRUCTIONS).toContain("トークン消費");
  });

  it("guides clients to confirm before save_party and delete_party", () => {
    // ユーザー同意なしに save_party / delete_party を呼ばせない方針を
    // instructions に固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("save_party");
    expect(SERVER_INSTRUCTIONS).toContain("delete_party");
    expect(SERVER_INSTRUCTIONS).toContain("確認");
  });

  it("places party data section after existing usage guidance", () => {
    // 既存の固有仕様・使い方ガイドの後ろに「パーティデータの扱い」を
    // 追加する設計順序を固定化する。
    const usageIndex = SERVER_INSTRUCTIONS.indexOf("## ツール利用方針（必須）");
    const partyIndex = SERVER_INSTRUCTIONS.indexOf("## パーティデータの扱い");
    expect(usageIndex).toBeGreaterThan(-1);
    expect(partyIndex).toBeGreaterThan(-1);
    expect(usageIndex).toBeLessThan(partyIndex);
  });

  it("forbids answering pokemon facts from memory before calling a tool", () => {
    // ポケモン名・技名・特性・素早さ等の固有名詞や数値が話題に出た時点で
    // ツールを呼ばせる方針を instructions に固定化する (記憶ベースで即答しない)。
    expect(SERVER_INSTRUCTIONS).toContain(
      "まず本サーバーのツールを呼んで事実を取得してから回答すること",
    );
    expect(SERVER_INSTRUCTIONS).toContain("記憶");
  });

  it("guides search-style pokemon questions to the search tools", () => {
    // 「○○ってどんなポケモン？」「条件で絞り込み」等の検索話題を
    // search_pokemon 系ツールに明示的にルーティングする設計を固定化する。
    // サブセクションヘッダ自体を直接検証して位置をピンポイントで固定する。
    expect(SERVER_INSTRUCTIONS).toContain("### ポケモン検索・情報取得");
    expect(SERVER_INSTRUCTIONS).toContain("search_pokemon");
    expect(SERVER_INSTRUCTIONS).toContain("search_pokemon_by_move");
    expect(SERVER_INSTRUCTIONS).toContain("search_pokemon_by_ability");
    expect(SERVER_INSTRUCTIONS).toContain(
      "search_pokemon_by_type_effectiveness",
    );
  });

  it("guides attack / move questions to the move and damage tools", () => {
    // 技・攻撃・攻撃範囲の話題を get_move_info / analyze_party_coverage /
    // calculate_damage_* に集約する設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("### 技・攻撃まわり");
    expect(SERVER_INSTRUCTIONS).toContain("analyze_party_coverage");
    expect(SERVER_INSTRUCTIONS).toContain("calculate_damage_all_moves");
  });

  it("効果の説明はツールで取得できないので、記憶で断定せずユーザーに確かめるよう案内する", () => {
    const sectionStart = SERVER_INSTRUCTIONS.indexOf("### その他の事実確認");
    expect(sectionStart).toBeGreaterThanOrEqual(0);
    const section = SERVER_INSTRUCTIONS.slice(
      sectionStart,
      SERVER_INSTRUCTIONS.indexOf("\n## ", sectionStart),
    );

    expect(section).toContain("本サーバーのツールでは取得できません");
    expect(section).toContain("記憶で断定せず");
    expect(section).toContain("ユーザーに確かめ");
  });

  it("メガストーンとポケモンの対応の一覧は取得できないが、注意書きが示すメガシンカ後の名前は使うよう案内する", () => {
    const line = SERVER_INSTRUCTIONS.split("\n").find((l) => l.includes("本サーバーのツールでは取得できません"));

    expect(line).toContain("メガストーンとポケモンの対応の一覧");
    expect(line).toContain("記憶で断定せず、ユーザーに確かめてください");
    expect(line).toContain("注意書きがメガシンカ後の名前を示したときは、その名前を使ってください");
  });

  it("技の対象と性質を get_move_info で調べるよう案内する", () => {
    const line = SERVER_INSTRUCTIONS.split("\n").find((l) => l.endsWith("→ get_move_info"));

    expect(line).toContain("対象");
    expect(line).toContain("性質 (接触・音・パンチ 等)");
  });

  it("技の PP を案内しない", () => {
    expect(SERVER_INSTRUCTIONS).not.toContain("PP");
  });

  it("guides AI to propose purpose-driven SP allocation instead of 32-max-out", () => {
    // ポケチャンの SP 仕様 (1 SP 単位 / 合計 66) を活かして、
    // 目的駆動の SP 振り提案 (ブッパではなく刻み) を AI に促す方針を固定化する。
    // AI クライアントが従来作流の「とりあえず最速 / HP252」で雑に振らないようにする狙い。
    expect(SERVER_INSTRUCTIONS).toContain("## SP 振りの実践（重要）");
    expect(SERVER_INSTRUCTIONS).toContain("ブッパ");
    expect(SERVER_INSTRUCTIONS).toContain("目的駆動");
  });

  it("lists the three SP allocation categories (damage / defense / speed)", () => {
    // 火力調整 / 耐久調整 / 素早さ調整 (S 調整振り) の 3 カテゴリーを
    // instructions に明示する設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("### 火力調整");
    expect(SERVER_INSTRUCTIONS).toContain("### 耐久調整");
    expect(SERVER_INSTRUCTIONS).toContain("### 素早さ調整");
    expect(SERVER_INSTRUCTIONS).toContain("S 調整振り");
  });

  it("includes a proposal flow template for SP allocation", () => {
    // 提案フローのテンプレート (役割・対面相手の確認 → 計算ツールで逆算 →
    // 配分案の提示) を instructions で固定化する。AI クライアントが
    // 即興で振り分けを返すのではなく、ヒアリング起点で提案するよう誘導する。
    expect(SERVER_INSTRUCTIONS).toContain("提案フローのテンプレート");
    expect(SERVER_INSTRUCTIONS).toContain("対面相手");
  });

  it("places SP allocation practice between the SP spec and other rules", () => {
    // 「## SP 振りの実践（重要）」を「## 能力ポイント (SP) について」の直後・
    // 「## その他の固有仕様」の前に配置する設計順序を固定化する
    // (仕様 → 実践 → その他 の流れで AI が読みやすくする)。
    const spSpecIndex = SERVER_INSTRUCTIONS.indexOf(
      "## 能力ポイント (SP) について",
    );
    const practiceIndex = SERVER_INSTRUCTIONS.indexOf(
      "## SP 振りの実践（重要）",
    );
    const otherRulesIndex = SERVER_INSTRUCTIONS.indexOf(
      "## その他の固有仕様",
    );
    expect(spSpecIndex).toBeGreaterThan(-1);
    expect(practiceIndex).toBeGreaterThan(-1);
    expect(otherRulesIndex).toBeGreaterThan(-1);
    expect(spSpecIndex).toBeLessThan(practiceIndex);
    expect(practiceIndex).toBeLessThan(otherRulesIndex);
  });

  it("guides speed-tier questions to the speed tools", () => {
    // 素早さ (S ライン) の話題を calculate_stats / list_speed_tiers /
    // analyze_matchup にルーティングする設計を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("### 素早さ (S ライン)");
    expect(SERVER_INSTRUCTIONS).toContain("list_speed_tiers");
    expect(SERVER_INSTRUCTIONS).toContain("calculate_stats");
  });

  it("list_speed_tiers でスカーフ込みの比較ができるとは案内しない", () => {
    const lines = SERVER_INSTRUCTIONS.split("\n").filter((line) => line.includes("list_speed_tiers"));

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain("スカーフ");
    }
  });

  it("guides the interactive party registration workflow", () => {
    // テキスト貼付できないユーザー向けに、AI が段階的ヒアリングを行う
    // 対話スタイルを instructions で誘導する設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("パーティ登録の対話スタイル");
    expect(SERVER_INSTRUCTIONS).toContain("ケース A");
    expect(SERVER_INSTRUCTIONS).toContain("ケース B");
  });

  it("routes pasted text / screenshot cases through import_party_from_text", () => {
    // テキスト貼付・スクショ添付いずれも同じツールに集約する方針を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("import_party_from_text");
    expect(SERVER_INSTRUCTIONS).toContain("ポケソルテキスト");
    expect(SERVER_INSTRUCTIONS).toContain("スクショ");
  });

  it("mandates pokesol-text confirmation step before import", () => {
    // ハルシネーション対策として、対話結果をポケソルテキスト形式に整理し、
    // ユーザー確認を取ってから import を呼ぶフローを固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("整理ステップ");
    expect(SERVER_INSTRUCTIONS).toContain("ユーザーに確認");
    expect(SERVER_INSTRUCTIONS).toContain("calculate_stats");
  });

  it("forbids direct save_party with AI-constructed JSON", () => {
    // B-1 方式 (JSON を組み立てて save_party に直接渡す) を明示的に禁止する
    // 設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("save_party を直接呼ばない");
    expect(SERVER_INSTRUCTIONS).toContain("ユーザー確認なしに save / import を実行しない");
  });

  it("lists the ordered fields to collect during interactive hearing", () => {
    // 1 匹あたりのヒアリング順序 (名前 → 性格 → 特性 → もちもの → 技 → SP) を
    // instructions で明示する設計意図を固定化する。
    expect(SERVER_INSTRUCTIONS).toContain("ポケモン名");
    expect(SERVER_INSTRUCTIONS).toContain("性格");
    expect(SERVER_INSTRUCTIONS).toContain("特性");
    expect(SERVER_INSTRUCTIONS).toContain("もちもの");
    expect(SERVER_INSTRUCTIONS).toContain("SP 配分");
  });

  it("keeps SP range in the interactive guide aligned with constants", () => {
    // 対話中に SP 範囲を提示する箇所がマジックナンバー化せず、
    // 既存定数 (MAX_STAT_POINT_PER_STAT / MAX_STAT_POINT_TOTAL) と整合することを保証する。
    expect(SERVER_INSTRUCTIONS).toContain(
      `各 0〜${MAX_STAT_POINT_PER_STAT} / 合計 0〜${MAX_STAT_POINT_TOTAL}`,
    );
  });
});

describe("PARTY_STORAGE_INSTRUCTIONS", () => {
  it("load_party の結果の members を、そのまま分析ツールに渡すよう案内する", () => {
    expect(PARTY_STORAGE_INSTRUCTIONS).toContain("結果の members をそのまま分析ツールに渡すこと");
  });

  it("取り込みのツールに、読めない Showdown 形式の文章を渡す案内をしない", () => {
    expect(PARTY_STORAGE_INSTRUCTIONS).not.toContain("Showdown");
    expect(PARTY_STORAGE_INSTRUCTIONS).toContain("ほかの形式の文章");
  });

  it("取り込みのエラーは文章を直して呼び直し、技を取り違えるおそれがあればユーザーに確認するよう案内する", () => {
    expect(PARTY_STORAGE_INSTRUCTIONS).toContain("全員分を渡し直すこと");
    expect(PARTY_STORAGE_INSTRUCTIONS).toContain("どの技かをユーザーに確認する");
  });

  it("保存の前の確認を求め、表記の誤りだけを直した呼び直しだけを例外にする", () => {
    const [, mustRules] = PARTY_STORAGE_INSTRUCTIONS.split("### 絶対に守ること");

    expect(mustRules).toContain("ユーザー確認なしに save / import を実行しない");
    expect(mustRules).toContain("ユーザーが保存に同意した文章");
    expect(mustRules).toContain("表記の誤りだけを直して呼び直すとき");
    expect(mustRules).toContain("技を取り違えるおそれがあるときは、呼び直す前に確認する");
  });
});

describe("CORE_INSTRUCTIONS", () => {
  it("SERVER_INSTRUCTIONS の先頭部分と一致する", () => {
    expect(SERVER_INSTRUCTIONS.startsWith(CORE_INSTRUCTIONS)).toBe(true);
  });
});
