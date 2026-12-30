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
