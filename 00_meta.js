// ==UserScript==
// @name         X Quick Action & Snap Pager
// @namespace    https://x.com/
// @version      4.10
// @description  X吸着めくり＋遅延キュー(マウスポインタ追従空き枠バッジ＆待機中保護)＋自主リミッター＋フォロー安全間隔＋広告枠/誤爆ロック/スキップ/折りたたみ＋動画DLモード＋失敗自動停止
// @match        https://x.com/*
// @match        https://twitter.com/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      127.0.0.1
// @connect      localhost
// ==/UserScript==

(function () {
  "use strict";

  // ===== 基本設定 =====
  const AUTO_LIKE = true;                  // 通常TL：いいね（未いいね時のみ）
  const AUTO_BOOKMARK = true;              // 通常TL：ブックマーク（未ブクマ時のみ）
  const AUTO_FOLLOW = true;                // 通常TL：フォロー（未フォロー時のみ）
  const AUTO_FOLLOW_ON_ACTION_KEY = true;  // falseにすると q/End/○ ではフォローせず、fキー専用にする
  const AUTO_FOLLOW_VIA_MENU = true;       // 「もっと見る（…）」メニュー経由でフォロー
  const AUTO_FOLLOW_VIA_HOVERCARD = true;  // メニューで見つからない場合のフォールバック

  // ===== 安全弁：遅延キュー（いいね・ブクマを裏でランダム遅延消化） =====
  const ENABLE_DELAY_QUEUE = true;           // true=いいね/ブクマをキューに積んで即次へ進む
  const QUEUE_MAX_SIZE = 4;                  // 同時待機の上限（仮想スクロールで要素が消えない範囲: 3〜5推奨）
  const QUEUE_DELAY_MIN_MS = 1500;           // キュー1件ごとの最小待機時間(ms)
  const QUEUE_DELAY_MAX_MS = 4000;           // キュー1件ごとの最大待機時間(ms)
  const QUEUE_STEP_DELAY_MIN_MS = 450;       // 同じポスト内でのいいね↔ブクマ間隔 最小(ms)
  const QUEUE_STEP_DELAY_MAX_MS = 1200;      // 同じポスト内でのいいね↔ブクマ間隔 最大(ms)
  const QUEUE_RANDOMIZE_ORDER = true;        // いいねとブクマの実行順をランダムに入れ替える
  const WARN_BEFORE_UNLOAD_WHEN_QUEUED = true; // キュー待機中にタブを閉じようとしたら警告を出す

  // ===== ポインタ追従キュー表示設定 =====
  const ENABLE_CURSOR_QUEUE_BADGE = true;    // true=マウスポインタ横にキュー空き枠をぶら下げる
  const CURSOR_QUEUE_ALWAYS_SHOW = false;    // false=キュー稼働中＆完了直後のみ表示 / true=常時表示
  const CURSOR_OFFSET_X = 16;                // ポインタからの右オフセット(px)
  const CURSOR_OFFSET_Y = 20;                // ポインタからの下オフセット(px)
  const SHOW_TOP_RIGHT_QUEUE_BADGE = true;   // 右上の「閉じないでください＋キャンセル✕」バッジも併用するか

  // ===== 安全弁：フォローのクールダウン間隔 =====
  const FOLLOW_COOLDOWN_MIN_MS = 20000;      // フォロー後の最小待機時間(ms) 例: 20秒
  const FOLLOW_COOLDOWN_MAX_MS = 45000;      // フォロー後の最大待機時間(ms) 例: 45秒

  // ===== 安全弁：自主リミッター（時間あたりの上限・リロード後も記憶） =====
  const ENABLE_SELF_LIMITER = true;          // true=Xに制限される前に自分で自動停止する
  const SELF_LIMITS = {
    // 0 または null にした項目は無制限。認証直後は低め推奨
    follow:   { per10Min: 4,  perHour: 12, perDay: 30  },
    like:     { per10Min: 18, perHour: 50, perDay: 180 },
    bookmark: { per10Min: 18, perHour: 50, perDay: 180 },
  };

  // ===== 広告（プロモーション）対策設定 =====
  const AD_ENABLE_HIGHLIGHT = true;        // ① 広告ポストに赤い枠線＋上部「📢 広告」帯を表示
  const AD_BLOCK_ACTION = true;            // ② 広告ポストへの一括操作（いいね/ブクマ/フォロー/DL）をロック
  const AD_SKIP_ON_PAGER = true;           // ③ 吸着めくり（PageDown/j, PageUp/k）で広告を自動スキップ
  const AD_DISPLAY_MODE = "collapse";      // ④ 広告の表示: "collapse"=薄暗く折りたたむ(開くボタン付) / "dim"=薄暗くするのみ / "hide"=完全非表示 / "none"=そのまま
  const AD_DETECT_PR_HASHTAG = false;      // trueにすると本文中の #PR / 【PR】 等の企業案件ポストも広告扱いにする

  // ===== 失敗検知・安全装置設定（フォロー／いいね／ブックマーク） =====
  const ENABLE_FOLLOW_FAIL_ALERT = true;     // フォロー失敗を検知する
  const AUTO_PAUSE_FOLLOW_ON_FAIL = true;    // フォロー制限検知時にそのタブの自動フォローを自動停止
  const ENABLE_LIKE_FAIL_ALERT = true;       // いいね失敗を検知する
  const AUTO_PAUSE_LIKE_ON_FAIL = true;      // いいね制限検知時にそのタブの自動いいねを自動停止
  const ENABLE_BOOKMARK_FAIL_ALERT = true;   // ブクマ失敗を検知する
  const AUTO_PAUSE_BOOKMARK_ON_FAIL = true;  // ブクマ制限検知時にそのタブの自動ブクマを自動停止
  const SHOW_FAIL_TOAST = true;              // true=失敗時に左下へ小さいトースト通知も出す / false=右上バッジのみ
  const ALERT_BEEP_SOUND = false;            // trueにすると検知時にビープ音も鳴らす

  // ===== 動画DLモード設定（検索ページ＆アカウントのメディア欄） =====
  const ENABLE_VIDEO_DL_ON_SEARCH = true;  // /search を開いたとき動画DLモードに切替
  const ENABLE_VIDEO_DL_ON_MEDIA = true;   // /ユーザー名/media を開いたとき動画DLモードに切替
  const LOCAL_SERVER_URL = "http://127.0.0.1:8765/download";
  const VIDEO_DL_ALSO_LIKE = true;         // trueにすると動画DL成功時（または済DL時）にいいねも押す
  const VIDEO_DL_ALSO_BOOKMARK = true;     // trueにすると動画DL成功時（または済DL時）にブクマも押す

  const AUTO_NEXT_AFTER_ACTION = true;     // 一括処理／DL完了後に自動で次のポストへ進む
  const AUTO_NEXT_ON_MOUSE_CLICK = true;   // マウスクリック時も自動で次へ進む
  const DISABLE_PAGER_ON_STATUS_PAGE = true;   // ツイート詳細(/status/...)では吸着めくりを無効化
  const DISABLE_BUTTON_ON_STATUS_PAGE = false; // trueにするとツイート詳細ではボタン自体を非表示

  const NEXT_KEYS = ["PageDown", "j"];     // 次のポストへ
  const PREV_KEYS = ["PageUp", "k"];       // 前のポストへ
  const ACTION_KEYS = ["End", "q"];        // 選択中ポストのボタンを実行
  const FOLLOW_ONLY_KEYS = ["f"];          // 選択中ポストの投稿者を手動で単発フォロー（自主リミッター対象）
  const TOP_OFFSET = 64;                   // 通常TL・メディア欄の固定ヘッダー余白(px)
  const SEARCH_TOP_OFFSET = 116;           // 検索ページ(/search)の固定ヘッダー余白(px)
  const SMOOTH_SCROLL = false;             // false=瞬時めくり / true=滑らかスクロール
  const FIT_MEDIA_HEIGHT = false;          // trueにすると縦長メディアを68vhに収める

  const DEBUG = false;

  // ===== 共通ユーティリティ・共有状態 =====
  const pageWin = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

  const log = (...args) => {
    if (DEBUG) console.log("[XQA]", ...args);
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const randDelay = (min, max) => sleep(randInt(min, max));

  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const RESERVED_ROOTS = new Set([
    "home", "explore", "notifications", "messages", "search",
    "compose", "settings", "i", "hashtag", "tos", "privacy"
  ]);

  const isStatusPage = () => /\/status\/\d+/.test(location.pathname);
  const isSearchPage = () =>
    location.pathname === "/search" || location.pathname.startsWith("/search/");
  const isMediaPath = (pathname) => {
    const m = (pathname || "").match(/^\/([A-Za-z0-9_]{1,30})\/media(\/|$)/i);
    return Boolean(m && !RESERVED_ROOTS.has(m[1].toLowerCase()));
  };
  const isMediaPage = () => isMediaPath(location.pathname);

  let lastNonStatusPath = isStatusPage() ? "" : location.pathname;
  function updateNavigationState() {
    if (!isStatusPage()) {
      lastNonStatusPath = location.pathname;
    }
  }
  const isFromMediaPage = () => isStatusPage() && isMediaPath(lastNonStatusPath);
  const isPagerDisabled = () => DISABLE_PAGER_ON_STATUS_PAGE && isStatusPage();
  const isVideoDlMode = () =>
    (ENABLE_VIDEO_DL_ON_SEARCH && isSearchPage()) ||
    (ENABLE_VIDEO_DL_ON_MEDIA && (isMediaPage() || isFromMediaPage()));
  const getTopOffset = () => (isSearchPage() ? SEARCH_TOP_OFFSET : TOP_OFFSET);

  let currentArticle = null;
  let lastKeyNavTime = 0;
  let isActionRunning = false;
  let pendingMove = null;

  const actionQueue = [];
  let queueWorkerRunning = false;
  let queueActiveItem = null;
  let queueCancelledCount = 0;
  let nextFollowAllowedAt = 0;

  const ACTION_META = {
    follow: {
      label: "フォロー",
      autoLabel: "自動フォロー",
      badgeIcon: "⛔",
      badgeBg: "#b91c1c",
      badgeBorder: "#fca5a5",
      alertEnabled: () => ENABLE_FOLLOW_FAIL_ALERT,
      autoPauseEnabled: () => AUTO_PAUSE_FOLLOW_ON_FAIL,
      isAutoActive: () => AUTO_FOLLOW,
    },
    like: {
      label: "いいね",
      autoLabel: "自動いいね",
      badgeIcon: "💔",
      badgeBg: "#be185d",
      badgeBorder: "#f9a8d4",
      alertEnabled: () => ENABLE_LIKE_FAIL_ALERT,
      autoPauseEnabled: () => AUTO_PAUSE_LIKE_ON_FAIL,
      isAutoActive: () => AUTO_LIKE || VIDEO_DL_ALSO_LIKE,
    },
    bookmark: {
      label: "ブックマーク",
      autoLabel: "自動ブクマ",
      badgeIcon: "🔖",
      badgeBg: "#b45309",
      badgeBorder: "#fcd34d",
      alertEnabled: () => ENABLE_BOOKMARK_FAIL_ALERT,
      autoPauseEnabled: () => AUTO_PAUSE_BOOKMARK_ON_FAIL,
      isAutoActive: () => AUTO_BOOKMARK || VIDEO_DL_ALSO_BOOKMARK,
    },
  };

  const ACTION_TYPES = ["follow", "like", "bookmark"];
  const pausedByError = { follow: false, like: false, bookmark: false };
  const lastAttemptAt = { follow: 0, like: 0, bookmark: 0 };
  const failCountByType = { follow: 0, like: 0, bookmark: 0 };
  const lastReasonByType = { follow: "", like: "", bookmark: "" };
