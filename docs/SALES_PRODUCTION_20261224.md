# 2026年12月24日 本番処理の更新（一般受付は停止中）

[本番構成と配備ハッシュ](../sales-hosting/closed-production-20261224.json) / [本人設定後のDB復元照合](https://github.com/sho-support/sho-support.github.io/actions/runs/51474474842) / [受付停止と認証](https://github.com/sho-support/sho-support.github.io/actions/runs/51475279020) / [確認用画面](https://github.com/sho-support/sho-support.github.io/actions/runs/51475374738)

- DB変更3件を名前順ではなく候補記載順に適用。Supabaseの適用履歴は実行時の版番号になる。新設8テーブルはRLS有効。新規29関数は匿名、一般ログインとも直接実行権限なし。アップロード、有料AIは停止。
- 本番7関数は候補の各ファイルを functions/ 相対で配置。[配備時の置換式](../sales-hosting/verify-closed-production.mjs)で明示した非秘密設定4件を配備用コード内で固定。元の環境変数は変更していない。復旧・再配備時に通常版をそのまま上書きしない。秘密情報は環境からだけ読み込む。
- 受付停止中は新規注文APIに正常な形式でアクセスしても409。一般受付は環境変数だけでは再開しない。起動前に正式販売URLと制作元リンク、必要な素材アップロード・制作手段、利用上限、実際のログインと通知、限定テストでの納品を照合する。受付再開時は注文処理と管理画面の状態判定の設定をそろえ、公開範囲と旧URL経路を確認する。
- 銀行・事業者設定は管理者の保存内容を維持。上書きや再承認なし。復旧用暗号化DBは外部に非公開保存。素材は[同日保全](SALES_READINESS_20261224.md)後に更新なし。
