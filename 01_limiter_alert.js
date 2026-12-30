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
