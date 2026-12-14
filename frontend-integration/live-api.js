/* BHARTI live API bridge. Static HTML remains as fallback/SEO snapshot. */
(function () {
  'use strict';
  var base = (window.BHARTI_API_BASE || '').replace(/\/$/, '');
  if (!base) return;
  var types = ['jobs','results','admit-cards','answer-keys','admissions','scholarships','syllabus'];
  var cache = {};
  function get(type) {
    if (cache[type]) return cache[type];
    cache[type] = fetch(base + '/api/public/' + encodeURIComponent(type), { headers: { 'Accept': 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error('API ' + r.status); return r.json(); })
      .then(function (d) { return (d.items || []).map(function (x) { x.type = type; return x; }); });
    return cache[type];
  }
  function all() { return Promise.all(types.map(get)).then(function (groups) { return [].concat.apply([], groups); }); }
  function render(box, items) {
    if (!window.BhartiRender || !window.BhartiRender.card) return;
    var R = window.BhartiRender;
    var catsPromise = fetch(base + '/api/public/categories').then(function (r) { if (!r.ok) throw new Error('categories'); return r.json(); }).then(function (d) { return d.items || []; }).catch(function () { return []; });
    catsPromise.then(function (cats) {
      var limit = parseInt(box.getAttribute('data-limit') || '0', 10);
      var scope = box.getAttribute('data-scope');
      var category = (box.getAttribute('data-category') || '').split(',').filter(Boolean);
      var filtered = items.filter(function (x) { return (!scope || x.scope === scope) && (!category.length || category.indexOf(x.category) >= 0); });
      filtered = R.sortByDate(filtered);
      if (limit > 0) filtered = filtered.slice(0, limit);
      var grid = box.querySelector('.grid');
      if (!grid) { grid = document.createElement('div'); grid.className = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'; box.appendChild(grid); }
      filtered.forEach(function (x) {
        var href = R.url(x);
        var holder = document.createElement('div');
        holder.innerHTML = R.card(x, cats);
        var existing = Array.prototype.slice.call(grid.querySelectorAll('a[href]')).find(function (a) { return a.getAttribute('href') === href; });
        if (existing) {
          var article = existing.closest('article');
          var oldWrap = article && article.parentElement;
          if (oldWrap && oldWrap.parentElement === grid) oldWrap.replaceWith(holder); else if (article) article.replaceWith(holder.firstElementChild);
        } else {
          grid.appendChild(holder);
        }
      });
      box.setAttribute('data-api-loaded', 'true');
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-source]'));
    boxes.forEach(function (box) {
      var src = (box.getAttribute('data-source') || '').split(',').filter(Boolean);
      if (!src.length) return;
      var promise = src[0] === 'all' ? all() : Promise.all(src.map(get)).then(function (g) { return [].concat.apply([], g); });
      promise.then(function (items) { render(box, items); }).catch(function (e) { console.warn('BHARTI API fallback: static HTML retained.', e); });
    });
  });
})();
