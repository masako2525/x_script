X Quick Action & Snap Pager (v4.10) 分割管理フォルダ
====================================================

■ 使い方（更新・反映手順）
1. 変更したい機能の .js ファイルだけ編集・差し替えする
2. build.bat をダブルクリックする
   -> dist\x_quick_action.user.js が自動生成され、
      同時に全文がクリップボードへ自動コピーされます（日本語・絵文字対応）
3. Tampermonkey の編集画面を開き、Ctrl+A -> Ctrl+V -> Ctrl+S で保存

■ ファイル構成
- build.bat             : ビルド＆クリップボードコピー実行用（ダブルクリック）
- build.ps1             : 結合処理本体（UTF-8・絵文字文字化け防止用）
- 00_meta.js            : UserScriptヘッダ、全設定値、共通ユーティリティ・状態変数
- 01_limiter_alert.js   : 自主リミッター、API通信/トースト失敗検知、右上ステータスバッジ
- 02_ad_guard.js        : 共通CSS、広告判定・枠・帯・折りたたみ制御
- 03_queue_cursor.js    : マウスポインタ追従キューバッジ、遅延キューワーカー、閉鎖警告
- 04_video_dl.js        : ポストID抽出、ローカルPythonサーバー動画DL連携
- 05_pager_main.js      : 吸着めくり、いいね/ブクマ/フォロー処理、キーボード操作、起動処理
- dist\x_quick_action.user.js : 結合済みスクリプト（初期状態もビルド済み）

■ ファイルの並び順ルール
- build.ps1 は先頭が「数字_」で始まる .js ファイルを名前順に結合します。
- 00_meta.js で (function () { を開き、05_pager_main.js の末尾で })(); を閉じています。
