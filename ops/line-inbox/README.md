# 公式LINEの相談受付

2026-12-30 JST に website-line-webhook v28 を反映。既存のリリース用ハッシュを固定した v27 との差分は webhook.patch に保存。バンドルのSHA-256は 5df692553ff4cc2bb3460d21ce6ba281a20ba99cca5eb51e10e7b60cedcc2603。

次回の再配備では v27 に戻さず、作業用チェックアウトのルートで git apply ops/line-inbox/webhook.patch を適用し、website-line-webhook ディレクトリで node ../../../ops/line-inbox/offline.mjs を実行。既存の共有モジュールとLINE署名検証を維持する。

本人の個別トークのテキストを対象とする。新規相談は問い合わせ番号、連携した注文は注文番号、対象サイトの確定した相談はSITE IDとサイト名で照合する。氏名欄はLINE表示名。複数候補の場合は推測でサイトを決めない。管理者の通知が届かない場合は website_line_inbox.notified_at が null の行を確認する。通知APIの受理は既読を保証しない。顧客への料金判断や個別返信は自動化していない。返信は公式LINEで宛先を確認して行う。