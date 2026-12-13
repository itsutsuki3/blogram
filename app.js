(function () {
  "use strict";
  var grid = document.getElementById("grid");
  var empty = document.getElementById("empty");
  var input = document.getElementById("searchInput");
  var panel = document.getElementById("searchPanel");
  var status = document.getElementById("feedStatus");
  var count = document.getElementById("resultCount");
  var reset = document.getElementById("resetFilter");
  var highlightRoot = document.getElementById("highlights");
  var posts = (window.BLOG_POSTS || []).slice();
  var activeGenre = "";
  var genres = ["学生生活", "ガジェット", "ぶらり旅行", "ミュージアム", "おすすめ", "ミニマリスト"];
  var fallbackImage = "https://itsuki-campuslife.com/wp-content/uploads/2021/12/cropped-%E3%82%A2%E3%82%A4%E3%82%B3%E3%83%B3%EF%BC%88%E6%AD%A3%E6%96%B9%E5%BD%A2%EF%BC%89webp-192x192.webp";
  document.getElementById("year").textContent = new Date().getFullYear();

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }
  function niceDate(value) {
    var date = new Date(value);
    return isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ja-JP", { year:"numeric", month:"long", day:"numeric" }).format(date);
  }
  function sourceImage(post) { return post.image || fallbackImage; }
  function makeHighlight(label, image, genre) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "highlight";
    button.dataset.genre = genre;
    button.setAttribute("aria-pressed", activeGenre === genre ? "true" : "false");
    button.setAttribute("aria-label", genre ? label + "の記事で絞り込む" : "すべての記事を表示");
    button.innerHTML = '<span class="highlight-ring"><img src="' + escapeHtml(image) + '" alt="" loading="lazy" onerror="this.src=\'' + fallbackImage + '\'"></span><span class="highlight-label">' + escapeHtml(label) + '</span>';
    button.addEventListener("click", function () {
      activeGenre = activeGenre === genre ? "" : genre;
      input.value = "";
      updateHighlights();
      render();
    });
    return button;
  }
  function updateHighlights() {
    highlightRoot.querySelectorAll(".highlight").forEach(function (button) {
      var active = (button.dataset.genre || "") === activeGenre;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }
  function buildHighlights() {
    highlightRoot.textContent = "";
    highlightRoot.appendChild(makeHighlight("すべて", sourceImage(posts[0] || {}), ""));
    genres.forEach(function (genre) {
      var post = posts.find(function (item) { return (item.tags || []).includes(genre); });
      if (post) highlightRoot.appendChild(makeHighlight(genre, sourceImage(post), genre));
    });
    var total = highlightRoot.querySelectorAll(".highlight").length - 1;
    document.querySelector(".stats li:nth-child(2) strong").textContent = String(total);
  }
  function render() {
    var query = input.value.trim().toLocaleLowerCase("ja");
    var visible = posts.filter(function (post) {
      var titleMatches = !query || post.title.toLocaleLowerCase("ja").includes(query);
      var genreMatches = !activeGenre || (post.tags || []).includes(activeGenre);
      return titleMatches && genreMatches;
    });
    grid.innerHTML = visible.map(function (post, index) {
      var image = sourceImage(post);
      var date = niceDate(post.date);
      var title = String(post.title || "");
      return '<a class="tile" href="' + escapeHtml(post.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + escapeHtml(title) + ' を読む（新しいタブで開きます）" title="' + escapeHtml(title) + '">' +
        '<img src="' + escapeHtml(image) + '" alt="" loading="' + (index < 6 ? "eager" : "lazy") + '" decoding="async" onerror="this.src=\'' + fallbackImage + '\'">' +
        '<span class="tile-overlay"><span class="tile-title">' + escapeHtml(title) + '</span>' + (date ? '<span class="tile-date">' + escapeHtml(date) + '</span>' : '') + '<span class="tile-read">記事を読む ↗</span></span></a>';
    }).join("");
    empty.hidden = visible.length > 0;
    grid.hidden = visible.length === 0;
    document.getElementById("postCount").textContent = String(posts.length);
    count.textContent = query ? "「" + input.value.trim() + "」 · " + visible.length + "件" : (activeGenre ? activeGenre + " · " : "") + visible.length + "件";
    reset.hidden = !(query || activeGenre);
    updateHighlights();
  }
  document.getElementById("searchToggle").addEventListener("click", function () {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) { input.focus(); panel.scrollIntoView({ behavior:"smooth", block:"nearest" }); }
    else { input.value = ""; render(); }
  });
  input.addEventListener("input", function () { activeGenre = ""; render(); });
  document.getElementById("searchClear").addEventListener("click", function () { input.value = ""; input.focus(); render(); });
  reset.addEventListener("click", function () { input.value = ""; activeGenre = ""; render(); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { input.value = ""; activeGenre = ""; panel.hidden = true; render(); }
  });
  document.querySelectorAll('[data-action="theme"]').forEach(function (button) {
    button.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("bloglam-theme", next); } catch (e) {}
    });
  });
  buildHighlights();
  render();
  fetch("api/posts", { headers: { Accept: "application/json" } })
    .then(function (response) { if (!response.ok) throw new Error("feed unavailable"); return response.json(); })
    .then(function (data) {
      if (!Array.isArray(data.posts)) throw new Error("invalid feed");
      posts = data.posts;
      status.textContent = "ブログの RSS と同期済み" + (data.updatedAt ? " · " + niceDate(data.updatedAt) + " 更新" : "");
      buildHighlights();
      render();
    })
    .catch(function () {
      status.textContent = posts.length ? "保存済みの記事を表示中" : "RSS を読み込めませんでした。";
      buildHighlights();
      render();
    });
})();
