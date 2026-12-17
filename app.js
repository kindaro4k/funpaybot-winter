(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor('#eaf5ff'); tg.setBackgroundColor('#eaf5ff'); } catch (_) {}
  }

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const modal = $('#deal-modal');
  const sellForm = $('#sell-form');
  const buyForm = $('#buy-form');
  const toast = $('#toast');
  let selectedMode = 'sell';
  let selectedGift = null;
  let activeFilter = 'all';
  let toastTimer;

  const gifts = [
    { id: 'plush-pepe', name: 'Plush Pepe', emoji: '🐸', category: 'popular', label: 'Коллекционный', detail: 'Мягкий персонаж из коллекции Telegram.', color: 'mint', keywords: 'pepe плюш pepe' },
    { id: 'durovs-cap', name: "Durov's Cap", emoji: '🧢', category: 'collectible', label: 'Коллекционный', detail: 'Подарок в виде фирменной кепки.', color: 'blue', keywords: 'durov cap кепка' },
    { id: 'signet-ring', name: 'Signet Ring', emoji: '💍', category: 'symbol', label: 'Украшение', detail: 'Кольцо из каталога Telegram-подарков.', color: 'violet', keywords: 'ring кольцо signet' },
    { id: 'eternal-rose', name: 'Eternal Rose', emoji: '🌹', category: 'flower', label: 'Цветочный', detail: 'Роза для коллекции подарков.', color: 'rose', keywords: 'rose роза цветок' },
    { id: 'gem-signet', name: 'Gem Signet', emoji: '💎', category: 'collectible', label: 'Коллекционный', detail: 'Подарок с драгоценным камнем.', color: 'ice', keywords: 'gem камень signet' },
    { id: 'loot-bag', name: 'Loot Bag', emoji: '🎒', category: 'popular', label: 'Популярный', detail: 'Подарок в виде сумки с находками.', color: 'gold', keywords: 'loot bag сумка' },
    { id: 'sakura-flower', name: 'Sakura Flower', emoji: '🌸', category: 'flower', label: 'Цветочный', detail: 'Цветок сакуры из каталога.', color: 'pink', keywords: 'sakura flower сакура' },
    { id: 'heart-locket', name: 'Heart Locket', emoji: '💝', category: 'symbol', label: 'Украшение', detail: 'Подарок в форме сердечка.', color: 'rose', keywords: 'heart locket сердце' },
    { id: 'magic-potion', name: 'Magic Potion', emoji: '🧪', category: 'popular', label: 'Популярный', detail: 'Волшебное зелье для коллекции.', color: 'violet', keywords: 'magic potion зелье' },
    { id: 'jelly-bunny', name: 'Jelly Bunny', emoji: '🐰', category: 'collectible', label: 'Коллекционный', detail: 'Зайчик из каталога подарков.', color: 'pink', keywords: 'jelly bunny заяц' },
    { id: 'bunny-muffin', name: 'Bunny Muffin', emoji: '🧁', category: 'popular', label: 'Популярный', detail: 'Сладкий подарок с зайчиком.', color: 'cream', keywords: 'bunny muffin кекс' },
    { id: 'precious-peach', name: 'Precious Peach', emoji: '🍑', category: 'collectible', label: 'Коллекционный', detail: 'Персик из каталога Telegram-подарков.', color: 'peach', keywords: 'peach персик' },
  ];

  const user = tg?.initDataUnsafe?.user;
  const displayName = user ? [user.first_name, user.last_name].filter(Boolean).join(' ') : 'Гость';
  const username = user?.username ? '@' + user.username : (user ? 'Пользователь Telegram' : 'Открой приложение из Telegram');
  $('#profile-name').textContent = displayName;
  $('#profile-username').textContent = username;
  const initials = (user?.first_name?.[0] || 'F').toUpperCase();
  $('#profile-avatar').textContent = initials;
  $('#header-avatar').textContent = initials;

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
  }

  function sendAction(payload, successMessage) {
    if (!tg || typeof tg.sendData !== 'function') {
      showToast('Открой Mini App из Telegram, чтобы отправить действие боту.');
      return;
    }
    try {
      tg.sendData(JSON.stringify(payload));
      showToast(successMessage || 'Отправлено боту. Вернись в чат для результата.');
    } catch (_) {
      showToast('Не удалось отправить запрос. Открой приложение заново.');
    }
  }

  function navigate(tab) {
    $$('.page').forEach((page) => page.classList.toggle('active', page.dataset.page === tab));
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
      grid.innerHTML = '<div class="catalog-empty"><span>❄</span><strong>Ничего не найдено</strong><p>Попробуй изменить запрос или выбрать другую категорию.</p><button type="button" id="reset-catalog">Сбросить фильтры</button></div>';
      $('#reset-catalog').addEventListener('click', () => {
        $('#gift-search').value = '';
        activeFilter = 'all';
        $$('.filter-chip').forEach((chip) => chip.classList.toggle('selected', chip.dataset.filter === 'all'));
        renderCatalog();
      });
      return;
    }
    grid.innerHTML = filtered.map((gift) => `
      <article class="gift-card">
        <div class="gift-art ${gift.color}"><span class="gift-spark">✧</span><span class="gift-emoji">${gift.emoji}</span><span class="gift-snow">❄</span></div>
        <div class="gift-card-body">
          <span class="gift-label">${gift.label}</span>
          <h3>${gift.name}</h3>
          <p>${gift.detail}</p>
          <div class="gift-card-actions">
            <button type="button" class="gift-buy" data-buy="${gift.id}">Купить</button>
            <button type="button" class="gift-sell" data-sell="${gift.id}">Продать</button>
          </div>
        </div>
      </article>`).join('');
  }

  function openModal(mode = 'sell', gift = null) {
    selectedGift = gift;
    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
    setMode(mode);
    setTimeout(() => (mode === 'sell' ? $('#item-description') : $('#deal-code')).focus(), 80);
  }

  function closeModal() {
    modal.classList.remove('visible');
    modal.setAttribute('aria-hidden', 'true');
  }

  function setMode(mode) {
    selectedMode = mode;
    $$('.mode-button').forEach((button) => button.classList.toggle('selected', button.dataset.mode === mode));
    sellForm.classList.toggle('hidden', mode !== 'sell');
    buyForm.classList.toggle('hidden', mode !== 'buy');
    const itemName = selectedGift?.name;
    $('#modal-title').textContent = mode === 'sell' ? (itemName ? `Продать: ${itemName}` : 'Создать сделку') : (itemName ? `Купить: ${itemName}` : 'Присоединиться к сделке');
    $('.modal-subtitle').textContent = mode === 'sell' ? 'Добавь выбранный подарок и укажи цену.' : 'Для покупки введи код активной сделки продавца.';
    if (mode === 'sell' && selectedGift) $('#item-description').value = selectedGift.name;
    const hint = $('#selected-gift-hint');
    hint.classList.toggle('hidden', !(mode === 'buy' && selectedGift));
    hint.textContent = mode === 'buy' && selectedGift ? `Выбран подарок: ${selectedGift.emoji} ${selectedGift.name}` : '';
  }

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.tab)));
  $('#hero-create').addEventListener('click', () => openModal('sell'));
  $('#create-card').addEventListener('click', () => openModal('sell'));
  $('#join-card').addEventListener('click', () => openModal('buy'));
  $('#modal-close').addEventListener('click', closeModal);
  modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });
  $$('.mode-button').forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));

  $('#gift-search').addEventListener('input', renderCatalog);
  $('#clear-search').addEventListener('click', () => { $('#gift-search').value = ''; renderCatalog(); $('#gift-search').focus(); });
  $$('.filter-chip').forEach((button) => button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    $$('.filter-chip').forEach((chip) => chip.classList.toggle('selected', chip === button));
    renderCatalog();
  }));
  $('#gift-grid').addEventListener('click', (event) => {
    const buyButton = event.target.closest('[data-buy]');
    const sellButton = event.target.closest('[data-sell]');
    const id = buyButton?.dataset.buy || sellButton?.dataset.sell;
    if (!id) return;
    const gift = gifts.find((item) => item.id === id);
    if (!gift) return;
    openModal(buyButton ? 'buy' : 'sell', gift);
  });

  sellForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const description = $('#item-description').value.trim();
    const price = $('#item-price').value.trim();
    if (!description || description.length > 200) return showToast('Описание должно быть от 1 до 200 символов.');
    if (!Number.isFinite(Number(price)) || Number(price) <= 0 || Number(price) > 99999999) return showToast('Укажи корректную цену.');
    closeModal();
    sendAction({ action: 'create_sell', description, price, gift_name: selectedGift?.name || '' }, 'Создаём карточку сделки…');
  });

  buyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const dealId = $('#deal-code').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!dealId || dealId.length < 4) return showToast('Проверь код сделки.');
    closeModal();
    sendAction({ action: 'join_deal', deal_id: dealId, gift_name: selectedGift?.name || '' }, 'Проверяем сделку…');
  });

  $$('[data-action]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'my_deals') sendAction({ action: 'my_deals' }, 'Запросили твои сделки…');
    if (action === 'profile') sendAction({ action: 'profile' }, 'Открываем статистику профиля…');
    if (action === 'support') sendAction({ action: 'support' }, 'Открываем поддержку в чате…');
  }));

  $('#rules-button').addEventListener('click', () => showToast('Не передавай коды входа, пароли, seed-фразы и доступ к аккаунту.'));
  renderCatalog();
  navigate('market');
})();
