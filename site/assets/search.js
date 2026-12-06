/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 搜索页（/search?q=）
 * 文件：site/assets/search.js
 *
 * 全量本地检索：/data/index.json.gz 里 17,220 件商品全部在浏览器里，
 * 走 RM.search.run()（印尼语归一化 + 多词包含匹配 + 命中加权）→ 排序 → 分页。
 * 支持 URL 参数：q / page / sort / brand / minPrice / maxPrice / rating
 * （切换时用 history.replaceState 保留其它 query 参数，绝不整串清空）。
 *
 * 必须能真命中：`milk`、`ayam`、`attack`、`smeg`、`riverland`、`usda`、`susu` 等
 * （这些词在源站店铺里都有真实商品，本站索引同样能搜到）。
 * 像素：PageView 由 RM.mount() 打；结果卡点击进详情后由 product.js 打 ViewContent。
 * ======================================================================= */
(function () {
  'use strict';
  RM.mount();
  var esc = RM.fmt.esc, PER = 48;
  var rows = [], state = { q: '', sort: 'relevance', brand: '', min: '', max: '', rating: 0, page: 1 };

  function params() {
    var p = new URLSearchParams(location.search);
    state.q = p.get('q') || '';
    state.sort = p.get('sort') || 'relevance';
    state.brand = p.get('brand') || '';
    state.min = p.get('minPrice') || '';
    state.max = p.get('maxPrice') || '';
    state.rating = Number(p.get('rating') || 0);
    state.page = Math.max(1, Number(p.get('page') || 1));
  }
  /** 只改自己要改的参数，保留 utm 等其它 query（契约要求不要清 URL 参数） */
  function go(patch) {
    var p = new URLSearchParams(location.search);
    Object.keys(patch).forEach(function (k) {
      if (patch[k] === '' || patch[k] == null) p.delete(k); else p.set(k, String(patch[k]));
    });
    history.replaceState(null, '', '/search?' + p.toString());
    params();
    render();
  }

  /** 检索 + 排序 + 筛选（全部本地完成） */
  function matches() {
    var out = RM.search.run(rows, state.q);          // 多词包含匹配（命中打分 _s）
    if (state.sort === 'relevance') {
      if (state.q.trim()) out.sort(function (a, b) { return (b._s || 0) - (a._s || 0); });
      else out = RM.search.sort(out, 'best');        // 没写关键词时按热销
    } else {
      out = RM.search.sort(out, state.sort);
    }
    if (state.brand) out = out.filter(function (r) { return r.brand === state.brand; });
    if (state.min) out = out.filter(function (r) { return r.price >= Number(state.min); });
    if (state.max) out = out.filter(function (r) { return r.price <= Number(state.max); });
    if (state.rating) out = out.filter(function (r) { return r.rating >= state.rating; });
    return out;
  }

  function sortsHtml() {
    var list = [
      ['relevance', 'Paling relevan'], ['best', 'Terlaris'], ['cheap', 'Termurah'],
      ['exp', 'Termahal'], ['popular', 'Terpopuler'], ['rating', 'Rating'],
    ];
    return list.map(function (s) {
      return '<button class="sort-btn ' + (state.sort === s[0] ? 'on' : '') + '" data-sort="' + s[0] + '">' + s[1] + '</button>';
    }).join('');
  }

  function render() {
    var hit = matches();
    var totalPage = Math.max(1, Math.ceil(hit.length / PER));
    if (state.page > totalPage) state.page = totalPage;
    var slice = hit.slice((state.page - 1) * PER, state.page * PER);

    RM.$('#search-title').textContent = state.q ? 'Hasil pencarian untuk “' + state.q + '”' : 'Semua produk';
    RM.$('#search-count').textContent = RM.fmt.num(hit.length) + ' produk' +
      (state.brand ? ' · brand ' + state.brand : '') + (state.rating ? ' · rating ≥ ' + state.rating : '');

    RM.$('#search-box').innerHTML =
      '<input id="s-q" type="search" value="' + esc(state.q) + '" placeholder="Cari produk di Ranch Market" aria-label="Cari produk">';
    RM.$('#search-sorts').innerHTML = sortsHtml();

    // 品牌快筛（取当前结果里高频品牌前 40 个）
    var brands = {};
    hit.forEach(function (r) { if (r.brand) brands[r.brand] = (brands[r.brand] || 0) + 1; });
    var btop = Object.keys(brands).sort(function (a, b) { return brands[b] - brands[a]; }).slice(0, 40);
    RM.$('#search-filters-inline').innerHTML =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      (state.brand ? '<button class="sort-btn on" data-brand="">✕ ' + esc(state.brand) + '</button>' : '') +
      btop.slice(0, 12).map(function (b) {
        return '<button class="sort-btn ' + (state.brand === b ? 'on' : '') + '" data-brand="' + esc(b) + '">' + esc(b) + ' (' + brands[b] + ')</button>';
      }).join('') +
      '<input id="s-min" class="sort-btn" style="width:100px" placeholder="Min Rp" value="' + esc(state.min) + '">' +
      '<input id="s-max" class="sort-btn" style="width:100px" placeholder="Max Rp" value="' + esc(state.max) + '">' +
      '<button class="sort-btn ' + (state.rating >= 4 ? 'on' : '') + '" data-rating="' + (state.rating >= 4 ? '' : '4') + '">Rating 4+</button>' +
      '</div>';

    RM.$('#search-grid').innerHTML = slice.length ? slice.map(function (r) { return RM.ui.pcard(r); }).join('')
      : '<div class="empty" style="grid-column:1/-1"><div class="ico">🔍</div>' +
        (state.q ? 'Tidak ada produk untuk “' + esc(state.q) + '”.' : 'Belum ada produk.') +
        '<br><a href="/produk" style="color:#b11016">Lihat semua produk</a></div>';

    // 分页：首/上/N/下/末
    var pages = [];
    var from = Math.max(1, state.page - 2), to = Math.min(totalPage, from + 4);
    if (to - from < 4) from = Math.max(1, to - 4);
    for (var i = from; i <= to; i++) pages.push(i);
    RM.$('#search-pager').innerHTML = totalPage > 1 ? (
      '<button data-page="1" ' + (state.page === 1 ? 'disabled' : '') + '>«</button>' +
      '<button data-page="' + (state.page - 1) + '" ' + (state.page === 1 ? 'disabled' : '') + '>‹</button>' +
      pages.map(function (p) { return '<button data-page="' + p + '" class="' + (p === state.page ? 'on' : '') + '">' + p + '</button>'; }).join('') +
      '<button data-page="' + (state.page + 1) + '" ' + (state.page === totalPage ? 'disabled' : '') + '>›</button>' +
      '<button data-page="' + totalPage + '" ' + (state.page === totalPage ? 'disabled' : '') + '>»</button>'
    ) : '';
  }

  /* 事件委托：排序 / 品牌 / 评分 / 价格 / 分页 / 站内搜索框 */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sort],[data-brand],[data-rating],[data-page]');
    if (!b) return;
    if (b.hasAttribute('data-sort')) go({ sort: b.getAttribute('data-sort'), page: 1 });
    else if (b.hasAttribute('data-brand')) go({ brand: b.getAttribute('data-brand'), page: 1 });
    else if (b.hasAttribute('data-rating')) go({ rating: b.getAttribute('data-rating'), page: 1 });
    else if (b.hasAttribute('data-page')) {
      var p = Number(b.getAttribute('data-page'));
      if (p >= 1) { go({ page: p }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 's-min' || e.target.id === 's-max') {
      go({ minPrice: RM.$('#s-min').value, maxPrice: RM.$('#s-max').value, page: 1 });
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.id === 's-q' && e.key === 'Enter') go({ q: e.target.value.trim(), page: 1 });
  });

  RM.data.index().then(function (r) {
    rows = r;
    params();
    // 首屏若没带 q，就用头部搜索框的值兜底
    if (!state.q) {
      var qi = RM.$('#q');
      if (qi && qi.value) state.q = qi.value;
    }
    render();
  }).catch(function (e) {
    RM.$('#search-grid').innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="ico">⚠️</div>' +
      'Indeks produk gagal dimuat: ' + esc(e.message) + '</div>';
  });
})();
