# 見積り同意後のカード決済リンク（未公開）

運営管理者がリンクを発行し、Stripe照会後に入金を手動で記録する方式。決済の自動反映、カードの自動更新、LINE自動送信は行わない。決済完了後のブラウザ遷移で入金扱いにしない。

## 有効化前

- SHOの販売に使う加盟店と本番の決済可否をStripeで確認。銀行振込との重複や見積り変更、期限切れ時に旧セッションを失効・照合してから次の手段を提示する運用を確定。現在は期限切れや差替えで再発行を停止する。
- 決済方法の販売表記・契約条件・見積り・受領記録と website-payment.html の card-received / card-cancelled の表示を整える。カード入金を振込扱いにしない。
- slots.sql は未適用。DB移行を確認し、service_role のみ利用可能とする。セッションIDはクライアントに返さない。
- Supabase関数 website-card-links はJWT検証有効で配備。website-card-test/core.mjs の acceptedOrder も必要。制限キー SHO_CHECKOUT_LIVE_KEY はサーバーのみで管理。SHO_CARD_LINKS_ENABLED 未設定時は無効。
- admin.mjs を admin/card-links.mjs に配置し admin.patch を適用。管理者のみ表示、金額・再読込・照会・期限・返金・二重入金対策の動作を確認後に公開する。
- オフラインの確認は Node 24 で node supabase/functions/website-card-links/offline.test.mjs を実行。StripeやDBへの実接続は行わない。
