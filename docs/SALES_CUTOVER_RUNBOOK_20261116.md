# HP販売の切替・復旧手順（2026-11-16 JST）

[12月16日の販売前チェックと無料提供の手順](SALES_LAUNCH_20261216.md)

本書は実行準備であり、切替完了の記録ではない。対象は `tyhymvgjkoebetyypspj` のHP販売だけ。バンド、他の販売サービス、TrendBlog、現在のDNSを一括で変更しない。

実環境の最新照合、Authの隔離復旧、復元DBでのmigration検査は[保全と切替の記録](SALES_RECOVERY_AND_CUTOVER_20261119.md)を参照。商用配備と切替直前の照合は[12月16日の切替候補](../sales-hosting/release-candidate-20261216.json)を基準にする。[12月1日の画面改善候補](../sales-hosting/release-candidate-20261201-usability.json)、前払いの通知と納品画面を見直した[11月30日の候補](../sales-hosting/release-candidate-20261130-reviewed.json)、復元とカード更新のお知らせを検証した[11月26日の候補](../sales-hosting/release-candidate-20261126.json)も記録として残す。

## 固定した候補

- `node sales-hosting/prepare-production-cutover.mjs` で、固定したコミットから各ファイルのハッシュ、配備入口、復旧先のファイル構成、DB変更の順番を照合できる。新規の出力先パスを1つ渡すと、配備・復旧・DB変更に使う内容をローカルのJSONにまとめる。このコマンドは実環境へ接続しない。
- 11月26日候補は、7関数・依存38ファイル・3migrationと、切替前へ戻す37ファイルを固定した。11月20日候補から復元の販売条件と所有者向けのお知らせに関わる4ファイルを更新した。追加の `website-line-webhook` は、取り消し後に同じ注文IDのLINE受付で注文を再開させないために含める。切替前の7関数の版・JWT設定・配備bundleのハッシュを実環境と照合した。[隔離DB・画面の検証](https://github.com/sho-support/sho-support.github.io/actions/runs/44672871412)・[隔離LINEの検証](https://github.com/sho-support/sho-support.github.io/actions/runs/44672871499)
- [release-candidate.json](../sales-hosting/release-candidate.json) に、コミット `c3c3af8114773a22b3f4d442dc0888908d02ee1e` の6関数・依存を含む37ファイル・3migrationのSHAを記録。候補はローカルの全該当ファイルをGitHubの同一コミットと照合したもの。接続テストの分離修正後、現行のcustomer-accessはv55となったため、その配備SHAも候補manifestの切替前照合へ更新。過去のプレビュー配備を本番切替済みと扱わない。
- JWT設定は `website-api` と `website-worker` がtrue、`website-customer-access`、`website-order-api`、`website-preview`、`website-sales-setup`、`website-line-webhook` がfalse。本人・管理者の確認やLINEの署名確認は担当する関数内で行う。
- 販売画面の確認先は [販売プレビュー](https://sho-web-support-preview.zodiac-suu.workers.dev)。11月30日にトップの制作事例を枠いっぱいに表示する修正を反映した。6画面幅で表示を確認し、管理画面・無料試作・販売条件を含め、実配信の静的63項目、5 APIの事前通信と認証・入力拒否、署名なしWebhookの401を確認した。[販売プレビューの配備記録](../sales-hosting/preview-deployment.json)・[実環境の配備検証](https://github.com/sho-support/sho-support.github.io/actions/runs/46415735435)

## 12月4日の最終検査（JST）

- 現行7関数を版・JWT設定・ハッシュで照合した。本番の振込先・販売条件の承認・3件のDB変更は未登録。専用ドメイン2ホストのHTTPSと、未公開サイトの404、販売プレビューを確認した。
- 注文管理の入金欄に合計を表示し、未入力、金額の不一致、期限後の着金、電子交付への同意が空の場合に、その場で確認内容を表示する。書面へ切り替えた場合は電子交付の同意欄を送信しない。
- 配信方式の切替と一般向けの仮受付を分けた。公開準備中は旧URLとOriginなしのリクエストも含め、注文登録や通知に進まない。通常の販売開始時だけ一般受付を有効にする。
- [OpenAIのモデル料金](https://developers.openai.com/api/docs/models/gpt-6.1-sol)で2026年12月4日の標準価格を照合し、DB変更候補の確認日を更新した。切替が30日以上先になる場合は、起動前にその時点の価格を照合する。

- 隔離した3プランの通し試験とPostgreSQLのDB試験49件に合格。320〜1366pxの6画面幅で注文管理の330項目、納品サイトの334項目を検査した。[試験結果](https://github.com/sho-support/sho-support.github.io/actions/runs/47250574676)
- メールは隔離環境で招待・再設定を検査した。本番側のSMTP設定と実着信は未確認。銀行振込の購入者には、LINEで届く専用URLから素材登録・確認・更新の手続きができる。一般顧客へログイン招待や再設定を案内する場合は、本番SMTPの設定と着信を確認する。[Supabaseのメール送信条件](https://supabase.com/docs/guides/auth/auth-smtp)

## 12月1日の画面と受け付けの確認（JST）

- 注文管理で見積り準備・同意待ち・入金待ちを区別し、注文を開くと次の作業が分かるようにした。LINEテストが同じ一覧にある場合も注文IDで検索できる。販売準備設定では3つの確認項目を明示し、対象の入力を変更した場合はチェックを外す。承認済みの条件を下書きに戻す操作には確認を表示する。
- 3プランの制作ファイルを使い、6画面幅で納品前の個別プレビュー内のリンクを検査した。修正依頼は、送信直後に通信が切れても元の確認URLで受付時刻を読める。元の制作案の閲覧・承認は停止する。
- 公開後の更新フォームに、更新枠の残りと期限、直近の依頼、添付写真の枚数を表示した。同じ入力の再送では受付を重複させず、更新枠の最後の1回に2件が同時に届いた場合も無料枠として受け付けるのは1件。隔離したPostgreSQLで記録を照合した。
- [無料試作](https://sho-web-support-preview.zodiac-suu.workers.dev/website-template-preview.html?trial=1)では、サイト名・紹介文・写真を使って見た目を確認し、画像を保存できる。正式注文から制作・納品までの試験は、商用切替の手順に従う。

- 実際の販売プレビューで静的64項目とAPIの接続・認証5件を照合した。隔離PostgreSQLのDB試験49件と注文から復元までの経路試験11件、ブラウザーで制作ファイルの334項目を確認した。[プレビュー配備](https://github.com/sho-support/sho-support.github.io/actions/runs/46478406503)・[画面とDBの試験](https://github.com/sho-support/sho-support.github.io/actions/runs/46478406300)

## 11月30日の切替前確認（JST）

- 3プランの同じ架空注文で、署名付き模擬LINEを使う受付、見積りと同意、架空入金、素材登録と試験用制作物、運営者・顧客の承認、納品先での表示、更新、非公開、元のURLでの復元まで確認した。更新版の公開後も依頼が対応中のままになる問題を再現し、公開確定と同じDB処理で該当する依頼を完了するよう修正した。再確認をはさんだ更新と、別の受付済み依頼の保持も確認した。PostgreSQL 17.12の通し試験10件とDB試験49件が合格。
- 現行7関数の版・JWT設定・配備bundleのハッシュが11月26日候補の切替前記録に一致。実環境のHTTPSで5つのCORS事前通信と5つの認証・入力拒否を確認した。テスト振込先が設定済みで、正式口座・販売条件の承認・商用3migrationは未登録。正式注文・顧客サイト・制作ジョブは各0件だった。
- Webサイト、Worker、公開処理、PostgreSQLの隔離テストは計244件合格。3プランの見積り、架空入金、公開、更新、復元を検証した。PostgreSQL 17.12で試験データを暗号化して保管し、別の空DBに戻して内容の一致と匿名アクセスの拒否、Storageの行単位アクセス制御を確認した。ローカルのPostgreSQLクライアントで検証する場合は `HOSTING_QA_DATABASE_URL` にループバックの `sho_hosting_qa` を、`HOSTING_QA_PG_BIN` に `pg_dump` と `pg_restore` のある絶対パスを指定する。
- 配備候補7関数の型検査と、配備候補・復旧用の計14入口でオフラインの起動・応答確認が通った。稼働中の旧版を保全した `website-order-api` と `website-customer-access` には型検査の指摘があり、確認した動作は起動と試験リクエストへの応答。旧版はハッシュどおりに保全した。
- 実際のメール配信、外部連携を含めた別環境への復旧、切替後の実サービスでの受注から納品までの試験は残っている。ローカルのAuthとSMTP接続、実環境の履歴は[保全と切替の記録](SALES_RECOVERY_AND_CUTOVER_20261119.md)を参照。

## 販売条件・受領通知と納品画面の再検査

- 見積り依頼、料金表、特商法表記、利用条件、LINEの正式見積り、管理者設定を照合した。金額・納品期限・URL・申込期限・無料調整・維持の更新条件を支払前に明示する。同意を確認して入金記録と案件作成を行う。見積りの送信後は金額・URL・条件と承諾の記録を固定する。
- お客様都合での途中解約は事前合意済みの工程と取消不能な実費を内訳で説明し、返金額を精算する。違約金・予定損害賠償の上限、法令上の解除・損害賠償等、業者側都合や仕様不一致の場合の扱いを表示する。支払い前の無料相談と、承認済みサイトの納品後のお客様都合を区別した。根拠を確認できない相場比較を削除した。
- 時期が通常と異なる着金、合計に満たない着金、過入金は案件作成を停止して個別に確認する。実際に前払金を受領した際は受領・承諾可否の連絡を遅らせない。通常の銀行振込ではDBの受領記録と書面・電子通知書の発行を同じ注文に紐付ける。書面は管理者が印刷し遅滞なく交付する。電子交付は方式を提示後に別途同意を取得し、交付前の撤回があれば書面へ切り替える。LINEでの到達とファイル保存を確認し、必要に応じて書面を届ける。
- 注文・見積り依頼・支払案内の画面からGoogle Analyticsのスクリプトを外した。受領通知書は注文の正しいアクセスキーで読み出せる場合に限り保存できる。素材は私有のソース保管先に入れ、承認されたファイルのみ公開版へ配信する。
- 隔離PostgreSQLとR2で3プランの各注文を受付から制作Worker・公開前のファイル検査・承認・納品URLまで通した。セミオーダーは実際のテンプレート描画、1ページ・フルオーダーはモデルの応答だけを試験データへ差し替えた。受領通知、別顧客キーの拒否、公開後の更新、非公開と同一URLでの復元を検証した。納品URLから取得した同じバイトで、写真、ナビ、リンク、見出し、スマホのレイアウトを6画面幅で検査した。YouTubeの試験は埋め込みの取得先と外部リンク。
- 銀行振込の発売時の運用を検査した。カードはSandboxの再決済までの試験。本番の決済、実LINEでのこの通知書の配送、切替後のメールと公開を含む実サービスの通し試験は、隔離試験の範囲外。
- 消費者庁の[通信販売の表示事項](https://www.no-trouble.caa.go.jp/what/mailorder/)、[消費者契約法の逐条解説](https://www.caa.go.jp/policies/policy/consumer_system/consumer_contract_act/annotations/)、[比較広告の考え方](https://www.caa.go.jp/policies/policy/representation/fair_labeling/representation_regulation/comparative_advertising)を参照した。

## 実行前に必要なこと

1. [バックアップ手順](../customer-hosting-v2/BACKUP_OPERATIONS.md)どおりに実環境の保全・別保管・空環境での復元を終える。合成DBの47テストやコードの保存を代用しない。
2. `sho-customer-sites-production` は本人作成後にStandard・非公開を実検証済み。[検証記録](qa/sales-production-r2-connectivity-20261116.json)を切替時点の対象と照合する。過去の作成APIの403を現在のバケット不存在と扱わない。
3. 上記バケット限定のObject Read & Write鍵は本人がSecrets保存済み。実際の書込み・メタデータ・全バイトの読戻し・削除と、プレビューバケットHEADの403拒否を検証済み。ID/バケット名の前後空白だけを除去する修正を候補へ含めた。鍵自体は加工せず、チャットや公開Gitに貼らない。
4. `sho-websites.com` は2026年11月20日に本人が取得した。実DNS・HTTPS・配信Workerを照合済みで、標準URLは `https://s<サイトID>.sho-websites.com/` とする。[専用ゾーン設定と検証結果](../customer-hosting-v2/DNS_CUTOVER_CHECKLIST.md)
5. 本番振込先を下書き保存する。委任された販売条件と実バックアップの確認記録は管理者セッションで保存する。テスト銀行 `0000000` のまま販売条件を有効化しない。

## 切替の順序

1. 対象プロジェクト・各関数version/SHA・migration履歴・注文/ジョブ数・取得時刻を確認する。候補manifest記録から変わっていれば差分を再レビューする。進行中の処理があれば更新を止め、整合した保全点を確保する。
2. 未適用の3migrationをmanifest順に適用する。既存の同名オブジェクトがあれば再実行せず履歴と実体を照合。全体の成否・RLS・RPC ACL・初期停止状態を確認する。
3. `WEBSITE_ORDER_INTAKE_OPEN=false` を指定し、manifestの7関数を依存込みで配備してJWT設定を保存する。LINE受付を含めて配備完了を照合したうえで、無料試作・返金条件・未入金取消しを含む販売画面の配信版も照合する。
4. `CUSTOMER_R2_ACCOUNT_ID`、`CUSTOMER_R2_BUCKET`、`CUSTOMER_R2_ACCESS_KEY_ID`、`CUSTOMER_R2_SECRET_ACCESS_KEY`、`CUSTOMER_BASE_DOMAIN`、`CUSTOMER_HOSTING_DOMAIN_READY` を対象・実検証と照合する。値をログに出さない。最後に `WEBSITE_CUSTOMER_HOSTING=cloudflare-r2` の切替を行う。
5. 匿名/別顧客/非管理者を拒否すること、旧公開経路が勝手に再開しないこと、原本が非公開であること、R2公開pointerとDBが一致することを確認する。アップロード・有料AIの初期停止と費用枠を維持する。
6. 同じ配備候補を使う隔離環境で、架空注文の申込み→見積り→受付→同意記録→架空入金確認→素材→制作→管理者/顧客承認→HTTPS公開→更新→非公開→復旧を検証する。別の架空注文で未入金取消しと見積りの保持を確認する。本番側ではこの間、受付を停止したまま接続、認証、非公開設定、実際に使う外部連携を確認する。実メッセージ・有料AI・課金が必要な試験は対象と上限を明示してから行う。
7. 検証結果を確認して `WEBSITE_ORDER_INTAKE_OPEN=true` に変更し、販売を開始する。新規受付の停止時は `false` に戻す。APIの応答だけで注文から公開までの通し試験を合格にしない。

## 戻し方

- `WEBSITE_ORDER_INTAKE_OPEN=false` で新規の注文を止め、送信・制作・公開を停止する。未解決の公開処理を別処理で上書きせず、DBとR2の操作IDを照合する。
- migrationの途中で失敗したら、成功済みの版と失敗した版を履歴・実体の双方から読む。アップロードと有料AIの停止を確認し、隔離DBで原因を確かめてから次の適用を判断する。正式関数の配備とホスティングモードの切替は保留する。
- 現状の `sales-hosting/runtime/` が、Cloudflareからの未対応書込みを409で止める接続用コード。API52/顧客54/注文17/プレビュー14の動作へ戻すときは、それぞれ固有の`_shared`を取り違えない。設定関数3は配備記録と照合する。
- Worker46の全4ファイルは [runtime-baseline/website-worker.json](../sales-hosting/runtime-baseline/website-worker.json) に保存。これはソースだけの復旧用で、DB/Auth/Storage/R2バックアップではない。復旧配備では新しいversion番号になる。
- 関数復旧後も、新設テーブルや契約記録を自動DROPしない。書込みが発生した後は、確定したURL・見積り・同意・入金情報を守り、実バックアップと照合して別途復旧を判断する。
- 11月26日候補の `before.rollback_files` には、LINE受付を含む切替前の7関数を復元するファイル位置とSHA-256がある。各関数の内部パス・依存を個別に再構成し、JWT設定と一緒に確認してから復旧する。取り消した注文と既に提示した見積りの記録はDBに残す。
- `WEBSITE_CUSTOMER_HOSTING`を空に戻すとレガシー経路が再度選ばれる可能性があるため、フラグだけを消して運用再開しない。

## 一次資料・実行証拠

- [本番R2の実接続・限定キー検証](https://github.com/sho-support/sho-support.github.io/actions/runs/43886319809)
- [空白対応後の全体検査](https://github.com/sho-support/sho-support.github.io/actions/runs/43886319719)

- [全体検査結果](https://github.com/sho-support/sho-support.github.io/actions/runs/43741391002)
- [R2作成APIと必須権限](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/create/)
- [R2トークンの権限とバケット限定](https://developers.cloudflare.com/r2/api/tokens/)
- [Supabaseバックアップの範囲](https://supabase.com/docs/guides/platform/backups)
