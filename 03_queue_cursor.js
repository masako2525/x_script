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