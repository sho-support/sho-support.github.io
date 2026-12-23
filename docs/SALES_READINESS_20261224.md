# HP販売の受付前確認（2026年12月24日 JST）

確認環境と本番の区別を保つ。商用受付停止中。営業開始や実決済の証跡には使わない。

## 切替前の保全

- [DB](https://github.com/sho-support/sho-support.github.io/actions/runs/51377385951) をネットワーク隔離した空のPostgreSQLに復元。永続64テーブル、権限、RLS、関数、トリガー、シーケンスを照合。復旧対象外は期限付き応答キャッシュ。Authの実ログインは別確認。
- [素材](https://github.com/sho-support/sho-support.github.io/actions/runs/51377624059) は2バケット9件、4,186,232バイト。別の非公開バケットへの復元と内容照合、試験用バケット削除を確認。本番R2には既存ファイルなし。
- 暗号化した2件は転送時にSHA-256を照合し、所有者の非公開領域に別保管。中継用の2件だけを内容照合後に削除し、残存ゼロを確認。保管後の本人用復旧鍵による再復号は未試験。[復旧手順](SALES_BACKUP_RESTORE_20261118.md) の実行IDとコミットは今回の各ログを使用。鍵そのものをリポジトリやログに出さない。
- [本番R2](https://github.com/sho-support/sho-support.github.io/actions/runs/51377386040) で専用テストデータの書込み、読戻し、削除、別バケット拒否を確認。[検査用4エンドポイント](https://github.com/sho-support/sho-support.github.io/actions/runs/51378556869) は各3経路で403。未公開の2ホストはHTTPSで404。
- [LINE](https://github.com/sho-support/sho-support.github.io/actions/runs/51377386112) は公式アカウント一致、署名付き空イベント受理。実送信0件。
- [隔離環境](https://github.com/sho-support/sho-support.github.io/actions/runs/51378556920) で3プランの公開・更新・復旧と、無料招待の入金不要・領収書なし・同意後のサイト作成を検証。

## 次の切替時

[切替候補](../sales-hosting/release-candidate-20261216.json) の7関数の版、JWT設定、配備ハッシュは照合時点で一致。依存を含む39ファイルとDB変更3件のGitオブジェクトも一致。テスト銀行のみ、商用承認なし、サイト・制作ジョブは0件。変更直前に再照合し、保全後に差分が出た場合は再取得する。

[切替手順](SALES_CUTOVER_RUNBOOK_20261116.md) に従い、旧URLとOriginなしも含め一般受付を閉じたままDB・関数を切替。販売先URLとバナー、正式ドメイン、公開モード、素材、制作、実通知とログインを限定確認。販売者情報、振込先、条件、保全記録は管理者が確認。受付開始は別操作。
