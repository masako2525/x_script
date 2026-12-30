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

  // ==================== [01_limiter_alert.js] ====================
  // ===== 自主リミッター（localStorage 永続化） =====
  const LIMIT_STORAGE_KEY = "xqa_self_limit_history_v1";
  const MS_10M = 10 * 60 * 1000;
  const MS_1H = 60 * 60 * 1000;
  const MS_24H = 24 * 60 * 60 * 1000;
  const selfLimitNotifiedState = { follow: false, like: false, bookmark: false };

  let lastAlertKey = "";
  let lastAlertAt = 0;

  function loadActionHistory() {
    const empty = { follow: [], like: [], bookmark: [] };
    try {
      const raw = localStorage.getItem(LIMIT_STORAGE_KEY);
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      const cutoff = Date.now() - MS_24H;
      for (const t of ACTION_TYPES) {
        if (Array.isArray(parsed[t])) {
          empty[t] = parsed[t].filter((ts) => typeof ts === "number" && ts > cutoff);
        }
      }
    } catch {}
    return empty;
  }

  function saveActionHistory(hist) {
    try {
      localStorage.setItem(LIMIT_STORAGE_KEY, JSON.stringify(hist));
    } catch {}
  }

  function recordSelfAction(type) {
    if (!ACTION_TYPES.includes(type)) return;
    const hist = loadActionHistory();
    hist[type].push(Date.now());
    saveActionHistory(hist);
    updateStatusBadges();
  }

  function formatWaitDuration(ms) {
    if (ms <= 0) return "まもなく";
    const totalSec = Math.ceil(ms / 1000);
    if (totalSec < 60) return `${totalSec}秒`;
    const totalMin = Math.ceil(totalSec / 60);
    if (totalMin < 60) return `${totalMin}分`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}時間${m}分` : `${h}時間`;
  }

  function getSelfLimitStatus(type) {
    const cfg = SELF_LIMITS[type] || {};
    const hist = loadActionHistory();
    const list = hist[type] || [];
    const now = Date.now();

    const list10m = list.filter((ts) => now - ts < MS_10M);
    const list1h = list.filter((ts) => now - ts < MS_1H);
    const list24h = list.filter((ts) => now - ts < MS_24H);

    const counts = {
      per10Min: list10m.length,
      perHour: list1h.length,
      perDay: list24h.length,
    };

    if (!ENABLE_SELF_LIMITER) {
      return { limited: false, counts, waitMs: 0, windowLabel: "" };
    }

    const checks = [
      { key: "per10Min", max: cfg.per10Min, arr: list10m, win: MS_10M, label: "10分上限" },
      { key: "perHour", max: cfg.perHour, arr: list1h, win: MS_1H, label: "1時間上限" },
      { key: "perDay", max: cfg.perDay, arr: list24h, win: MS_24H, label: "24時間上限" },
    ];

    let worst = null;
    for (const c of checks) {
      if (typeof c.max === "number" && c.max > 0 && c.arr.length >= c.max) {
        const oldest = c.arr[0];
        const waitMs = Math.max(1000, oldest + c.win - now);
        if (!worst || waitMs > worst.waitMs) {
          worst = {
            limited: true,
            counts,
            waitMs,
            windowLabel: `${c.label}(${c.arr.length}/${c.max})`,
          };
        }
      }
    }

    if (worst) return worst;
    return { limited: false, counts, waitMs: 0, windowLabel: "" };
  }

  function buildLimitTooltip(type, status) {
    const cfg = SELF_LIMITS[type] || {};
    const fmt = (cur, max) => (max > 0 ? `${cur}/${max}` : `${cur}/無制限`);
    return (
      `10分: ${fmt(status.counts.per10Min, cfg.per10Min)}\n` +
      `1時間: ${fmt(status.counts.perHour, cfg.perHour)}\n` +
      `24時間: ${fmt(status.counts.perDay, cfg.perDay)}`
    );
  }

  function canPauseType(type) {
    const meta = ACTION_META[type];
    return Boolean(meta && meta.autoPauseEnabled() && meta.isAutoActive());
  }

  function getMostRecentAttemptType(withinMs = 25000) {
    const now = Date.now();
    let bestType = null;
    let bestTime = 0;
    for (const t of ACTION_TYPES) {
      if (lastAttemptAt[t] > bestTime && now - lastAttemptAt[t] < withinMs) {
        bestTime = lastAttemptAt[t];
        bestType = t;
      }
    }
    return bestType;
  }

  function getPendingQueueCount() {
    return actionQueue.length + (queueActiveItem ? 1 : 0);
  }

  // ===== トースト通知（左下・小型） =====
  const TOAST_ID = "xqa-alert-toast";
  function showToast(msg, bg = "#991b1b", duration = 5000) {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: "fixed",
        bottom: "24px",
        left: "24px",
        zIndex: "10000",
        maxWidth: "min(460px, 85vw)",
        padding: "10px 16px",
        borderRadius: "10px",
        color: "#fff",
        fontSize: "13px",
        fontWeight: "700",
        lineHeight: "1.45",
        whiteSpace: "pre-line",
        fontFamily: "system-ui, sans-serif",
        boxShadow: "0 6px 18px rgba(0, 0, 0, 0.4)",
        border: "1px solid rgba(255, 255, 255, 0.25)",
        pointerEvents: "none",
        transition: "opacity 0.2s",
      });
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.background = bg;
    el.style.opacity = "1";
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.style.opacity = "0";
    }, duration);
  }

  // ===== 右上ステータスバッジ群（キュー待機中・自主上限・エラー停止中） =====
  const PAUSE_CONTAINER_ID = "xqa-pause-badge-container";

  function playAlertBeep() {
    if (!ALERT_BEEP_SOUND) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      for (const offset of [0, 0.18]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(660, now + offset);
        gain.gain.setValueAtTime(0.08, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.14);
      }
    } catch {}
  }

  function updateStatusBadges(highlightTypes = []) {
    updateCursorQueueBadge();

    const highlightSet = new Set(highlightTypes);
    const pendingCount = getPendingQueueCount();
    const showTopQueue = SHOW_TOP_RIGHT_QUEUE_BADGE && pendingCount > 0;

    const activePaused = ACTION_TYPES.filter(
      (t) => pausedByError[t] && ACTION_META[t].isAutoActive()
    );

    const activeSelfLimited = [];
    for (const t of ACTION_TYPES) {
      if (!ACTION_META[t].isAutoActive()) continue;
      if (pausedByError[t]) continue;
      const st = getSelfLimitStatus(t);
      if (st.limited) {
        activeSelfLimited.push({ type: t, status: st });
        if (!selfLimitNotifiedState[t]) {
          selfLimitNotifiedState[t] = true;
          showToast(
            `🛡️ ${ACTION_META[t].autoLabel}が自主上限(${st.windowLabel})に到達\nあと約${formatWaitDuration(st.waitMs)}で自動再開します`,
            "#1e3a8a",
            5000
          );
        }
      } else {
        selfLimitNotifiedState[t] = false;
      }
    }

    const needContainer =
      showTopQueue || activePaused.length > 0 || activeSelfLimited.length > 0;

    let container = document.getElementById(PAUSE_CONTAINER_ID);
    if (!needContainer) {
      if (container) container.remove();
      return;
    }

    if (!container) {
      container = document.createElement("div");
      container.id = PAUSE_CONTAINER_ID;
      Object.assign(container.style, {
        position: "fixed",
        top: "12px",
        right: "16px",
        zIndex: "2147483640",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: "8px",
        fontFamily: "system-ui, sans-serif",
      });
      document.body.appendChild(container);
    }

    container.textContent = "";

    // 1. 遅延キュー待機中マーク（キャンセルボタン＆閉鎖注意用）
    if (showTopQueue) {
      const qWrap = document.createElement("div");
      qWrap.className = "xqa-queue-badge";
      Object.assign(qWrap.style, {
        display: "flex",
        alignItems: "center",
        gap: "8px",
        padding: "7px 12px",
        borderRadius: "9999px",
        border: "2px solid #fdba74",
        background: "#c2410c",
        color: "#fff",
        fontSize: "13px",
        fontWeight: "800",
        fontFamily: "system-ui, sans-serif",
        boxShadow: "0 4px 16px rgba(0,0,0,0.45)",
      });

      const dot = document.createElement("span");
      dot.className = "xqa-pulse-dot";
      qWrap.appendChild(dot);

      const textSpan = document.createElement("span");
      textSpan.textContent = `⏳ キュー処理中: 残り${pendingCount}件（閉じないでください）`;
      qWrap.appendChild(textSpan);

      if (actionQueue.length > 0) {
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.textContent = "✕";
        cancelBtn.title = "待機中のキューをキャンセルしてすぐ閉じられるようにする";
        Object.assign(cancelBtn.style, {
          border: "1px solid rgba(255,255,255,0.45)",
          borderRadius: "9999px",
          background: "rgba(0,0,0,0.28)",
          color: "#fff",
          fontSize: "11px",
          fontWeight: "800",
          padding: "1px 6px",
          cursor: "pointer",
        });
        cancelBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          cancelPendingQueue();
        });
        qWrap.appendChild(cancelBtn);
      }

      container.appendChild(qWrap);
    }

    // 2. 自主リミッター上限到達バッジ
    for (const { type: t, status } of activeSelfLimited) {
      const meta = ACTION_META[t];
      const badge = document.createElement("button");
      badge.type = "button";
      Object.assign(badge.style, {
        padding: "7px 14px",
        borderRadius: "9999px",
        border: "2px solid #93c5fd",
        background: "#1e3a8a",
        color: "#fff",
        fontSize: "12.5px",
        fontWeight: "800",
        fontFamily: "system-ui, sans-serif",
        boxShadow: "0 4px 16px rgba(0,0,0,0.45)",
        cursor: "pointer",
      });
      const tip = buildLimitTooltip(t, status);
      badge.title = `${meta.label}の自主リミッター発動中（時間経過で自動再開）\n${tip}`;
      badge.textContent = `🛡️ ${meta.label}自主上限（あと${formatWaitDuration(status.waitMs)}）`;
      badge.addEventListener("click", () => {
        showToast(
          `🛡️ ${meta.label}の現在カウント\n${tip}\n解除まであと約${formatWaitDuration(status.waitMs)}`,
          "#1e3a8a",
          4500
        );
      });
      container.appendChild(badge);
    }

    // 3. エラー検知による自動停止バッジ
    for (const t of activePaused) {
      const meta = ACTION_META[t];
      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = highlightSet.has(t) ? "xqa-pause-badge xqa-badge-pop" : "xqa-pause-badge";
      Object.assign(badge.style, {
        padding: "8px 14px",
        borderRadius: "9999px",
        border: `2px solid ${meta.badgeBorder}`,
        background: meta.badgeBg,
        color: "#fff",
        fontSize: "13px",
        fontWeight: "800",
        fontFamily: "system-ui, sans-serif",
        boxShadow: "0 4px 16px rgba(0,0,0,0.45)",
        cursor: "pointer",
      });
      const reasonTip = lastReasonByType[t] ? `\n停止理由: ${lastReasonByType[t]}` : "";
      badge.title = `クリックすると${meta.autoLabel}の一時停止を解除します${reasonTip}`;
      badge.textContent = `${meta.badgeIcon} ${meta.autoLabel}停止中（クリックで再開）`;
      badge.addEventListener("click", () => {
        pausedByError[t] = false;
        updateStatusBadges();
        showToast(`${meta.autoLabel}を再開しました`, "#15803d", 3000);
      });
      container.appendChild(badge);
    }
  }

  function handleActionFail({
    type = "follow",
    detail,
    source,
    shouldPause = true,
    pauseAll = false,
  }) {
    const meta = ACTION_META[type] || ACTION_META.follow;
    if (!meta.alertEnabled()) return;

    const dedupeKey = `${type}|${detail}`;
    const now = Date.now();
    if (dedupeKey === lastAlertKey && now - lastAlertAt < 2500) {
      return;
    }
    lastAlertKey = dedupeKey;
    lastAlertAt = now;
    failCountByType[type] = (failCountByType[type] || 0) + 1;

    const timeStr = new Date().toLocaleTimeString("ja-JP", { hour12: false });
    const summaryLine = (detail || "").split("\n")[0];
    const newlyPaused = [];

    if (shouldPause) {
      const targets = pauseAll ? ACTION_TYPES : [type];
      for (const t of targets) {
        if (canPauseType(t)) {
          if (!pausedByError[t]) {
            newlyPaused.push(t);
          }
          pausedByError[t] = true;
          lastReasonByType[t] = `${summaryLine} (${timeStr} / ${source})`;
        }
      }
      if (pauseAll && actionQueue.length > 0) {
        cancelPendingQueue();
      }
      updateStatusBadges(newlyPaused.length > 0 ? newlyPaused : [type]);
    }

    playAlertBeep();

    if (SHOW_FAIL_TOAST) {
      const pausedLabels = newlyPaused.map((t) => ACTION_META[t].autoLabel);
      const header =
        pausedLabels.length > 0
          ? `${meta.badgeIcon} ${pausedLabels.join("・")}を自動停止`
          : `${meta.badgeIcon} ${meta.label}失敗を検知`;
      showToast(`${header}\n${summaryLine}`, meta.badgeBg, 5000);
    }
  }

  // ===== API通信フック（fetch / XHR）：フォロー・いいね・ブックマーク監視 =====
  const FOLLOW_API_RE =
    /\/friendships\/create(\.json)?(\?|$)|\/graphql\/[^/]+\/[^/?]*Follow(?!ers|ing)/i;
  const LIKE_API_RE =
    /\/graphql\/[^/]+\/[^/?]*FavoriteTweet(\?|$)|\/favorites\/create(\.json)?(\?|$)/i;
  const BOOKMARK_API_RE =
    /\/graphql\/[^/]+\/[^/?]*CreateBookmark(\?|$)|\/bookmarks\/create(\.json)?(\?|$)/i;

  function detectApiActionType(url) {
    if (!url) return null;
    const s = String(url);

    if (!/unfollow|destroy/i.test(s) && FOLLOW_API_RE.test(s)) {
      return "follow";
    }
    if (!/unfavorite|destroy/i.test(s) && LIKE_API_RE.test(s)) {
      return "like";
    }
    if (!/delete|remove|destroy/i.test(s) && BOOKMARK_API_RE.test(s)) {
      return "bookmark";
    }
    return null;
  }

  function explainXErrorCode(type, code, httpStatus) {
    const label = ACTION_META[type]?.label || "操作";

    if (code === 326) return "アカウントの一時ロック／人間認証が要求されています";
    if (code === 226) return "自動化判定により操作がブロックされました";
    if (code === 88 || httpStatus === 429) return `${label}のレート制限（短時間の操作が多すぎます）`;

    if (type === "follow") {
      if (code === 161) return "フォロー上限に到達しました（1日の上限またはフォロー比率上限）";
      if (code === 162) return "相手からブロックされているためフォローできません";
      if (code === 108) return "対象ユーザーが見つかりません";
    }
    if (type === "like") {
      if (code === 344) return "いいねの上限に到達しました";
      if (code === 144) return "対象ポストが削除済みか見つかりません";
      if (code === 136) return "相手からブロックされているためいいねできません";
    }
    if (type === "bookmark") {
      if (code === 144) return "対象ポストが削除済みか見つかりません";
      if (code === 136) return "相手からブロックされているためブックマークできません";
    }

    if (httpStatus === 403) return `${label}が拒否されました（制限・認証・ブロック等の可能性）`;
    if (httpStatus >= 500) return "Xサーバー側の一時エラーです";
    return `${label}処理が拒否されました`;
  }

  function inspectApiResponse(type, httpStatus, bodyText, url) {
    let parsed = null;
    if (bodyText) {
      try {
        parsed = JSON.parse(bodyText);
      } catch {}
    }

    const errors = parsed && Array.isArray(parsed.errors) ? parsed.errors : [];
    const hasError = httpStatus === 0 || httpStatus >= 400 || errors.length > 0;
    if (!hasError) return;

    const firstErr = errors[0] || {};
    const code = typeof firstErr.code === "number" ? firstErr.code : null;
    const rawMsg = firstErr.message || (parsed && parsed.error) || "";

    if (type === "follow" && code === 160) return;
    if (type === "like" && (code === 139 || /already favorited|already liked/i.test(rawMsg))) return;
    if (type === "bookmark" && /already bookmarked/i.test(rawMsg)) return;

    const reason = explainXErrorCode(type, code, httpStatus);
    const codeTag = code !== null ? `Code ${code}` : `HTTP ${httpStatus || "ERR"}`;
    const detail = rawMsg
      ? `${reason} [${codeTag}]\n${rawMsg}`
      : `${reason} [${codeTag}]`;

    const isTargetSideIssue =
      (type === "follow" && (code === 162 || code === 108)) ||
      ((type === "like" || type === "bookmark") && (code === 144 || code === 136));

    const isAccountWideAlert = code === 226 || code === 326;

    log(`${type} API failed:`, { httpStatus, code, rawMsg, url });
    handleActionFail({
      type,
      detail,
      source: "API応答監視",
      shouldPause: !isTargetSideIssue,
      pauseAll: isAccountWideAlert,
    });
  }

  function installNetworkHooks() {
    if (pageWin.__xqaNetHookInstalled) return;
    pageWin.__xqaNetHookInstalled = true;

    const origFetch = pageWin.fetch;
    if (typeof origFetch === "function") {
      pageWin.fetch = function (input, init) {
        const url =
          typeof input === "string"
            ? input
            : input && typeof input.url === "string"
            ? input.url
            : String(input || "");
        const actionType = detectApiActionType(url);
        if (actionType) lastAttemptAt[actionType] = Date.now();

        const promise = origFetch.apply(this, arguments);
        if (!actionType) return promise;

        promise
          .then((res) => {
            try {
              res
                .clone()
                .text()
                .then((txt) => inspectApiResponse(actionType, res.status, txt, url))
                .catch(() => inspectApiResponse(actionType, res.status, "", url));
            } catch {
              inspectApiResponse(actionType, res.status, "", url);
            }
          })
          .catch(() => {
            inspectApiResponse(actionType, 0, "", url);
          });

        return promise;
      };
    }

    const XHR = pageWin.XMLHttpRequest;
    if (XHR && XHR.prototype) {
      const origOpen = XHR.prototype.open;
      const origSend = XHR.prototype.send;

      XHR.prototype.open = function (method, url) {
        this._xqaUrl = String(url || "");
        this._xqaActionType = detectApiActionType(this._xqaUrl);
        return origOpen.apply(this, arguments);
      };

      XHR.prototype.send = function () {
        const actionType = this._xqaActionType;
        if (actionType) {
          lastAttemptAt[actionType] = Date.now();
          if (!this._xqaListenerAttached) {
            this._xqaListenerAttached = true;
            this.addEventListener("load", () => {
              let txt = "";
              try {
                if (this.responseType === "" || this.responseType === "text") {
                  txt = this.responseText || "";
                }
              } catch {}
              inspectApiResponse(actionType, this.status, txt, this._xqaUrl);
            });
            this.addEventListener("error", () => {
              inspectApiResponse(actionType, 0, "", this._xqaUrl);
            });
            this.addEventListener("timeout", () => {
              inspectApiResponse(actionType, 0, "", this._xqaUrl);
            });
          }
        }
        return origSend.apply(this, arguments);
      };
    }
  }

  installNetworkHooks();

  // ===== X画面下のトースト監視 =====
  const FOLLOW_FAIL_TOAST_RE =
    /これ以上.*フォローできません|フォローできません|フォロー.*上限|フォロー.*制限|フォロー.*失敗|unable to follow|can't follow|cannot follow|follow limit|failed to follow/i;

  const LIKE_FAIL_TOAST_RE =
    /これ以上.*いいね|いいねできません|いいね.*上限|いいね.*制限|いいね.*失敗|unable to like|can't like|cannot like|like limit|failed to like|favorite limit/i;

  const BOOKMARK_FAIL_TOAST_RE =
    /ブックマークに追加できません|ブックマークできません|ブックマーク.*上限|ブックマーク.*制限|ブックマーク.*失敗|unable to bookmark|can't bookmark|cannot bookmark|bookmark limit|failed to bookmark|could not.*bookmark/i;

  const ACCOUNT_WIDE_FAIL_TOAST_RE =
    /このリクエストは自動化|アカウントが一時的に制限|操作が制限|request looks like it might be automated|temporarily restricted|rate limit/i;

  const GENERIC_FAIL_TOAST_RE =
    /問題が発生しました|エラーが発生しました|しばらくしてからもう一度|上限に達しました|something went wrong|try again later|limit reached/i;

  const SUCCESS_TOAST_RE =
    /をフォローしました|フォローリクエストを送信|ブックマークに追加しました|ブックマークから削除しました|you followed|follow request sent|added to your bookmarks|removed from your bookmarks/i;

  let lastSeenToastText = "";
  function scanXToasts() {
    const nodes = document.querySelectorAll('[data-testid="toast"], [role="alert"]');
    for (const node of nodes) {
      if (node.closest(`#${TOAST_ID}, #${PAUSE_CONTAINER_ID}`)) continue;
      if (!isVisible(node)) continue;

      const text = norm(node.textContent);
      if (!text || text.length > 220) continue;
      if (text === lastSeenToastText) continue;
      if (SUCCESS_TOAST_RE.test(text)) continue;

      if (FOLLOW_FAIL_TOAST_RE.test(text)) {
        lastSeenToastText = text;
        handleActionFail({
          type: "follow",
          detail: `X通知: 「${text}」`,
          source: "画面トースト監視",
          shouldPause: true,
        });
        return;
      }

      if (LIKE_FAIL_TOAST_RE.test(text)) {
        lastSeenToastText = text;
        handleActionFail({
          type: "like",
          detail: `X通知: 「${text}」`,
          source: "画面トースト監視",
          shouldPause: true,
        });
        return;
      }

      if (BOOKMARK_FAIL_TOAST_RE.test(text)) {
        lastSeenToastText = text;
        handleActionFail({
          type: "bookmark",
          detail: `X通知: 「${text}」`,
          source: "画面トースト監視",
          shouldPause: true,
        });
        return;
      }

      const recentType = getMostRecentAttemptType(25000);

      if (ACCOUNT_WIDE_FAIL_TOAST_RE.test(text)) {
        lastSeenToastText = text;
        const targetType = recentType || "follow";
        handleActionFail({
          type: targetType,
          detail: `X通知: 「${text}」`,
          source: "画面トースト監視",
          shouldPause: true,
          pauseAll: true,
        });
        return;
      }

      if (recentType && GENERIC_FAIL_TOAST_RE.test(text)) {
        lastSeenToastText = text;
        handleActionFail({
          type: recentType,
          detail: `X通知: 「${text}」`,
          source: "画面トースト監視",
          shouldPause: true,
        });
        return;
      }
    }
  }

  // 手動クリックでのフォロー・いいね・ブクマ操作も追跡
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted) return;
      const btn =
        e.target && e.target.closest && e.target.closest('button, [role="button"], [role="menuitem"]');
      if (!btn || btn.classList.contains("x-quick-action-btn") || btn.closest(".xqa-ad-banner")) return;

      const tid = btn.getAttribute("data-testid") || "";
      const aria = norm(btn.getAttribute("aria-label"));

      if (tid === "like" || (/いいね|\blike\b/i.test(aria) && !/いいね済み|取り消|解除|\bliked\b|\bunlike\b/i.test(aria))) {
        lastAttemptAt.like = Date.now();
        recordSelfAction("like");
        return;
      }
      if (tid === "bookmark" || (/ブックマーク|\bbookmark/i.test(aria) && !/削除|解除|ブックマーク済み|\bremove\b|\bbookmarked\b/i.test(aria))) {
        lastAttemptAt.bookmark = Date.now();
        recordSelfAction("bookmark");
        return;
      }
      if (classifyFollowButton(btn) === "unfollowed" || classifyMenuItem(btn) === "unfollowed") {
        lastAttemptAt.follow = Date.now();
        recordSelfAction("follow");
      }
    },
    true
  );

  // ==================== [02_ad_guard.js] ====================
  // ===== 共通スタイル =====
  const style = document.createElement("style");
  style.textContent = `
    article.x-snap-active {
      box-shadow: inset 4px 0 0 #22c55e;
      background-color: rgba(34, 197, 94, 0.05) !important;
      transition: background-color 0.12s;
    }
    article.xqa-ad-highlight {
      outline: 2px solid #ef4444;
      outline-offset: -2px;
      background-color: rgba(239, 68, 68, 0.08) !important;
    }
    article.xqa-ad-dim > :not(.xqa-ad-banner) {
      opacity: 0.42;
      filter: grayscale(0.45);
      transition: opacity 0.15s, filter 0.15s;
    }
    article.xqa-ad-collapsed > :not(.xqa-ad-banner) {
      max-height: 48px !important;
      overflow: hidden !important;
      opacity: 0.34;
      filter: grayscale(0.65);
      pointer-events: none;
      mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
      -webkit-mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
    }
    article.xqa-ad-hidden {
      display: none !important;
    }
    .xqa-ad-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 12px;
      font-family: system-ui, sans-serif;
      font-size: 12px;
      font-weight: 800;
      line-height: 1.25;
      color: #fecaca;
      background: linear-gradient(90deg, rgba(153, 27, 27, 0.94), rgba(127, 29, 29, 0.85));
      border-bottom: 1px solid rgba(248, 113, 113, 0.45);
      user-select: none;
    }
    .xqa-ad-banner.xqa-ad-banner-subtle {
      color: #e5e7eb;
      background: rgba(55, 65, 81, 0.9);
      border-bottom: 1px solid rgba(156, 163, 175, 0.35);
    }
    .xqa-ad-toggle-btn {
      flex-shrink: 0;
      border: 1px solid rgba(255, 255, 255, 0.35);
      border-radius: 9999px;
      padding: 2px 10px;
      background: rgba(0, 0, 0, 0.28);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      font-family: system-ui, sans-serif;
      cursor: pointer;
    }
    .xqa-ad-toggle-btn:hover {
      background: rgba(0, 0, 0, 0.5);
    }
    .xqa-cursor-badge {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 2147483645;
      pointer-events: none;
      user-select: none;
      padding: 3px 9px;
      border-radius: 9999px;
      font-family: system-ui, sans-serif;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.03em;
      line-height: 1.3;
      color: #fff;
      white-space: nowrap;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
      border: 1.5px solid rgba(255, 255, 255, 0.35);
      opacity: 0;
      transition: opacity 0.14s ease, background-color 0.14s ease, border-color 0.14s ease;
      will-change: transform, opacity;
    }
    .xqa-cursor-badge.is-busy {
      background: rgba(194, 65, 12, 0.94);
      border-color: #fdba74;
    }
    .xqa-cursor-badge.is-full {
      background: rgba(185, 28, 28, 0.96);
      border-color: #fca5a5;
    }
    .xqa-cursor-badge.is-done {
      background: rgba(21, 128, 61, 0.94);
      border-color: #86efac;
    }
    .xqa-cursor-badge.is-idle {
      background: rgba(31, 41, 55, 0.8);
      border-color: rgba(156, 163, 175, 0.45);
      color: #e5e7eb;
    }
    @keyframes xqa-cursor-shake-anim {
      0%, 100% { margin-left: 0; }
      20% { margin-left: -5px; }
      40% { margin-left: 5px; }
      60% { margin-left: -4px; }
      80% { margin-left: 4px; }
    }
    .xqa-cursor-shake {
      animation: xqa-cursor-shake-anim 0.28s ease-in-out;
    }
    @keyframes xqa-badge-pop {
      0% { transform: scale(0.85); opacity: 0.4; }
      55% { transform: scale(1.08); opacity: 1; }
      100% { transform: scale(1); opacity: 1; }
    }
    .xqa-badge-pop {
      animation: xqa-badge-pop 0.32s ease-out;
    }
    @keyframes xqa-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(0.75); }
    }
    .xqa-pulse-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 9999px;
      background: #fef08a;
      animation: xqa-pulse 1.1s ease-in-out infinite;
    }
    ${
      FIT_MEDIA_HEIGHT
        ? `article img[src*="pbs.twimg.com/media/"], article video { max-height: 68vh !important; object-fit: contain !important; }`
        : ""
    }
  `;
  document.head.appendChild(style);

  // ===== 広告（プロモーション）判定＆表示制御 =====
  const AD_LABEL_EXACT_RE = /^(広告|プロモーション|Ad|Promoted)$/;
  const AD_LABEL_PHRASE_RE = /(?:によるプロモーション$|^Promoted by\s+.+)/;
  const AD_RAW_HINT_RE = /広|プロモーション|Ad|Promoted/;
  const PR_HASHTAG_RE =
    /(?:^|\s)[#＃](?:PR|プロモーション|広告)(?:\s|$)|[\[【\(（]\s*PR\s*[\]】\)）]/i;

  function isInsideQuotedTweet(article, el) {
    let cur = el ? el.parentElement : null;
    while (cur && cur !== article) {
      if (cur.getAttribute("role") === "link" && cur.querySelector('[data-testid="User-Name"]')) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function isElementHiddenByCss(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const cs = window.getComputedStyle(el);
    if (
      cs.display === "none" ||
      cs.visibility === "hidden" ||
      parseFloat(cs.opacity) === 0 ||
      parseFloat(cs.fontSize) === 0
    ) {
      return true;
    }
    const r = el.getBoundingClientRect();
    return r.width === 0 || r.height === 0;
  }

  function getVisibleText(root) {
    if (!root || isElementHiddenByCss(root)) return "";
    let out = "";
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue;
      if (!val || !val.trim()) continue;
      let hidden = false;
      let cur = node.parentElement;
      while (cur && cur !== root) {
        if (isElementHiddenByCss(cur)) {
          hidden = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (!hidden) out += val;
    }
    return norm(out);
  }

  function matchesAdLabel(text) {
    return Boolean(text && (AD_LABEL_EXACT_RE.test(text) || AD_LABEL_PHRASE_RE.test(text)));
  }

  function detectAdKind(article) {
    if (!article || !article.isConnected) return null;

    const indicator = article.querySelector('[data-testid="promotedIndicator"]');
    if (indicator && !isInsideQuotedTweet(article, indicator)) {
      return "ad";
    }

    const moreBtn = findMoreButton(article);
    if (moreBtn && !isInsideQuotedTweet(article, moreBtn)) {
      let scope = moreBtn.parentElement;
      for (let depth = 0; depth < 3 && scope && scope !== article; depth++) {
        if (scope.querySelector('[data-testid="tweetText"], [data-testid="User-Name"]')) {
          break;
        }
        const candidates = scope.querySelectorAll('div[dir="ltr"], span, a');
        for (const el of candidates) {
          if (moreBtn.contains(el) || el.closest(".xqa-ad-banner, .x-quick-action-btn")) continue;
          const raw = norm(el.textContent);
          if (!raw || raw.length > 40) continue;
          if (matchesAdLabel(getVisibleText(el))) {
            return "ad";
          }
        }
        scope = scope.parentElement;
      }
    }

    const nodes = article.querySelectorAll('div[dir="ltr"], span');
    for (const el of nodes) {
      if (
        el.closest(
          '[data-testid="tweetText"], [data-testid="User-Name"], [data-testid="card.wrapper"], [role="group"], .xqa-ad-banner, .x-quick-action-btn, a[href*="/i/communities/"]'
        )
      ) {
        continue;
      }
      if (isInsideQuotedTweet(article, el)) continue;
      if (el.tagName === "DIV" && el.querySelector('div[dir="ltr"]')) continue;

      const raw = norm(el.textContent);
      if (!raw || raw.length > 60) continue;
      if (!AD_RAW_HINT_RE.test(raw)) continue;

      if (matchesAdLabel(getVisibleText(el))) {
        return "ad";
      }
    }

    if (AD_DETECT_PR_HASHTAG) {
      const tweetTexts = article.querySelectorAll('[data-testid="tweetText"]');
      for (const tt of tweetTexts) {
        if (isInsideQuotedTweet(article, tt)) continue;
        if (PR_HASHTAG_RE.test(norm(tt.textContent))) {
          return "pr";
        }
      }
    }

    return null;
  }

  function isAdArticle(article) {
    if (!article || !article.isConnected) return false;
    if (article.dataset.xqaAdKind) return true;
    const kind = detectAdKind(article);
    if (kind) {
      article.dataset.xqaAdKind = kind;
      return true;
    }
    return false;
  }

  function syncAdBanner(article, adKind) {
    const existingBanner = article.querySelector(":scope > .xqa-ad-banner");
    const needBanner =
      Boolean(adKind) &&
      AD_DISPLAY_MODE !== "hide" &&
      (AD_ENABLE_HIGHLIGHT || AD_DISPLAY_MODE === "collapse");

    if (!needBanner) {
      if (existingBanner) existingBanner.remove();
      return;
    }

    const isExpanded = article.dataset.xqaAdExpanded === "1";
    let banner = existingBanner;
    let labelEl;
    let toggleBtn;

    if (!banner) {
      banner = document.createElement("div");
      banner.className = "xqa-ad-banner";
      labelEl = document.createElement("span");
      labelEl.className = "xqa-ad-label";
      banner.appendChild(labelEl);

      for (const ev of ["click", "mousedown", "pointerdown"]) {
        banner.addEventListener(ev, (e) => {
          e.stopPropagation();
          if (ev === "click") e.preventDefault();
        });
      }

      article.prepend(banner);
    } else {
      labelEl = banner.querySelector(".xqa-ad-label");
    }

    banner.classList.toggle("xqa-ad-banner-subtle", !AD_ENABLE_HIGHLIGHT);

    const baseText = adKind === "pr" ? "📢 PR表記ポスト" : "📢 広告（プロモーション）";
    const lockNote = AD_BLOCK_ACTION ? "・操作ロック中" : "";
    if (labelEl) {
      labelEl.textContent = `${baseText}${lockNote}`;
    }

    toggleBtn = banner.querySelector(".xqa-ad-toggle-btn");
    if (AD_DISPLAY_MODE === "collapse") {
      if (!toggleBtn) {
        toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = "xqa-ad-toggle-btn";
        toggleBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          const nowExpanded = article.dataset.xqaAdExpanded === "1";
          article.dataset.xqaAdExpanded = nowExpanded ? "0" : "1";
          syncAdState(article);
        });
        banner.appendChild(toggleBtn);
      }
      toggleBtn.textContent = isExpanded ? "折りたたむ" : "開く";
    } else if (toggleBtn) {
      toggleBtn.remove();
    }
  }

  function syncAdState(article) {
    const adKind = detectAdKind(article);
    if (!adKind) {
      if (article.dataset.xqaAdKind) {
        delete article.dataset.xqaAdKind;
        delete article.dataset.xqaAdExpanded;
        article.classList.remove(
          "xqa-ad-article",
          "xqa-ad-highlight",
          "xqa-ad-dim",
          "xqa-ad-collapsed",
          "xqa-ad-hidden"
        );
        syncAdBanner(article, null);
      }
      return null;
    }

    article.dataset.xqaAdKind = adKind;
    article.classList.add("xqa-ad-article");
    article.classList.toggle("xqa-ad-highlight", AD_ENABLE_HIGHLIGHT && AD_DISPLAY_MODE !== "hide");

    const isExpanded = article.dataset.xqaAdExpanded === "1";
    article.classList.toggle("xqa-ad-hidden", AD_DISPLAY_MODE === "hide");
    article.classList.toggle("xqa-ad-dim", AD_DISPLAY_MODE === "dim");
    article.classList.toggle(
      "xqa-ad-collapsed",
      AD_DISPLAY_MODE === "collapse" && !isExpanded
    );

    if (AD_SKIP_ON_PAGER && currentArticle === article) {
      setActiveArticle(null);
    }

    syncAdBanner(article, adKind);
    return adKind;
  }

  // ==================== [03_queue_cursor.js] ====================
  // ===== タブ閉鎖・リロード時の保護 =====
  window.addEventListener("beforeunload", (e) => {
    if (!WARN_BEFORE_UNLOAD_WHEN_QUEUED) return;
    if (getPendingQueueCount() > 0) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // ===== マウスポインタ追従キューバッジ =====
  const CURSOR_BADGE_ID = "xqa-cursor-queue-badge";
  let cursorBadgeEl = null;
  let pointerX = 0;
  let pointerY = 0;
  let hasPointerPos = false;
  let pointerInsideWindow = true;
  let prevPendingQueueCount = 0;
  let cursorDoneFlashUntil = 0;
  let cursorDoneFlashTimer = null;

  function ensureCursorBadge() {
    if (cursorBadgeEl && cursorBadgeEl.isConnected) return cursorBadgeEl;
    cursorBadgeEl = document.getElementById(CURSOR_BADGE_ID);
    if (!cursorBadgeEl) {
      cursorBadgeEl = document.createElement("div");
      cursorBadgeEl.id = CURSOR_BADGE_ID;
      cursorBadgeEl.className = "xqa-cursor-badge";
      document.body.appendChild(cursorBadgeEl);
    }
    return cursorBadgeEl;
  }

  function positionCursorBadge() {
    if (!cursorBadgeEl || !cursorBadgeEl.isConnected) return;
    if (!hasPointerPos) return;

    const w = cursorBadgeEl.offsetWidth || 120;
    const h = cursorBadgeEl.offsetHeight || 28;
    let x = pointerX + CURSOR_OFFSET_X;
    let y = pointerY + CURSOR_OFFSET_Y;

    if (x + w + 8 > window.innerWidth) {
      x = Math.max(8, pointerX - w - 12);
    }
    if (y + h + 8 > window.innerHeight) {
      y = Math.max(8, pointerY - h - 12);
    }

    cursorBadgeEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  function updateCursorQueueBadge() {
    if (!ENABLE_DELAY_QUEUE || !ENABLE_CURSOR_QUEUE_BADGE) {
      if (cursorBadgeEl && cursorBadgeEl.isConnected) {
        cursorBadgeEl.style.opacity = "0";
      }
      return;
    }

    const pending = getPendingQueueCount();
    const now = Date.now();

    // 待機あり → 0件になった瞬間に「✓ 完了」を1.2秒表示
    if (prevPendingQueueCount > 0 && pending === 0) {
      cursorDoneFlashUntil = now + 1200;
      clearTimeout(cursorDoneFlashTimer);
      cursorDoneFlashTimer = setTimeout(() => {
        updateCursorQueueBadge();
      }, 1250);
    }
    prevPendingQueueCount = pending;

    const inDoneFlash = pending === 0 && now < cursorDoneFlashUntil;
    const shouldShow =
      hasPointerPos &&
      pointerInsideWindow &&
      (pending > 0 || inDoneFlash || CURSOR_QUEUE_ALWAYS_SHOW);

    const el = ensureCursorBadge();
    if (!shouldShow) {
      el.style.opacity = "0";
      return;
    }

    const clampedUsed = Math.min(pending, QUEUE_MAX_SIZE);
    const free = Math.max(0, QUEUE_MAX_SIZE - pending);
    const slots = "●".repeat(clampedUsed) + "○".repeat(Math.max(0, QUEUE_MAX_SIZE - clampedUsed));

    el.classList.remove("is-busy", "is-full", "is-done", "is-idle");

    if (pending >= QUEUE_MAX_SIZE) {
      el.classList.add("is-full");
      el.textContent = `🚫 ${slots} 満杯`;
    } else if (pending > 0) {
      el.classList.add("is-busy");
      el.textContent = `⏳ ${slots} 空${free}`;
    } else if (inDoneFlash) {
      el.classList.add("is-done");
      el.textContent = `✓ ${slots} 完了`;
    } else {
      el.classList.add("is-idle");
      el.textContent = `${slots} 空${free}`;
    }

    el.style.opacity = "1";
    positionCursorBadge();
  }

  function shakeCursorQueueBadge() {
    if (!ENABLE_CURSOR_QUEUE_BADGE) return;
    updateCursorQueueBadge();
    if (!cursorBadgeEl || !cursorBadgeEl.isConnected) return;
    cursorBadgeEl.classList.remove("xqa-cursor-shake");
    void cursorBadgeEl.offsetWidth;
    cursorBadgeEl.classList.add("xqa-cursor-shake");
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      pointerX = e.clientX;
      pointerY = e.clientY;
      const wasReady = hasPointerPos && pointerInsideWindow;
      hasPointerPos = true;
      pointerInsideWindow = true;
      if (!wasReady) {
        updateCursorQueueBadge();
      } else {
        positionCursorBadge();
      }
    },
    { passive: true }
  );

  document.addEventListener("mouseleave", () => {
    pointerInsideWindow = false;
    if (cursorBadgeEl) cursorBadgeEl.style.opacity = "0";
  });

  window.addEventListener("blur", () => {
    pointerInsideWindow = false;
    if (cursorBadgeEl) cursorBadgeEl.style.opacity = "0";
  });

  // ===== 遅延キューワーカー（裏で1件ずつランダム遅延消化） =====
  function cancelPendingQueue() {
    const canceled = actionQueue.splice(0, actionQueue.length);
    queueCancelledCount += canceled.length;
    for (const item of canceled) {
      if (item.btn && item.btn.isConnected) {
        item.btn.dataset.queued = "0";
        if (item.done && item.done.length > 0) {
          item.btn.textContent = `✓ ${item.done.join("")}`;
          item.btn.style.background = "#15803d";
        } else {
          item.btn.dataset.done = "0";
          applyIdleButtonStyle(item.btn, item.article);
        }
      }
    }
    updateStatusBadges();
    showToast(`キューの待機分(${canceled.length}件)をキャンセルしました`, "#4b5563", 3000);
  }

  async function startQueueWorker() {
    if (queueWorkerRunning) return;
    queueWorkerRunning = true;

    try {
      while (actionQueue.length > 0) {
        const item = actionQueue.shift();
        queueActiveItem = item;
        updateStatusBadges();

        await randDelay(QUEUE_DELAY_MIN_MS, QUEUE_DELAY_MAX_MS);

        if (!item.article || !item.article.isConnected) {
          log("queue item skipped: article detached by virtual scroll");
          queueActiveItem = null;
          updateStatusBadges();
          continue;
        }

        const subDone = await executeLikeAndBookmark(item.article, {
          wantLike: item.wantLike,
          wantBookmark: item.wantBookmark,
          randomizeOrder: QUEUE_RANDOMIZE_ORDER,
        });

        const totalDone = [...item.done, ...subDone];

        if (item.btn && item.btn.isConnected) {
          item.btn.dataset.queued = "0";
          item.btn.style.opacity = "1";
          item.btn.style.cursor = "pointer";
          if (item.overrideLabel) {
            item.btn.textContent = item.overrideLabel;
            item.btn.style.background = item.overrideBg || "#1d4ed8";
          } else if (totalDone.length > 0) {
            item.btn.textContent = `✓ ${totalDone.join("")}`;
            item.btn.style.background = "#15803d";
          } else {
            item.btn.textContent = "済";
            item.btn.style.background = "#374151";
          }
        }

        queueActiveItem = null;
        updateStatusBadges();
      }
    } finally {
      queueActiveItem = null;
      queueWorkerRunning = false;
      updateStatusBadges();
    }
  }

// ===== キュー満杯判定＆受付ブロック =====
  function isQueueFull() {
    return ENABLE_DELAY_QUEUE && getPendingQueueCount() >= QUEUE_MAX_SIZE;
  }

  function rejectIfQueueFull(actionLabel = "操作") {
    if (!isQueueFull()) return false;
    shakeCursorQueueBadge();
    showToast(
      `🚫 キュー満杯(${QUEUE_MAX_SIZE}/${QUEUE_MAX_SIZE})：空きが出るまで${actionLabel}を受け付けません`,
      "#b91c1c",
      2000
    );
    return true;
  }

  function enqueueLikeBookmark(item) {
    if (isQueueFull()) {
      shakeCursorQueueBadge();
      return false;
    }
    actionQueue.push(item);
    updateStatusBadges();
    startQueueWorker();
    return true;
  }

  // ==================== [04_video_dl.js] ====================
  // ===== ポストID・投稿者ID抽出 =====
  function parseStatusHref(href) {
    const clean = (href || "").split("?")[0];
    const m = clean.match(/^\/([A-Za-z0-9_]{1,30})\/status\/(\d+)/);
    if (m) return { author: m[1], tweetId: m[2] };
    const mWeb = clean.match(/^\/i\/web\/status\/(\d+)/);
    if (mWeb) return { author: "unknown", tweetId: mWeb[1] };
    return null;
  }

  function getPostInfo(article) {
    const timeEl = article.querySelector('a[href*="/status/"] time');
    const links = [];
    if (timeEl) {
      const timeLink = timeEl.closest('a[href*="/status/"]');
      if (timeLink) links.push(timeLink);
    }
    links.push(...article.querySelectorAll('a[href*="/status/"]'));

    for (const a of links) {
      const info = parseStatusHref(a.getAttribute("href"));
      if (info) return info;
    }
    if (isStatusPage()) {
      return parseStatusHref(location.pathname);
    }
    return null;
  }

  // ===== ローカルPythonサーバーへのPOST =====
  function requestVideoDownload(postInfo) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "POST",
        url: LOCAL_SERVER_URL,
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({
          tweet_id: postInfo.tweetId,
          author: postInfo.author,
        }),
        timeout: 45000,
        onload: (res) => {
          try {
            const data = JSON.parse(res.responseText || "{}");
            resolve({ httpStatus: res.status, data });
          } catch {
            reject(new Error("INVALID_RESPONSE"));
          }
        },
        onerror: () => reject(new Error("SERVER_OFFLINE")),
        ontimeout: () => reject(new Error("TIMEOUT")),
      });
    });
  }

  function formatDownloadResult(httpStatus, data) {
    const st = data.status;
    if (st === "downloaded") {
      const cnt = Array.isArray(data.files) ? data.files.length : 1;
      return {
        label: cnt > 1 ? `✓ DL×${cnt}` : "✓ DL",
        bg: "#1d4ed8",
        likeOk: true,
        haltAutoNext: false,
      };
    }
    if (st === "already_downloaded") {
      return { label: "済DL", bg: "#374151", likeOk: true, haltAutoNext: false };
    }
    if (st === "in_progress") {
      return { label: "処理中", bg: "#4b5563", likeOk: false, haltAutoNext: false };
    }
    if (st === "no_video") {
      return { label: "動画無", bg: "#6b7280", likeOk: false, haltAutoNext: false };
    }
    if (st === "credits_depleted" || httpStatus === 402 || data.code === 402) {
      showToast(
        "💳 X API クレジット残高切れ (402)：console.x.com の Billing → Credits でチャージしてください",
        "#dc2626",
        8000
      );
      return { label: "残高切れ", bg: "#dc2626", likeOk: false, haltAutoNext: true };
    }
    if (st === "api_error") {
      return {
        label: `API:${data.code || "ERR"}`,
        bg: "#991b1b",
        likeOk: false,
        haltAutoNext: false,
      };
    }
    return { label: "失敗", bg: "#991b1b", likeOk: false, haltAutoNext: false };
  }

  // ===== 検索・メディア欄：動画DL実行（成功時のみいいね＆ブクマ） =====
  async function performVideoDownload(article, btn) {
    const info = getPostInfo(article);
    if (!info) {
      return { label: "ID不明", bg: "#991b1b", haltAutoNext: false };
    }

    try {
      const { httpStatus, data } = await requestVideoDownload(info);
      const res = formatDownloadResult(httpStatus, data);

      if (res.likeOk) {
        const wantLike =
          VIDEO_DL_ALSO_LIKE && !pausedByError.like && !getSelfLimitStatus("like").limited;
        const wantBookmark =
          VIDEO_DL_ALSO_BOOKMARK &&
          !pausedByError.bookmark &&
          !getSelfLimitStatus("bookmark").limited;

        if (wantLike || wantBookmark) {
          if (ENABLE_DELAY_QUEUE) {
            enqueueLikeBookmark({
              article,
              btn,
              wantLike,
              wantBookmark,
              done: [],
              overrideLabel: res.label,
              overrideBg: res.bg,
            });
          } else {
            await executeLikeAndBookmark(article, {
              wantLike,
              wantBookmark,
              randomizeOrder: QUEUE_RANDOMIZE_ORDER,
            });
          }
        }
      }

      return res;
    } catch (err) {
      if (err.message === "SERVER_OFFLINE") {
        showToast(
          "⚠️ ローカルPythonサーバーが未起動です（start_x_dl.bat で起動してください）",
          "#b45309",
          5000
        );
        return { label: "未起動", bg: "#b45309", haltAutoNext: true };
      }
      return { label: "通信失敗", bg: "#991b1b", haltAutoNext: false };
    } finally {
      blurActive();
    }
  }

  // ==================== [05_pager_main.js] ====================
  // ===== いいねボタン検出 =====
  function findLikeButton(article) {
    const legacyLike = article.querySelector('button[data-testid="like"]');
    if (legacyLike) return { btn: legacyLike, active: false };
    const legacyUnlike = article.querySelector('button[data-testid="unlike"]');
    if (legacyUnlike) return { btn: legacyUnlike, active: true };

    const btns = article.querySelectorAll('button, [role="button"]');
    for (const btn of btns) {
      if (btn.classList.contains("x-quick-action-btn") || btn.closest(".xqa-ad-banner")) continue;
      const aria = norm(btn.getAttribute("aria-label"));
      if (!aria) continue;
      if (/いいね|\blike\b/i.test(aria)) {
        const active =
          btn.getAttribute("aria-pressed") === "true" ||
          /いいね済み|取り消|解除|\bliked\b|\bunlike\b/i.test(aria);
        return { btn, active };
      }
    }
    return null;
  }

  // ===== ブックマークボタン検出 =====
  function findBookmarkButton(article) {
    const legacyBm = article.querySelector('button[data-testid="bookmark"]');
    if (legacyBm) return { btn: legacyBm, active: false };
    const legacyRm = article.querySelector('button[data-testid="removeBookmark"]');
    if (legacyRm) return { btn: legacyRm, active: true };

    const btns = article.querySelectorAll('button, [role="button"]');
    for (const btn of btns) {
      if (btn.classList.contains("x-quick-action-btn") || btn.closest(".xqa-ad-banner")) continue;
      const aria = norm(btn.getAttribute("aria-label"));
      if (!aria) continue;
      if (/ブックマーク|\bbookmark/i.test(aria)) {
        const active =
          btn.getAttribute("aria-pressed") === "true" ||
          /削除|解除|ブックマーク済み|\bremove\b|\bbookmarked\b/i.test(aria);
        return { btn, active };
      }
    }
    return null;
  }

  // ===== フォローボタン分類 =====
  const DANGER_RE =
    /ミュート|ブロック|報告|通報|興味がない|リスト|固定|削除|埋め込み|アナリティクス|\bmute\b|\bblock\b|\breport\b|not interested|\blist\b|\bpin\b|\bdelete\b|\bembed\b/i;

  function classifyFollowButton(btn) {
    if (!btn || btn.classList.contains("x-quick-action-btn") || btn.closest(".xqa-ad-banner")) return null;
    if (!isVisible(btn)) return null;

    const tid = btn.getAttribute("data-testid") || "";
    if (tid.endsWith("-unfollow")) return "following";
    if (tid.endsWith("-follow")) return "unfollowed";

    const text = norm(btn.textContent);
    const aria = norm(btn.getAttribute("aria-label"));
    const combined = `${text} ${aria}`;

    if (DANGER_RE.test(combined)) return null;

    if (
      text === "フォロー中" ||
      text === "Following" ||
      /フォロー中|フォロー解除|フォローを解除|\bfollowing\b|\bunfollow\b/i.test(aria)
    ) {
      return "following";
    }

    if (
      text === "フォロー" ||
      text === "フォローする" ||
      text === "Follow" ||
      (/(?:さんを|を)フォロー(?:する)?(?:\s|$)|^follow\s+@|^follow$/i.test(aria) &&
        !/フォロワー|フォロー中|解除|\bfollowers?\b|\bfollowing\b|\bunfollow\b/i.test(aria))
    ) {
      return "unfollowed";
    }

    return null;
  }

  function findFollowButtons(root) {
    const res = { unfollowed: [], following: [] };
    if (!root) return res;
    const btns = root.querySelectorAll('button, [role="button"]');
    for (const btn of btns) {
      const state = classifyFollowButton(btn);
      if (state === "unfollowed") res.unfollowed.push(btn);
      else if (state === "following") res.following.push(btn);
    }
    return res;
  }

  function classifyMenuItem(el) {
    if (!el || !isVisible(el)) return null;
    if (el.querySelector('[role="menuitem"]')) return null;

    const text = norm(el.textContent || el.getAttribute("aria-label"));
    if (!text || text.length > 65) return null;
    if (DANGER_RE.test(text)) return null;

    if (/フォローを解除|フォロー解除|フォロー中|フォローリクエストをキャンセル|\bunfollow\b/i.test(text)) {
      return "following";
    }
    if (/(?:さんを|を)フォロー(?:する)?(?:\s|$)|^フォロー(?:する)?$|^follow\s+@|^follow$/i.test(text)) {
      return "unfollowed";
    }
    return null;
  }

  function findMoreButton(article) {
    const legacy = article.querySelector('button[data-testid="caret"]');
    if (legacy && isVisible(legacy)) return legacy;

    const btns = article.querySelectorAll('button, [role="button"]');
    for (const btn of btns) {
      if (btn.classList.contains("x-quick-action-btn") || btn.closest(".xqa-ad-banner")) continue;
      if (!isVisible(btn)) continue;
      const aria = norm(btn.getAttribute("aria-label"));
      if (/^(もっと見る|more)$/i.test(aria)) {
        return btn;
      }
    }
    return null;
  }

  function blurActive() {
    if (
      document.activeElement &&
      document.activeElement !== document.body &&
      !isEditableTarget(document.activeElement)
    ) {
      try {
        document.activeElement.blur();
      } catch {}
    }
  }

  async function closePopupMenu(beforeMenus) {
    const sendEsc = (target) => {
      if (!target) return;
      for (const type of ["keydown", "keyup"]) {
        target.dispatchEvent(
          new KeyboardEvent(type, {
            key: "Escape",
            code: "Escape",
            keyCode: 27,
            which: 27,
            bubbles: true,
            cancelable: true,
          })
        );
      }
    };

    sendEsc(document.activeElement);
    sendEsc(document);
    await sleep(100);

    const remainingMenu = [...document.querySelectorAll('[role="menu"]')].find(
      (m) => !beforeMenus.has(m) && isVisible(m)
    );
    if (remainingMenu) {
      const mask = document.querySelector('[data-testid="mask"]');
      if (mask) mask.click();
      await sleep(80);
    }
    blurActive();
  }

  async function tryFollowViaMenu(article) {
    const moreBtn = findMoreButton(article);
    if (!moreBtn) return "not_found";

    const beforeMenus = new Set(document.querySelectorAll('[role="menu"]'));
    const beforeItems = new Set(
      document.querySelectorAll('[role="menuitem"], button, [role="button"], a')
    );

    moreBtn.click();

    let result = "not_found";
    let menuSeenCount = 0;

    for (let i = 0; i < 15; i++) {
      await sleep(80);

      const newMenus = [...document.querySelectorAll('[role="menu"]')].filter(
        (m) => !beforeMenus.has(m) && isVisible(m)
      );

      let candidates = [];
      if (newMenus.length > 0) {
        menuSeenCount++;
        for (const menu of newMenus) {
          candidates.push(
            ...menu.querySelectorAll('[role="menuitem"], button, [role="button"], a')
          );
        }
      } else {
        candidates = [
          ...document.querySelectorAll('[role="menuitem"], button, [role="button"], a'),
        ].filter((el) => !beforeItems.has(el) && !article.contains(el) && isVisible(el));
        if (candidates.length >= 2) menuSeenCount++;
      }

      for (const item of candidates) {
        const state = classifyMenuItem(item);
        if (state === "following") {
          result = "already_following";
          break;
        }
        if (state === "unfollowed") {
          lastAttemptAt.follow = Date.now();
          item.click();
          await sleep(160);
          blurActive();
          return "followed";
        }
      }

      if (result !== "not_found") break;
      if (menuSeenCount >= 3) break;
    }

    await closePopupMenu(beforeMenus);
    return result;
  }

  function findAuthorLink(article) {
    const info = getPostInfo(article);
    const handle = info && info.author !== "unknown" ? info.author.toLowerCase() : null;
    const links = [...article.querySelectorAll('a[href^="/"]')];

    if (handle) {
      const matched = links.filter((a) => {
        const href = (a.getAttribute("href") || "").split("?")[0].toLowerCase();
        return href === `/${handle}` && isVisible(a);
      });
      const textLink = matched.find((a) => norm(a.textContent).length > 0);
      if (textLink) return textLink;
      if (matched.length > 0) return matched[0];
    }

    const legacy = article.querySelector('div[data-testid="User-Name"] a[href^="/"]');
    if (legacy && isVisible(legacy)) return legacy;

    for (const a of links) {
      if (/リポスト|reposted/i.test(norm(a.textContent))) continue;
      const href = (a.getAttribute("href") || "").split("?")[0];
      const m = href.match(/^\/([A-Za-z0-9_]{1,30})$/);
      if (!m || RESERVED_ROOTS.has(m[1].toLowerCase())) continue;
      if (isVisible(a)) return a;
    }
    return null;
  }

  function dispatchHover(el, enter) {
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      pointerType: "mouse",
    };

    const pointerTypes = enter
      ? ["pointerover", "pointerenter", "pointermove"]
      : ["pointerout", "pointerleave"];
    const mouseTypes = enter
      ? ["mouseover", "mouseenter", "mousemove"]
      : ["mouseout", "mouseleave"];

    for (const t of pointerTypes) {
      if (typeof PointerEvent === "function") {
        el.dispatchEvent(new PointerEvent(t, opts));
      }
    }
    for (const t of mouseTypes) {
      el.dispatchEvent(new MouseEvent(t, opts));
    }
  }

  async function tryFollowViaHoverCard(article) {
    const userLink = findAuthorLink(article);
    if (!userLink) return false;

    const before = findFollowButtons(document);
    const beforeUnfollowed = new Set(before.unfollowed);
    const beforeFollowing = new Set(before.following);

    dispatchHover(userLink, true);

    let followed = false;
    for (let i = 0; i < 20; i++) {
      await sleep(150);

      const legacyCard = document.querySelector('div[data-testid="HoverCard"]');
      if (legacyCard) {
        const cardBtns = findFollowButtons(legacyCard);
        if (cardBtns.following.length > 0) break;
        if (cardBtns.unfollowed.length > 0) {
          lastAttemptAt.follow = Date.now();
          cardBtns.unfollowed[0].click();
          followed = true;
          await sleep(160);
          break;
        }
        continue;
      }

      const now = findFollowButtons(document);
      const newFollowing = now.following.find(
        (b) => !beforeFollowing.has(b) && !article.contains(b)
      );
      if (newFollowing) break;

      const newUnfollowed = now.unfollowed.find(
        (b) => !beforeUnfollowed.has(b) && !article.contains(b)
      );
      if (newUnfollowed) {
        lastAttemptAt.follow = Date.now();
        newUnfollowed.click();
        followed = true;
        await sleep(160);
        break;
      }
    }

    dispatchHover(userLink, false);
    blurActive();
    return followed;
  }

  // ===== 単発フォロー実行（クールダウン＆自主リミッター適用） =====
  async function tryFollowAuthor(article, { respectCooldown = true } = {}) {
    if (pausedByError.follow) return "paused";
    const limitSt = getSelfLimitStatus("follow");
    if (limitSt.limited) {
      updateStatusBadges();
      return "limited";
    }
    if (respectCooldown && Date.now() < nextFollowAllowedAt) {
      return "cooldown";
    }

    let didFollow = false;
    const inline = findFollowButtons(article);
    if (inline.following.length > 0) {
      return "already_following";
    } else if (inline.unfollowed.length > 0) {
      lastAttemptAt.follow = Date.now();
      inline.unfollowed[0].click();
      didFollow = true;
      await randDelay(160, 320);
    } else {
      let menuResult = "not_found";
      if (AUTO_FOLLOW_VIA_MENU) {
        menuResult = await tryFollowViaMenu(article);
      }
      if (menuResult === "followed") {
        didFollow = true;
        await randDelay(160, 320);
      } else if (menuResult === "already_following") {
        return "already_following";
      } else if (menuResult === "not_found" && AUTO_FOLLOW_VIA_HOVERCARD) {
        const ok = await tryFollowViaHoverCard(article);
        if (ok) {
          didFollow = true;
          await randDelay(160, 320);
        }
      }
    }

    blurActive();
    if (didFollow) {
      recordSelfAction("follow");
      if (FOLLOW_COOLDOWN_MAX_MS > 0) {
        nextFollowAllowedAt = Date.now() + randInt(FOLLOW_COOLDOWN_MIN_MS, FOLLOW_COOLDOWN_MAX_MS);
      }
      return "followed";
    }
    return "not_found";
  }

  // ===== いいね・ブクマの単発クリック =====
  async function executeLikeAndBookmark(article, { wantLike, wantBookmark, randomizeOrder }) {
    const done = [];
    const steps = [];
    if (wantLike) steps.push("like");
    if (wantBookmark) steps.push("bookmark");

    if (randomizeOrder && steps.length === 2 && Math.random() < 0.5) {
      steps.reverse();
    }

    for (let i = 0; i < steps.length; i++) {
      if (!article.isConnected) break;
      const step = steps[i];

      if (step === "like") {
        if (!pausedByError.like && !getSelfLimitStatus("like").limited) {
          const like = findLikeButton(article);
          if (like && !like.active) {
            lastAttemptAt.like = Date.now();
            like.btn.click();
            recordSelfAction("like");
            done.push("♥");
            blurActive();
          }
        }
      } else if (step === "bookmark") {
        if (!pausedByError.bookmark && !getSelfLimitStatus("bookmark").limited) {
          const bm = findBookmarkButton(article);
          if (bm && !bm.active) {
            lastAttemptAt.bookmark = Date.now();
            bm.btn.click();
            recordSelfAction("bookmark");
            done.push("🔖");
            blurActive();
          }
        }
      }

      if (i + 1 < steps.length) {
        await randDelay(QUEUE_STEP_DELAY_MIN_MS, QUEUE_STEP_DELAY_MAX_MS);
      }
    }

    return done;
  }

  // ===== ページめくり（スナップ移動） =====
  function isEditableTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    return Boolean(el.closest('[contenteditable="true"], [role="textbox"]'));
  }

  function hasOpenDialog() {
    const dialogs = document.querySelectorAll('[role="dialog"]');
    for (const d of dialogs) {
      const r = d.getBoundingClientRect();
      if (r.width > 100 && r.height > 100) return true;
    }
    return false;
  }

  function getSortedArticles({ skipAds = false } = {}) {
    return [...document.querySelectorAll("article")]
      .filter((a) => {
        const r = a.getBoundingClientRect();
        if (r.height <= 20 || r.width <= 0) return false;
        if (skipAds && isAdArticle(a)) return false;
        return true;
      })
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  }

  function setActiveArticle(article) {
    if (currentArticle && currentArticle !== article) {
      currentArticle.classList.remove("x-snap-active");
    }
    currentArticle = article;
    if (currentArticle) {
      currentArticle.classList.add("x-snap-active");
    }
  }

  function getAnchorArticle(articles) {
    if (currentArticle && currentArticle.isConnected && articles.includes(currentArticle)) {
      const top = currentArticle.getBoundingClientRect().top;
      const recent = Date.now() - lastKeyNavTime < 1500;
      if (recent || (top >= -window.innerHeight * 0.5 && top <= window.innerHeight * 0.85)) {
        return currentArticle;
      }
    }

    const topOffset = getTopOffset();
    let best = null;
    let bestDist = Infinity;
    for (const a of articles) {
      const dist = Math.abs(a.getBoundingClientRect().top - topOffset);
      if (dist < bestDist) {
        bestDist = dist;
        best = a;
      }
    }
    return best;
  }

  function scrollToArticle(article) {
    setActiveArticle(article);
    const delta = article.getBoundingClientRect().top - getTopOffset();
    window.scrollBy({
      top: delta,
      behavior: SMOOTH_SCROLL ? "smooth" : "instant",
    });
  }

  function move(direction, explicitAnchor = null) {
    const allArticles = getSortedArticles({ skipAds: false });
    const navArticles = AD_SKIP_ON_PAGER
      ? allArticles.filter((a) => !isAdArticle(a))
      : allArticles;

    if (allArticles.length === 0) return;

    const topOffset = getTopOffset();
    const anchor =
      explicitAnchor && explicitAnchor.isConnected && allArticles.includes(explicitAnchor)
        ? explicitAnchor
        : getAnchorArticle(navArticles.length > 0 ? navArticles : allArticles);

    const idx = anchor ? navArticles.indexOf(anchor) : -1;
    let target = null;

    if (direction === "next") {
      if (idx >= 0 && idx + 1 < navArticles.length) {
        const anchorTop = anchor.getBoundingClientRect().top;
        if (!currentArticle && !explicitAnchor && anchorTop > topOffset + 40) {
          target = anchor;
        } else {
          target = navArticles[idx + 1];
        }
      } else if (anchor && idx < 0) {
        const anchorTop = anchor.getBoundingClientRect().top;
        target = navArticles.find((a) => a.getBoundingClientRect().top > anchorTop + 5);
      } else {
        target = navArticles.find((a) => a.getBoundingClientRect().top > topOffset + 25);
      }

      if (target) {
        scrollToArticle(target);
      } else {
        window.scrollBy({
          top: window.innerHeight * 0.75,
          behavior: SMOOTH_SCROLL ? "smooth" : "instant",
        });
      }
    } else {
      if (idx > 0) {
        target = navArticles[idx - 1];
      } else if (anchor && idx < 0) {
        const anchorTop = anchor.getBoundingClientRect().top;
        const above = navArticles.filter((a) => a.getBoundingClientRect().top < anchorTop - 5);
        target = above.length > 0 ? above[above.length - 1] : null;
      } else {
        const above = navArticles.filter((a) => a.getBoundingClientRect().top < topOffset - 25);
        target = above.length > 0 ? above[above.length - 1] : null;
      }

      if (target) {
        scrollToArticle(target);
      } else {
        window.scrollBy({
          top: -window.innerHeight * 0.75,
          behavior: SMOOTH_SCROLL ? "smooth" : "instant",
        });
      }
    }

    lastKeyNavTime = Date.now();
  }

  // ===== 単発フォローキー（f） =====
  async function runFollowOnlyAction(article) {
    if (isActionRunning) return;
    if (rejectIfQueueFull("フォロー")) return;
    const adKind = syncAdState(article);
    if (AD_BLOCK_ACTION && adKind) {
      showToast("🚫 広告ポストのためフォローをブロックしました", "#7f1d1d", 2500);
      return;
    }

    isActionRunning = true;
    try {
      const res = await tryFollowAuthor(article, { respectCooldown: false });
      if (res === "followed") {
        showToast("➕ フォローしました", "#15803d", 2000);
      } else if (res === "already_following") {
        showToast("すでにフォロー中です", "#374151", 2000);
      } else if (res === "limited") {
        const st = getSelfLimitStatus("follow");
        showToast(
          `🛡️ フォロー自主上限(${st.windowLabel})に到達中\nあと約${formatWaitDuration(st.waitMs)}`,
          "#1e3a8a",
          3500
        );
      } else if (res === "paused") {
        showToast("⛔ フォロー自動停止中です（右上バッジで解除可）", "#b91c1c", 3000);
      }
    } finally {
      isActionRunning = false;
    }
  }

  // ===== ボタン実行制御 =====
  async function runButtonAction(article, btn, fromKeyboard) {
    if (isActionRunning) return;

    updateNavigationState();
    const adKind = syncAdState(article);

    // ② 広告ポストの誤爆ロック
    if (AD_BLOCK_ACTION && adKind) {
      if (btn) applyIdleButtonStyle(btn, article);
      const label = adKind === "pr" ? "PR表記ポスト" : "広告ポスト";
      showToast(`🚫 ${label}のため一括操作をブロックしました`, "#7f1d1d", 2500);
      blurActive();

      if (!isPagerDisabled() && AUTO_NEXT_AFTER_ACTION && (fromKeyboard || AUTO_NEXT_ON_MOUSE_CLICK)) {
        await sleep(80);
        move("next", article);
      }
      return;
    }

    if (!btn) return;
    if (btn.dataset.queued === "1") {
      showToast("⏳ このポストはすでにキュー待機中です", "#c2410c", 2000);
      return;
    }

    const dlMode = isVideoDlMode();

    // キュー満杯時は通常TL・動画DLモード問わず操作を受け付けない
    if (rejectIfQueueFull(dlMode ? "動画DL" : "操作")) {
      return;
    }

    isActionRunning = true;
    pendingMove = null;

    const pagerDisabled = isPagerDisabled();
    if (!pagerDisabled) {
      setActiveArticle(article);
    }

    btn.dataset.done = "1";
    btn.textContent = dlMode ? "DL..." : "...";
    btn.style.opacity = "0.7";
    btn.style.cursor = "wait";

    let haltAutoNext = false;

    try {
      if (dlMode) {
        const res = await performVideoDownload(article, btn);
        btn.textContent = res.label;
        btn.style.background = res.bg;
        haltAutoNext = Boolean(res.haltAutoNext);
      } else {
        const done = [];

        // フォローはUI操作が伴うため画面移動前に処理（クールダウン＆自主上限あり）
        if (AUTO_FOLLOW && AUTO_FOLLOW_ON_ACTION_KEY) {
          const followRes = await tryFollowAuthor(article, { respectCooldown: true });
          if (followRes === "followed") {
            done.push("➕");
          }
        }

        const likeObj = AUTO_LIKE ? findLikeButton(article) : null;
        const bmObj = AUTO_BOOKMARK ? findBookmarkButton(article) : null;
        const wantLike = Boolean(
          likeObj && !likeObj.active && !pausedByError.like && !getSelfLimitStatus("like").limited
        );
        const wantBookmark = Boolean(
          bmObj && !bmObj.active && !pausedByError.bookmark && !getSelfLimitStatus("bookmark").limited
        );

        if (ENABLE_DELAY_QUEUE && (wantLike || wantBookmark)) {
          const accepted = enqueueLikeBookmark({
            article,
            btn,
            wantLike,
            wantBookmark,
            done,
          });
          if (accepted) {
            btn.dataset.queued = "1";
            btn.textContent = done.length > 0 ? `⏳ ${done.join("")}` : "⏳ 待機";
            btn.style.background = "#c2410c";
          } else {
            if (done.length > 0) {
              btn.textContent = `✓ ${done.join("")}`;
              btn.style.background = "#15803d";
            } else {
              btn.dataset.done = "0";
              applyIdleButtonStyle(btn, article);
            }
            haltAutoNext = true;
          }
        } else {
          const subDone = await executeLikeAndBookmark(article, {
            wantLike,
            wantBookmark,
            randomizeOrder: QUEUE_RANDOMIZE_ORDER,
          });
          done.push(...subDone);
          if (done.length > 0) {
            btn.textContent = `✓ ${done.join("")}`;
            btn.style.background = "#15803d";
          } else {
            btn.textContent = "済";
            btn.style.background = "#374151";
          }
        }
      }
    } catch (err) {
      log("error:", err);
      btn.textContent = "失敗";
      btn.style.background = "#991b1b";
    } finally {
      btn.style.opacity = "1";
      btn.style.cursor = "pointer";
      isActionRunning = false;
    }

    if (isPagerDisabled() || haltAutoNext) {
      pendingMove = null;
      return;
    }

    const shouldAutoNext =
      AUTO_NEXT_AFTER_ACTION && (fromKeyboard || AUTO_NEXT_ON_MOUSE_CLICK);
    const nextDir = pendingMove || (shouldAutoNext ? "next" : null);
    pendingMove = null;

    if (nextDir) {
      await sleep(80);
      blurActive();
      move(nextDir, article);
    }
  }

  // ===== アクションバー特定＆ボタン生成 =====
  function findActionBar(article, likeBtn) {
    const group = likeBtn.closest('[role="group"]');
    if (group && article.contains(group)) return group;

    const bm = findBookmarkButton(article)?.btn;
    const share = [...article.querySelectorAll('button, [role="button"]')].find((b) =>
      /共有|\bshare\b/i.test(norm(b.getAttribute("aria-label")))
    );
    const partner = bm || share;

    if (partner) {
      const ancestors = new Set();
      let cur = likeBtn.parentElement;
      while (cur && cur !== article) {
        ancestors.add(cur);
        cur = cur.parentElement;
      }
      cur = partner.parentElement;
      while (cur && cur !== article) {
        if (ancestors.has(cur)) return cur;
        cur = cur.parentElement;
      }
    }

    return likeBtn.parentElement;
  }

  function applyIdleButtonStyle(btn, article) {
    if (AD_BLOCK_ACTION && article && article.dataset.xqaAdKind) {
      btn.textContent = "🚫 広告";
      btn.title = "広告ポストのため一括アクションをロック中（押すとスキップ）";
      btn.style.background = "#7f1d1d";
      btn.style.cursor = "not-allowed";
      return;
    }

    btn.style.cursor = "pointer";
    if (isVideoDlMode()) {
      btn.textContent = "⬇";
      btn.title = "このポストの動画をローカルPythonサーバーへ保存";
      btn.style.background = "#2563eb";
    } else {
      btn.textContent = "○";
      btn.title = "いいね・ブクマ（遅延キュー）＋安全間隔フォローを実行";
      btn.style.background = "#166534";
    }
  }

  function createActionButton(article) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "x-quick-action-btn";
    btn.dataset.done = "0";
    btn.dataset.queued = "0";

    Object.assign(btn.style, {
      alignSelf: "center",
      flexShrink: "0",
      marginLeft: "6px",
      border: "none",
      borderRadius: "9999px",
      padding: "3px 9px",
      cursor: "pointer",
      fontWeight: "700",
      fontSize: "12px",
      lineHeight: "1.2",
      fontFamily: "system-ui, sans-serif",
      color: "#fff",
      transition: "background 0.15s, opacity 0.15s",
    });
    applyIdleButtonStyle(btn, article);

    for (const ev of ["mousedown", "pointerdown"]) {
      btn.addEventListener(ev, (e) => {
        e.stopPropagation();
      });
    }

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      runButtonAction(article, btn, false);
    });

    return btn;
  }

  // ===== タイムライン監視＆ボタン配置 =====
  function scanTweets() {
    updateNavigationState();
    scanXToasts();
    updateStatusBadges();

    if (isPagerDisabled() && currentArticle) {
      setActiveArticle(null);
    }

    const articles = document.querySelectorAll("article");
    for (const article of articles) {
      const adKind = syncAdState(article);

      if (DISABLE_BUTTON_ON_STATUS_PAGE && isStatusPage()) {
        continue;
      }

      const existing = article.querySelector(".x-quick-action-btn");
      if (existing) {
        if (existing.dataset.queued === "1") continue;
        if (existing.dataset.done === "0" || (AD_BLOCK_ACTION && adKind)) {
          applyIdleButtonStyle(existing, article);
        }
        continue;
      }

      const like = findLikeButton(article);
      if (!like) continue;

      const actionBar = findActionBar(article, like.btn);
      if (!actionBar || actionBar.querySelector(".x-quick-action-btn")) continue;

      actionBar.appendChild(createActionButton(article));
    }
  }

  let scheduled = false;
  const scheduleScan = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      scanTweets();
    }, 150);
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.body, { childList: true, subtree: true });
  setInterval(scanTweets, 2000);
  scanTweets();

  // ===== キーボード操作 =====
  window.addEventListener(
    "keydown",
    (e) => {
      updateNavigationState();
      if (isPagerDisabled()) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (isEditableTarget(e.target)) return;
      if (hasOpenDialog()) return;

      const key = e.key;
      if (NEXT_KEYS.includes(key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isActionRunning) {
          pendingMove = "next";
        } else {
          move("next");
        }
      } else if (PREV_KEYS.includes(key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isActionRunning) {
          pendingMove = "prev";
        } else {
          move("prev");
        }
      } else if (ACTION_KEYS.includes(key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isActionRunning) return;

        const allArticles = getSortedArticles({ skipAds: false });
        const target = getAnchorArticle(allArticles);
        if (!target) return;

        const btn = target.querySelector(".x-quick-action-btn");
        if (btn || (AD_BLOCK_ACTION && isAdArticle(target))) {
          runButtonAction(target, btn, true);
        }
      } else if (FOLLOW_ONLY_KEYS.includes(key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isActionRunning) return;

        const allArticles = getSortedArticles({ skipAds: false });
        const target = getAnchorArticle(allArticles);
        if (target) {
          runFollowOnlyAction(target);
        }
      }
    },
    true
  );

  // デバッグ・確認用（コンソールから現在カウント確認やテスト発火が可能）
  // 例: __xqaLimitInfo() / __xqaResetLimits() / __xqaTestAlert("follow")
  pageWin.__xqaLimitInfo = () => {
    for (const t of ACTION_TYPES) {
      const st = getSelfLimitStatus(t);
      console.log(`[XQA] ${t}:`, st.counts, st.limited ? `LIMITED (${st.windowLabel})` : "OK");
    }
  };
  pageWin.__xqaResetLimits = () => {
    localStorage.removeItem(LIMIT_STORAGE_KEY);
    updateStatusBadges();
    console.log("[XQA] self limit history cleared");
  };
  pageWin.__xqaTestAlert = (type = "follow") => {
    const t = ACTION_META[type] ? type : "follow";
    const label = ACTION_META[t].label;
    handleActionFail({
      type: t,
      detail: `${label}のレート制限（テスト） [HTTP 429]`,
      source: "テスト呼び出し",
      shouldPause: true,
    });
  };
  pageWin.__xqaTestFollowAlert = () => pageWin.__xqaTestAlert("follow");
})();
