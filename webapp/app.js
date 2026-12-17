(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor('#eaf5ff'); tg.setBackgroundColor('#eaf5ff'); } catch (_) {}
  }

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const toast = $('#toast');
  const modal = $('#deal-modal');
  const sellForm = $('#sell-form');
  let selectedGift = null;
  let activeFilter = 'all';
  let toastTimer = null;
  let marketItems = [];
  let myDeals = [];
  let me = null;

  const gifts = [
    { id: 'plush-pepe', name: 'Plush Pepe', emoji: '🐸', category: 'popular', label: 'Популярный', detail: 'Коллекционный Telegram-подарок.', color: 'mint', keywords: 'pepe плюш' },
    { id: 'durovs-cap', name: "Durov's Cap", emoji: '🧢', category: 'collectible', label: 'Коллекционный', detail: 'Подарок в виде фирменной кепки.', color: 'blue', keywords: 'durov cap кепка' },
    { id: 'signet-ring', name: 'Signet Ring', emoji: '💍', category: 'symbol', label: 'Украшение', detail: 'Кольцо из каталога подарков.', color: 'violet', keywords: 'ring кольцо signet' },
    { id: 'eternal-rose', name: 'Eternal Rose', emoji: '🌹', category: 'flower', label: 'Цветочный', detail: 'Роза для коллекции подарков.', color: 'rose', keywords: 'rose роза цветок' },
    { id: 'gem-signet', name: 'Gem Signet', emoji: '💎', category: 'collectible', label: 'Коллекционный', detail: 'Подарок с драгоценным камнем.', color: 'ice', keywords: 'gem камень signet' },
    { id: 'loot-bag', name: 'Loot Bag', emoji: '🎒', category: 'popular', label: 'Популярный', detail: 'Подарок в виде сумки с находками.', color: 'gold', keywords: 'loot bag сумка' },
    { id: 'sakura-flower', name: 'Sakura Flower', emoji: '🌸', category: 'flower', label: 'Цветочный', detail: 'Цветок сакуры из каталога.', color: 'pink', keywords: 'sakura flower сакура' },
    { id: 'heart-locket', name: 'Heart Locket', emoji: '💝', category: 'symbol', label: 'Украшение', detail: 'Подарок в форме сердечка.', color: 'rose', keywords: 'heart locket сердце' },
    { id: 'magic-potion', name: 'Magic Potion', emoji: '🧪', category: 'popular', label: 'Популярный', detail: 'Волшебное зелье для коллекции.', color: 'violet', keywords: 'magic potion зелье' },
    { id: 'jelly-bunny', name: 'Jelly Bunny', emoji: '🐰', category: 'collectible', label: 'Коллекционный', detail: 'Зайчик из каталога подарков.', color: 'pink', keywords: 'jelly bunny заяц' },
    { id: 'bunny-muffin', name: 'Bunny Muffin', emoji: '🧁', category: 'popular', label: 'Популярный', detail: 'Сладкий подарок с зайчиком.', color: 'cream', keywords: 'bunny muffin кекс' },
    { id: 'precious-peach', name: 'Precious Peach', emoji: '🍑', category: 'collectible', label: 'Коллекционный', detail: 'Персик из каталога подарков.', color: 'peach', keywords: 'peach персик' },
  ];

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
  }

  function authHeader() {
    const initData = tg?.initData || '';
    if (!initData) throw new Error('Открой Mini App через кнопку в Telegram, чтобы подтвердить профиль.');
    return { 'X-Telegram-Init-Data': initData };
  }

  async function api(path, options = {}) {
    let headers;
    try { headers = authHeader(); }
    catch (error) { throw error; }
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: { ...headers, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) throw new Error(data.detail || 'Не удалось выполнить запрос. Попробуй ещё раз.');
    return data;
  }

  function navigate(tab) {
    $$('.page').forEach((page) => page.classList.toggle('active', page.dataset.page === tab));
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab === 'deals') loadMyDeals();
    if (tab === 'profile') loadMe();
    if (tab === 'market') loadMarket($('#gift-search').value.trim());
  }

  function renderCatalog() {
    const query = $('#gift-search').value.trim().toLocaleLowerCase('ru');
    const filtered = gifts.filter((gift) => {
      const matchesFilter = activeFilter === 'all' || gift.category === activeFilter;
      const haystack = `${gift.name} ${gift.label} ${gift.detail} ${gift.keywords}`.toLocaleLowerCase('ru');
      return matchesFilter && (!query || haystack.includes(query));
    });
    $('#catalog-count').textContent = `${filtered.length} из ${gifts.length}`;
    $('#catalog-result-label').textContent = query ? `Результаты поиска: ${filtered.length}` : (activeFilter === 'all' ? 'Выбери подарок' : 'Подходящие подарки');
    const grid = $('#gift-grid');
    if (!filtered.length) {
      grid.innerHTML = '<div class="catalog-empty"><span>❄</span><strong>Ничего не найдено</strong><p>Измени запрос или категорию.</p></div>';
      return;
    }
    grid.innerHTML = filtered.map((gift) => `
      <article class="gift-card">
        <div class="gift-art ${gift.color}"><span class="gift-spark">✧</span><span class="gift-emoji">${gift.emoji}</span><span class="gift-snow">❄</span></div>
        <div class="gift-card-body">
          <span class="gift-label">${gift.label}</span><h3>${gift.name}</h3><p>${gift.detail}</p>
          <div class="gift-card-actions">
            <button type="button" class="gift-buy" data-buy="${gift.id}">Найти</button>
            <button type="button" class="gift-sell" data-sell="${gift.id}">Продать</button>
          </div>
        </div>
      </article>`).join('');
  }

  function giftForDescription(description) {
    const lower = String(description || '').toLocaleLowerCase('ru');
    return gifts.find((gift) => lower.includes(gift.name.toLocaleLowerCase('ru'))) || null;
  }

  function renderMarket(items) {
    marketItems = Array.isArray(items) ? items : [];
    const root = $('#market-listings');
    $('#offers-title').textContent = $('#gift-search').value.trim() ? 'Найденные предложения' : 'Что сейчас продают';
    if (!marketItems.length) {
      root.innerHTML = '<div class="listing-empty"><span>❄</span><strong>Пока нет активных объявлений</strong><p>Когда участники разместят подарки, они появятся здесь. Можно опубликовать первое предложение.</p><button class="small-button" id="empty-sell" type="button">Продать подарок</button></div>';
      $('#empty-sell')?.addEventListener('click', () => openSellModal(null));
      return;
    }
    root.innerHTML = marketItems.map((item) => {
      const gift = giftForDescription(item.description);
      return `<article class="offer-card">
        <div class="offer-art">${gift?.emoji || '🎁'}</div>
        <div class="offer-info"><span class="gift-label">Активное объявление</span><strong>${escapeHtml(item.description)}</strong><small>Продавец: ${escapeHtml(item.seller_name)}</small><small>№ ${escapeHtml(item.deal_id)}</small></div>
        <div class="offer-side"><b>${escapeHtml(item.price)} ₽</b><button type="button" data-join="${escapeHtml(item.deal_id)}">Выбрать</button></div>
      </article>`;
    }).join('');
  }

  async function loadMarket(query = '') {
    const root = $('#market-listings');
    if (root) root.innerHTML = '<div class="listing-empty">Ищем объявления… ❄</div>';
    try {
      const result = await api(`/api/market?query=${encodeURIComponent(query)}`);
      renderMarket(result.items || []);
    } catch (error) {
      if (root) root.innerHTML = `<div class="listing-empty">${escapeHtml(error.message)}</div>`;
    }
  }

  function statusClass(status) {
    if (status === 'completed') return 'done';
    if (status === 'disputed') return 'disputed';
    if (status === 'waiting_buyer') return 'waiting';
    return 'progress';
  }

  function renderMyDeals(items) {
    myDeals = Array.isArray(items) ? items : [];
    const root = $('#my-deals-list');
    if (!myDeals.length) {
      root.innerHTML = '<div class="listing-empty"><span>❄</span><strong>Пока нет сделок</strong><p>Найди подарок в маркете или размести своё объявление.</p><button class="small-button" id="go-market" type="button">Открыть маркет</button></div>';
      $('#go-market')?.addEventListener('click', () => navigate('market'));
      return;
    }
    root.innerHTML = myDeals.map((item) => {
      let actions = '';
      if (item.role === 'seller' && item.status === 'active') actions += `<button class="deal-action" data-deal-action="handover" data-id="${escapeHtml(item.deal_id)}">Отметить передачу</button>`;
      if (item.role === 'buyer' && item.status === 'awaiting_confirmation') actions += `<button class="deal-action" data-deal-action="confirm" data-id="${escapeHtml(item.deal_id)}">Подтвердить получение</button>`;
      if ((item.role === 'seller' || item.role === 'buyer') && ['active','awaiting_confirmation'].includes(item.status)) actions += `<button class="deal-action secondary" data-deal-action="dispute" data-id="${escapeHtml(item.deal_id)}">Открыть спор</button>`;
      const peer = item.role === 'seller' ? (item.buyer_name || 'покупатель ещё не присоединился') : item.seller_name;
      return `<article class="my-deal-card">
        <div class="my-deal-top"><b>Сделка #${escapeHtml(item.deal_id)}</b><span class="deal-status ${statusClass(item.status)}">${escapeHtml(item.status_label)}</span></div>
        <strong class="my-deal-name">${escapeHtml(item.description)}</strong>
        <div class="my-deal-meta"><span>${item.role === 'seller' ? 'Покупатель' : 'Продавец'}: ${escapeHtml(peer)}</span><b>${escapeHtml(item.price)} ₽</b></div>
        <div class="my-deal-actions">${actions || '<span class="deal-no-action">' + (item.status === 'waiting_buyer' ? 'Ожидает покупателя' : 'Действий пока нет') + '</span>'}</div>
      </article>`;
    }).join('');
  }

  async function loadMyDeals() {
    const root = $('#my-deals-list');
    if (root) root.innerHTML = '<div class="listing-empty">Загружаем твои сделки…</div>';
    try {
      const data = await api('/api/deals/mine');
      renderMyDeals(data.items || []);
    } catch (error) {
      if (root) root.innerHTML = `<div class="listing-empty">${escapeHtml(error.message)}</div>`;
    }
  }

  async function loadMe() {
    try {
      const data = await api('/api/me');
      me = data;
      const user = data.user || {};
      const name = user.full_name || 'Пользователь Telegram';
      const username = user.username ? '@' + user.username : `ID ${user.id}`;
      $('#profile-name').textContent = name;
      $('#profile-username').textContent = username;
      const initials = (name[0] || 'F').toUpperCase();
      $('#profile-avatar').textContent = initials;
      $('#header-avatar').textContent = initials;
      const stats = data.stats || {};
      $('#profile-stats').innerHTML = `
        <div class="profile-stat"><b>${Number(stats.deals_created || 0)}</b><span>Объявления</span></div>
        <div class="profile-stat"><b>${Number(stats.deals_bought || 0)}</b><span>Покупки</span></div>
        <div class="profile-stat"><b>${Number(stats.completed || 0)}</b><span>Завершено</span></div>
        <div class="profile-stat"><b>${stats.avg_rating == null ? '—' : Number(stats.avg_rating).toFixed(1) + '★'}</b><span>Рейтинг</span></div>`;
    } catch (error) {
      $('#profile-stats').textContent = error.message;
    }
  }

  function openSellModal(gift) {
    selectedGift = gift || null;
    $('#modal-title').textContent = selectedGift ? `Продать: ${selectedGift.name}` : 'Продать подарок';
    $('#item-description').value = selectedGift ? selectedGift.name : '';
    $('#item-price').value = '';
    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => $('#item-description').focus(), 80);
  }

  function closeModal() {
    modal.classList.remove('visible');
    modal.setAttribute('aria-hidden', 'true');
  }

  async function createListing(event) {
    event.preventDefault();
    const description = $('#item-description').value.trim();
    const price = $('#item-price').value.trim();
    if (!description || description.length > 200) return showToast('Проверь описание подарка.');
    if (!Number.isFinite(Number(price)) || Number(price) <= 0) return showToast('Укажи корректную цену.');
    const giftName = selectedGift?.name || description.split(' — ')[0].split(' #')[0].trim();
    const button = sellForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/deals', { method: 'POST', body: { gift_name: giftName, description, price } });
      closeModal();
      showToast(result.message || 'Объявление опубликовано.');
      await Promise.all([loadMarket($('#gift-search').value.trim()), loadMyDeals(), loadMe()]);
      navigate('deals');
    } catch (error) {
      showToast(error.message);
    } finally {
      button.disabled = false;
    }
  }

  async function joinListing(dealId) {
    try {
      const result = await api(`/api/deals/${encodeURIComponent(dealId)}/join`, { method: 'POST' });
      showToast(result.message || 'Ты присоединился к сделке.');
      await Promise.all([loadMarket($('#gift-search').value.trim()), loadMyDeals()]);
      navigate('deals');
    } catch (error) {
      showToast(error.message);
    }
  }

  async function performDealAction(action, dealId) {
    let body;
    if (action === 'dispute') {
      const reason = window.prompt('Кратко опиши проблему (от 3 до 700 символов):');
      if (reason === null) return;
      if (reason.trim().length < 3) return showToast('Добавь описание проблемы.');
      body = { reason: reason.trim() };
    }
    try {
      const result = await api(`/api/deals/${encodeURIComponent(dealId)}/${action}`, { method: 'POST', body });
      showToast(result.message || 'Статус обновлён.');
      await Promise.all([loadMyDeals(), loadMarket($('#gift-search').value.trim()), loadMe()]);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function sendSupport() {
    const message = window.prompt('Опиши вопрос поддержке одним сообщением (до 1000 символов):');
    if (message === null) return;
    if (message.trim().length < 2) return showToast('Добавь описание вопроса.');
    try {
      const result = await api('/api/support', { method: 'POST', body: { message: message.trim() } });
      showToast(`${result.message} Номер обращения: ${result.ticket_id}`);
    } catch (error) {
      showToast(error.message);
    }
  }

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.tab)));
  $('#header-avatar').addEventListener('click', () => navigate('profile'));
  $('#hero-create').addEventListener('click', () => openSellModal(null));
  $('#create-card').addEventListener('click', () => openSellModal(null));
  $('#join-card').addEventListener('click', () => navigate('market'));
  $('#modal-close').addEventListener('click', closeModal);
  modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });
  sellForm.addEventListener('submit', createListing);
  $('#refresh-market').addEventListener('click', () => loadMarket($('#gift-search').value.trim()));
  $('#gift-search').addEventListener('input', () => { renderCatalog(); loadMarket($('#gift-search').value.trim()); });
  $('#clear-search').addEventListener('click', () => { $('#gift-search').value = ''; activeFilter = 'all'; $$('.filter-chip').forEach((chip) => chip.classList.toggle('selected', chip.dataset.filter === 'all')); renderCatalog(); loadMarket(''); });
  $$('.filter-chip').forEach((button) => button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    $$('.filter-chip').forEach((chip) => chip.classList.toggle('selected', chip === button));
    renderCatalog();
  }));
  $('#gift-grid').addEventListener('click', (event) => {
    const buyButton = event.target.closest('[data-buy]');
    const sellButton = event.target.closest('[data-sell]');
    if (buyButton) {
      const gift = gifts.find((item) => item.id === buyButton.dataset.buy);
      $('#gift-search').value = gift?.name || '';
      renderCatalog();
      loadMarket(gift?.name || '');
      $('#market-listings').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (sellButton) {
      const gift = gifts.find((item) => item.id === sellButton.dataset.sell);
      openSellModal(gift || null);
    }
  });
  $('#market-listings').addEventListener('click', (event) => {
    const button = event.target.closest('[data-join]');
    if (button) joinListing(button.dataset.join);
  });
  $('#my-deals-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-deal-action]');
    if (button) performDealAction(button.dataset.dealAction, button.dataset.id);
  });
  $$('[data-action="my_deals"]').forEach((button) => button.addEventListener('click', () => navigate('deals')));
  $$('[data-action="profile"]').forEach((button) => button.addEventListener('click', () => loadMe()));
  $$('[data-action="support"]').forEach((button) => button.addEventListener('click', sendSupport));
  $('#rules-button').addEventListener('click', () => showToast('Не передавай пароли, коды Telegram, seed-фразы и доступ к аккаунту.'));

  renderCatalog();
  navigate('market');
  if (tg?.initData) {
    loadMe();
    loadMarket('');
  } else {
    showToast('Открой Funpaybot через кнопку в Telegram.');
  }
})();
