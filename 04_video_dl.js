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
          if (ENABLE_DELAY_QUEUE && getPendingQueueCount() < QUEUE_MAX_SIZE) {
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
