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
