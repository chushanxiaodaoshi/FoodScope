'use strict';

const favorites = (() => {
  const opener = document.getElementById('favorites-open');
  const dialog = document.createElement('dialog');
  dialog.id = 'favorites-dialog';
  dialog.setAttribute('aria-labelledby', 'favorites-title');
  dialog.innerHTML = `
    <div class="favorites-head">
      <div><h2 id="favorites-title">想去清单</h2><p class="favorites-count"></p></div>
      <button class="favorites-close" type="button" aria-label="关闭想去清单">×</button>
    </div>
    <div class="favorites-list"></div>`;
  document.body.append(dialog);

  const icon = '<svg class="bookmark-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M5.75 3.25h8.5a.75.75 0 0 1 .75.75v12.25l-5-3-5 3V4a.75.75 0 0 1 .75-.75Z"/></svg>';
  const list = dialog.querySelector('.favorites-list');
  let storageKey;
  let saved = new Map();
  let reviewIndex;

  function readSaved() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return new Map(stored.map(item => [item.id, item]));
    } catch {
      return new Map();
    }
  }

  function ready() {
    const key = 'foodscope.want-to-go.v1.' + state.data.meta.mode;
    if (storageKey !== key) {
      storageKey = key;
      saved = readSaved();
      reviewIndex = null;
    }
    opener.disabled = false;
    syncButtons();
  }

  function setButton(node, isSaved) {
    const label = isSaved ? '已收藏' : '想去';
    node.setAttribute('aria-pressed', String(isSaved));
    node.setAttribute('aria-label', (isSaved ? '取消收藏 ' : '收藏 ') + node.dataset.placeName);
    node.title = node.getAttribute('aria-label');
    node.lastElementChild.textContent = label;
  }

  function syncButtons() {
    opener.innerHTML = icon + '<span>想去清单</span><small></small>';
    const count = opener.lastElementChild;
    count.textContent = saved.size;
    count.hidden = saved.size === 0;
    opener.setAttribute('aria-label', '想去清单，' + saved.size + ' 家餐厅');
    for (const node of document.querySelectorAll('button.save-place')) {
      setButton(node, saved.has(node.dataset.placeId));
    }
  }

  function setSaved(item, wanted) {
    // Merge with the latest list if another tab changed a different restaurant.
    const updated = readSaved();
    if (wanted) updated.set(item.id, item);
    else updated.delete(item.id);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...updated.values()]));
    } catch {
      flash('浏览器暂时无法保存清单。请检查本地存储设置。');
      return false;
    }
    saved = updated;
    syncButtons();
    return true;
  }

  function button(row, {compact = false} = {}) {
    const node = document.createElement('button');
    const item = {id:rowKeyForRestaurant(row), name:row.restaurant, city:row.city, cuisine:row.cuisine};
    node.type = 'button';
    node.className = compact ? 'save-place save-compact' : 'save-place';
    node.innerHTML = icon + '<span></span>';
    node.dataset.placeId = item.id;
    node.dataset.placeName = item.name;
    setButton(node, saved.has(item.id));
    node.onclick = event => {
      event.stopPropagation();
      setSaved(item, node.getAttribute('aria-pressed') !== 'true');
    };
    return node;
  }

  function reviewsFor(id) {
    if (!reviewIndex) {
      reviewIndex = new Map();
      // state.all is sorted oldest first. Build each restaurant's list newest first.
      for (let i = state.all.length - 1; i >= 0; i--) {
        const row = state.all[i];
        const key = rowKeyForRestaurant(row);
        if (!reviewIndex.has(key)) reviewIndex.set(key, []);
        reviewIndex.get(key).push(row);
      }
    }
    return reviewIndex.get(id) || [];
  }

  function renderList() {
    list.replaceChildren();
    const total = saved.size;
    dialog.querySelector('.favorites-count').textContent = total + ' 家餐厅 · 保存在此浏览器';
    if (!total) {
      list.innerHTML = '<div class="favorites-empty">' + icon +
        '<h3>想去的餐厅，留在这里</h3><p>在餐厅旁点「想去」，下次就能从清单里找到它和食客的评论。</p><button class="favorites-explore" type="button">继续逛餐厅</button></div>';
      list.querySelector('button').onclick = () => dialog.close();
      return;
    }
    for (const item of [...saved.values()].reverse()) {
      const rows = reviewsFor(item.id);
      const entry = document.createElement('article');
      entry.className = 'favorite-entry';
      entry.innerHTML = `<div class="favorite-summary">
        ${platePhoto(item.cuisine)}
        <div><h3>${esc(item.name)}</h3><p>${esc(item.city)} · ${esc(item.cuisine)}</p></div>
        <button type="button" class="favorite-remove" aria-label="从想去清单移除 ${esc(item.name)}">移除</button>
      </div>`;
      entry.querySelector('.favorite-remove').onclick = () => {
        const index = [...list.children].indexOf(entry);
        if (!setSaved(item, false)) return;
        entry.remove();
        dialog.querySelector('.favorites-count').textContent = saved.size + ' 家餐厅 · 保存在此浏览器';
        if (!saved.size) renderList();
        const next = list.children[Math.min(index, list.children.length - 1)];
        next.querySelector('button')?.focus();
      };
      if (rows.length) {
        const reviews = document.createElement('details');
        reviews.className = 'favorite-reviews';
        reviews.innerHTML = `<summary>查看 ${fmt(rows.length)} 条样本评论 <span>均分 ${average(rows).toFixed(2)} ★</span></summary><div class="review-list"></div>`;
        reviews.ontoggle = () => {
          if (reviews.open && !reviews.lastElementChild.children.length)
            displayStoreReviews(reviews.lastElementChild, rows);
        };
        entry.append(reviews);
      } else {
        const note = document.createElement('p');
        note.className = 'favorite-missing';
        note.textContent = '当前样本里已找不到这家店的评论。';
        entry.append(note);
      }
      list.append(entry);
    }
  }

  function show() {
    if (!storageKey) return;
    saved = readSaved();
    syncButtons();
    renderList();
    dialog.showModal();
    dialog.querySelector('.favorites-close').focus({preventScroll:true});
  }

  opener.disabled = true;
  opener.onclick = show;
  dialog.querySelector('.favorites-close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  window.addEventListener('storage', event => {
    if (storageKey && (event.key === storageKey || event.key === null)) {
      saved = readSaved();
      syncButtons();
      if (dialog.open) renderList();
    }
  });

  return {ready, button, show};
})();
