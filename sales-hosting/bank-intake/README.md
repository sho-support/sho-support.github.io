# Web見積り受付 2026-12-30

販売ページ https://sho-web-support-preview.zodiac-suu.workers.dev/website-support.html

Supabase website-order-api v24 (verify_jwt=false, unchanged), bundle 4dfd816e8c6da786e0c6f3616aaa40a1a0086364d442cde3fc407c7d9576bedd.
The December 24 manifest describes the closed rollback baseline. The v24 delta is in website-order-api.patch, relative to the configured v23 source. Shared modules are unchanged. Preserve the origin restriction and the required request ID when redeploying. Reverting to v23 closes intake.

3プランの見積り依頼を受け付け、LINEで条件と金額を確認して銀行振込へ進む。カード決済は管理者のテスト用のみ。再確認は sales-hosting/verify-closed-production.mjs で行う。旧サイトと直接の受付は引き続き停止。
