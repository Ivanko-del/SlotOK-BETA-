// ============================================================
// ===== 18+: КАЗИНО ЛИШЕ ДЛЯ ДОРОСЛИХ =====
// ============================================================
// Списки ігор — shared/age.js. Межу тримає СЕРВЕР (api/play, round, room, live,
// reward відповідають 403 adult_only); тут — щоб гравець до 18 узагалі не
// бачив казино: ховаємо кнопки й картки, switchTab не відкриває вкладку.
// Коли виповниться 18, сервер кладе в токен сесії (SlotAuth.user().adultFrom).

function isAdultPlayer() {
  const u = SlotAuth.user();
  return !!(u && u.adultFrom && u.adultFrom <= SlotDB.now());
}

// false — гру показувати не можна (повідомлення вже показано).
function ageAllows(id) {
  if(!isAdultGame(id) || isAdultPlayer()) return true;
  notify('Ця гра — з 18 років. Для тебе відкриті Дурень, Морський бій, Сапер, шахи та інші ігри на вміння', 'info');
  return false;
}

// Позначає все, що веде в казино, класом adult-only (ховає CSS, коли на <html>
// є data-minor). Викликаємо після входу й на кожне перемикання вкладки: частину
// кнопок малює код.
function applyAgeGate() {
  const minor = !!SlotAuth.user() && !isAdultPlayer();
  document.documentElement.toggleAttribute('data-minor', minor);
  if(!minor) return;
  document.querySelectorAll('[onclick*="openGame("], [onclick*="switchTab("]').forEach(el => {
    const m = /(?:openGame|switchTab)\('([\w-]+)'/.exec(el.getAttribute('onclick'));
    if(m && isAdultGame(m[1])) el.classList.add('adult-only');
  });
  // Кнопки категорій, у яких для цього гравця не лишилось жодної гри.
  document.querySelectorAll('.casino-cat-btn').forEach(btn => {
    const m = /filterCasinoGames\('(\w+)'/.exec(btn.getAttribute('onclick') || '');
    if(m) btn.classList.toggle('adult-only', !document.querySelector(`.casino-game-card[data-cat="${m[1]}"]:not(.adult-only)`));
  });
}

const _ageSwitchTab = switchTab;
switchTab = function (id, el) {
  if(!ageAllows(id)) return;
  const r = _ageSwitchTab.apply(this, arguments);
  try { applyAgeGate(); if(id === 'lobby') applyLobbyFilters(); } catch(e) { console.error('age gate:', e); }
  return r;
};
SlotAuth.onChange(() => applyAgeGate());
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyAgeGate);
else applyAgeGate();
