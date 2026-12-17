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
  let toastTimer;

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
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
  }

  function sendAction(payload, successMessage) {
    if (!tg || typeof tg.sendData !== 'function') {
      showToast('Открой Mini App из Telegram, чтобы отправить действие боту.');
      return;
    }
    try {
      tg.sendData(JSON.stringify(payload));
      showToast(successMessage || 'Отправлено боту. Вернись в чат для результата.');
    } catch (error) {
      showToast('Не удалось отправить запрос. Открой приложение заново.');
    }
  }

  function navigate(tab) {
    $$('.page').forEach((page) => page.classList.toggle('active', page.dataset.page === tab));
    $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openModal(mode = 'sell') {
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
    $('#modal-title').textContent = mode === 'sell' ? 'Создать сделку' : 'Присоединиться к сделке';
    $('.modal-subtitle').textContent = mode === 'sell' ? 'Добавь подарок и укажи согласованную цену.' : 'Введи код, который продавец прислал тебе.';
  }

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.tab)));
  $('#hero-create').addEventListener('click', () => openModal('sell'));
  $('#create-card').addEventListener('click', () => openModal('sell'));
  $('#join-card').addEventListener('click', () => openModal('buy'));
  $('#modal-close').addEventListener('click', closeModal);
  modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });
  $$('.mode-button').forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));

  sellForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const description = $('#item-description').value.trim();
    const price = $('#item-price').value.trim();
    if (!description || description.length > 200) return showToast('Описание должно быть от 1 до 200 символов.');
    if (!Number.isFinite(Number(price)) || Number(price) <= 0 || Number(price) > 99999999) return showToast('Укажи корректную цену.');
    closeModal();
    sendAction({ action: 'create_sell', description, price }, 'Создаём карточку сделки…');
  });

  buyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const dealId = $('#deal-code').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!dealId || dealId.length < 4) return showToast('Проверь код сделки.');
    closeModal();
    sendAction({ action: 'join_deal', deal_id: dealId }, 'Проверяем сделку…');
  });

  $$('[data-action]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'my_deals') sendAction({ action: 'my_deals' }, 'Запросили твои сделки…');
    if (action === 'profile') sendAction({ action: 'profile' }, 'Открываем статистику профиля…');
    if (action === 'support') sendAction({ action: 'support' }, 'Открываем поддержку в чате…');
  }));

  $('#rules-button').addEventListener('click', () => showToast('Не передавай коды входа, пароли, seed-фразы и доступ к аккаунту.'));
})();
