// ============================================
// ===== МОНОПОЛІЯ =====
// ============================================
const MONO_COLORS = {
  brown:'#8B4513', lightblue:'#87CEEB', pink:'#FF69B4', orange:'#FFA500',
  red:'#FF3B30', yellow:'#FFD700', green:'#4CD964', blue:'#0070C9'
};

const MONO_CELLS = [
  {type:'corner',  label:'GO\n+200₴', pos:0},
  {type:'prop',    label:'Київ\nСтарий',   color:'brown',     price:60,  rent:4,  pos:1},
  {type:'special', label:'Скарб',  icon:'🏆', pos:2},
  {type:'prop',    label:'Київ\nНовий',    color:'brown',     price:60,  rent:4,  pos:3},
  {type:'tax',     label:'Податок\n-100₴',  icon:'💸', pos:4},
  {type:'station', label:'Вокзал\nПд',      price:200, rent:25, pos:5},
  {type:'prop',    label:'Харків\nСх',      color:'lightblue', price:100, rent:6,  pos:6},
  {type:'special', label:'Шанс',   icon:'❓', pos:7},
  {type:'prop',    label:'Харків\nЗх',      color:'lightblue', price:100, rent:6,  pos:8},
  {type:'prop',    label:'Харків\nЦентр',   color:'lightblue', price:120, rent:8,  pos:9},
  {type:'corner',  label:'В\'ЯЗНИЦЯ', pos:10},
  {type:'prop',    label:'Одеса\nЦентр',    color:'pink',      price:140, rent:10, pos:11},
  {type:'utility', label:'Елект-\nростанція', icon:'⚡', price:150, pos:12},
  {type:'prop',    label:'Одеса\nМорська',  color:'pink',      price:140, rent:10, pos:13},
  {type:'prop',    label:'Одеса\nКурорт',   color:'pink',      price:160, rent:12, pos:14},
  {type:'station', label:'Вокзал\nСх',       price:200, rent:25, pos:15},
  {type:'prop',    label:'Дніпро\nСтарий',  color:'orange',    price:180, rent:14, pos:16},
  {type:'special', label:'Скарб',  icon:'🏆', pos:17},
  {type:'prop',    label:'Дніпро\nЦентр',   color:'orange',    price:180, rent:14, pos:18},
  {type:'prop',    label:'Дніпро\nАтракції', color:'orange',   price:200, rent:16, pos:19},
  {type:'corner',  label:'ПАРК', pos:20},
  {type:'prop',    label:'Запоріжжя',        color:'red',       price:220, rent:18, pos:21},
  {type:'special', label:'Шанс',   icon:'❓', pos:22},
  {type:'prop',    label:'Суми\nЦентр',      color:'red',       price:220, rent:18, pos:23},
  {type:'prop',    label:'Суми\nСупер',      color:'red',       price:240, rent:20, pos:24},
  {type:'station', label:'Вокзал\nЗх',       price:200, rent:25, pos:25},
  {type:'prop',    label:'Полтава\nСтара',   color:'yellow',    price:260, rent:22, pos:26},
  {type:'prop',    label:'Полтава\nНова',    color:'yellow',    price:260, rent:22, pos:27},
  {type:'utility', label:'Водо-\nпостачання', icon:'💧', price:150, pos:28},
  {type:'prop',    label:'Полтава\nМодерн',  color:'yellow',    price:280, rent:24, pos:29},
  {type:'corner',  label:'ЙДИ У\nВ\'ЯЗНИЦЮ', pos:30},
  {type:'prop',    label:'Lviv\nСтаре',      color:'green',     price:300, rent:26, pos:31},
  {type:'prop',    label:'Lviv\nЦентр',      color:'green',     price:300, rent:26, pos:32},
  {type:'special', label:'Скарб',  icon:'🏆', pos:33},
  {type:'prop',    label:'Lviv\nПрем\'єр',   color:'green',     price:320, rent:28, pos:34},
  {type:'station', label:'Вокзал\nПн',       price:200, rent:25, pos:35},
  {type:'special', label:'Шанс',   icon:'❓', pos:36},
  {type:'prop',    label:'Kyiv\nПрайм',      color:'blue',      price:350, rent:35, pos:37},
  {type:'tax',     label:'Розкіш\n-150₴',    icon:'💎', pos:38},
  {type:'prop',    label:'Kyiv\nPrestige',   color:'blue',      price:400, rent:50, pos:39},
];

function cellGridPos(pos) {
  if(pos === 0)  return [10,10];
  if(pos <= 9)   return [10-pos, 10];
  if(pos === 10) return [0, 10];
  if(pos <= 19)  return [0, 10-(pos-10)];
  if(pos === 20) return [0, 0];
  if(pos <= 29)  return [pos-20, 0];
  if(pos === 30) return [10, 0];
  if(pos <= 39)  return [10, pos-30];
  return [0,0];
}

let monoState = null;

function startMonopoly() {
  const bet = parseInt(document.getElementById('monoEntryBet').value) || 500;
  if(bet < 100) return notify('Мінімальна ставка 100₴', 'error');
  if(userData.balance < bet) return notify('Недостатньо коштів', 'error');

  db.ref('users/' + currentUser).update({ balance: SlotDB.inc(-bet) });
  addWager(bet);
  trackQuest('totalGames', 1);
  trackQuest('weekWager', bet);
  if(userData.clanId) trackClanWager(bet);

  monoState = {
    bet, playerMoney:3000, aiMoney:3000,
    playerPos:0, aiPos:0, props:{},
    turn:'player', jailPlayer:0, jailAi:0, gameOver:false
  };

  document.getElementById('monoStartScreen').classList.add('hidden');
  document.getElementById('monoGameScreen').classList.remove('hidden');
  renderMonoBoard();
  updateMonoInfo();
  monoLog('🎩 Гра почалась! Ваш хід.', 'info');
}

function renderMonoBoard() {
  const board = document.getElementById('monoBoard');
  if(!board) return;
  const grid = Array.from({length:11}, () => Array(11).fill(null));
  MONO_CELLS.forEach(cell => { const [c,r] = cellGridPos(cell.pos); grid[r][c] = cell; });

  board.innerHTML = '';
  board.style.display = 'grid';
  board.style.gridTemplateColumns = '1fr repeat(9,1fr) 1fr';
  board.style.gridTemplateRows = '1fr repeat(9,1fr) 1fr';

  for(let r = 0; r < 11; r++) {
    for(let c = 0; c < 11; c++) {
      // Skip center cells — handled by center div
      if(r >= 1 && r <= 9 && c >= 1 && c <= 9) {
        if(r === 1 && c === 1) {
          // Place center spanning element
          const ctr = document.createElement('div');
          ctr.className = 'mono-center';
          ctr.style.gridColumn = '2 / 11';
          ctr.style.gridRow = '2 / 11';
          ctr.innerHTML = '<div style="font-size:16px;letter-spacing:2px;">МОНОПОЛІЯ</div><div style="font-size:36px;margin-top:5px;">🎩</div>';
          board.appendChild(ctr);
        }
        continue;
      }

      const cell = grid[r][c];
      const div = document.createElement('div');

      if(!cell) {
        div.style.cssText = 'background:transparent;border:none;';
        board.appendChild(div);
        continue;
      }

      let stripeClass = '';
      if(cell.pos >= 1 && cell.pos <= 9)   stripeClass = 'prop-top';
      if(cell.pos >= 11 && cell.pos <= 19)  stripeClass = 'prop-right';
      if(cell.pos >= 21 && cell.pos <= 29)  stripeClass = 'prop-bottom';
      if(cell.pos >= 31 && cell.pos <= 39)  stripeClass = 'prop-left';

      let ownerClass = '';
      if(monoState && monoState.props[cell.pos]) ownerClass = 'owned-' + monoState.props[cell.pos];

      div.className = 'mono-cell ' + (cell.type==='corner'?'corner':'') + ' ' + stripeClass + ' ' + ownerClass;
      div.dataset.pos = cell.pos;

      if(cell.color) div.style.borderColor = MONO_COLORS[cell.color]||'var(--fg-3)';

      const cornerIcons = {0:'🏁',10:'⛓️',20:'🌳',30:'👮'};
      if(cell.type === 'corner') {
        div.innerHTML = '<span style="font-size:12px;">' + (cornerIcons[cell.pos]||'') + '</span><span style="font-size:8px;white-space:pre-line;">' + cell.label + '</span>';
      } else if(cell.type === 'prop') {
        div.innerHTML = '<span style="font-size:7px;white-space:pre-line;line-height:1.1;">' + cell.label + '</span><span class="cell-price">' + cell.price + '₴</span>';
      } else if(cell.type === 'station') {
        div.innerHTML = '<span style="font-size:12px;">🚂</span><span style="font-size:7px;white-space:pre-line;">' + cell.label + '</span><span class="cell-price">' + cell.price + '₴</span>';
      } else if(cell.type === 'utility') {
        div.innerHTML = '<span style="font-size:14px;">' + (cell.icon||'') + '</span><span style="font-size:7px;white-space:pre-line;">' + cell.label + '</span>';
      } else if(cell.type === 'special') {
        div.innerHTML = '<span style="font-size:16px;">' + (cell.icon||'?') + '</span>';
      } else if(cell.type === 'tax') {
        div.innerHTML = '<span style="font-size:12px;">' + (cell.icon||'') + '</span><span style="font-size:7px;white-space:pre-line;">' + cell.label + '</span>';
      }

      board.appendChild(div);
    }
  }
  placeMonoPlayers();
}

function placeMonoPlayers() {
  document.querySelectorAll('.mono-player').forEach(e => e.remove());
  if(!monoState) return;
  const wrap = document.getElementById('monoBoardWrap');
  if(!wrap) return;
  const W = wrap.offsetWidth;
  const cellW = W / 11;

  [
    { pos: monoState.playerPos, color:'#4CD964', label:'🧑', offset:0 },
    { pos: monoState.aiPos,     color:'#FF3B30', label:'🤖', offset:6 }
  ].forEach(p => {
    const [col, row] = cellGridPos(p.pos);
    const el = document.createElement('div');
    el.className = 'mono-player';
    el.style.background = p.color;
    el.style.left = (col * cellW + p.offset + 2) + 'px';
    el.style.top  = (row * cellW + 2) + 'px';
    el.title = p.label;
    wrap.appendChild(el);
  });
}

function updateMonoInfo() {
  if(!monoState) return;
  const pm = document.getElementById('monoPlayerMoney');
  const am = document.getElementById('monoAiMoney');
  if(pm) pm.textContent = monoState.playerMoney + '₴';
  if(am) am.textContent = monoState.aiMoney + '₴';
}

const DICE_EMOJI = ['','⚀','⚁','⚂','⚃','⚄','⚅'];
function monoRollDie() { return Math.floor(Math.random()*6)+1; }

function monoRoll() {
  if(!monoState || monoState.gameOver || monoState.turn !== 'player') return;
  const rollBtn = document.getElementById('monoRollBtn');
  if(rollBtn) rollBtn.disabled = true;

  const d1 = monoRollDie(), d2 = monoRollDie();
  const die1 = document.getElementById('die1');
  const die2 = document.getElementById('die2');
  if(die1) { die1.classList.add('rolling'); die1.textContent = DICE_EMOJI[d1]; }
  if(die2) { die2.classList.add('rolling'); die2.textContent = DICE_EMOJI[d2]; }
  setTimeout(() => {
    if(die1) die1.classList.remove('rolling');
    if(die2) die2.classList.remove('rolling');
  }, 500);

  if(monoState.jailPlayer > 0) {
    monoState.jailPlayer--;
    monoLog('⛓️ Ви у в\'язниці. Залишилось: ' + monoState.jailPlayer, 'bad');
    setTimeout(monoAiTurn, 1000); return;
  }

  const steps = d1 + d2;
  monoLog('🎲 Ви кинули ' + d1 + ' + ' + d2 + ' = ' + steps);
  const oldPos = monoState.playerPos;
  monoState.playerPos = (monoState.playerPos + steps) % 40;
  if(monoState.playerPos < oldPos) {
    monoState.playerMoney += 200;
    monoLog('🏁 Ви пройшли GO! +200₴', 'good');
  }
  updateMonoInfo();
  renderMonoBoard();
  setTimeout(monoLandPlayer, 600);
}

function monoLandPlayer() {
  const cell = MONO_CELLS[monoState.playerPos];
  if(!cell) { setTimeout(monoAiTurn, 500); return; }

  const buyBtn = document.getElementById('monoBuyBtn');
  if(buyBtn) buyBtn.disabled = true;

  if(cell.pos === 30) {
    monoState.playerPos = 10; monoState.jailPlayer = 2;
    monoLog('👮 Іди у в\'язницю!', 'bad');
    renderMonoBoard(); setTimeout(monoAiTurn, 1000); return;
  }
  if(cell.type === 'tax') {
    const tax = cell.pos === 4 ? 100 : 150;
    monoState.playerMoney -= tax;
    monoLog('💸 Податок: -' + tax + '₴', 'bad');
    updateMonoInfo();
    if(monoState.playerMoney <= 0) return monoGameOver('ai');
    setTimeout(monoAiTurn, 1000); return;
  }
  if(cell.type === 'special') {
    monoSpecialCard('player');
    setTimeout(monoAiTurn, 1200); return;
  }
  if((cell.type === 'prop' || cell.type === 'station') && cell.price) {
    const owner = monoState.props[cell.pos];
    if(!owner) {
      monoLog('🏠 ' + cell.label.replace('\n',' ') + ' — вільна (' + cell.price + '₴). Купити?', 'info');
      const passBtn = document.getElementById('monoPassBtn');
      if(buyBtn) { buyBtn.disabled = false; buyBtn.onclick = () => monoPlayerBuy(cell); }
      if(passBtn) { passBtn.disabled = false; passBtn.onclick = () => monoPass(); }
      return;
    } else if(owner === 'ai') {
      const rent = cell.rent || 25;
      monoState.playerMoney -= rent; monoState.aiMoney += rent;
      monoLog('🏠 Рента AI: -' + rent + '₴', 'bad');
      updateMonoInfo();
      if(monoState.playerMoney <= 0) return monoGameOver('ai');
    } else {
      monoLog('✅ Ваша власність!', 'good');
    }
  }
  setTimeout(monoAiTurn, 800);
}

function monoPlayerBuy(cell) {
  if(monoState.playerMoney < cell.price) { notify('Недостатньо коштів!', 'error'); setTimeout(monoAiTurn, 500); return; }
  monoState.playerMoney -= cell.price;
  monoState.props[cell.pos] = 'player';
  monoLog('✅ Куплено: ' + cell.label.replace('\n',' ') + ' (-' + cell.price + '₴)', 'good');
  const buyBtn = document.getElementById('monoBuyBtn');
  if(buyBtn) buyBtn.disabled = true;
  renderMonoBoard(); updateMonoInfo();
  setTimeout(monoAiTurn, 800);
}

function monoAiTurn() {
  if(!monoState || monoState.gameOver) return;
  monoState.turn = 'ai';
  setTimeout(() => {
    const d1 = monoRollDie(), d2 = monoRollDie();
    const die1 = document.getElementById('die1');
    const die2 = document.getElementById('die2');
    if(die1) die1.textContent = DICE_EMOJI[d1];
    if(die2) die2.textContent = DICE_EMOJI[d2];
    const steps = d1 + d2;
    monoLog('🤖 AI кидає: ' + d1 + '+' + d2 + '=' + steps);

    if(monoState.jailAi > 0) {
      monoState.jailAi--;
      monoLog('⛓️ AI у в\'язниці. Залишилось: ' + monoState.jailAi);
      monoEndAiTurn(); return;
    }

    const oldPos = monoState.aiPos;
    monoState.aiPos = (monoState.aiPos + steps) % 40;
    if(monoState.aiPos < oldPos) {
      monoState.aiMoney += 200; monoLog('🤖 AI пройшов GO +200₴');
    }
    renderMonoBoard(); updateMonoInfo();
    setTimeout(monoAiAction, 700);
  }, 800);
}

function monoAiAction() {
  if(!monoState || monoState.gameOver) return;
  const cell = MONO_CELLS[monoState.aiPos];
  if(!cell) { monoEndAiTurn(); return; }

  if(cell.pos === 30) {
    monoState.aiPos = 10; monoState.jailAi = 2;
    monoLog('👮 AI у в\'язниці!');
    renderMonoBoard(); monoEndAiTurn(); return;
  }
  if(cell.type === 'tax') {
    const tax = cell.pos === 4 ? 100 : 150;
    monoState.aiMoney -= tax;
    monoLog('💸 AI платить податок: -' + tax + '₴');
    updateMonoInfo();
    if(monoState.aiMoney <= 0) { monoGameOver('player'); return; }
    monoEndAiTurn(); return;
  }
  if(cell.type === 'special') { monoSpecialCard('ai'); monoEndAiTurn(); return; }
  if((cell.type === 'prop' || cell.type === 'station') && cell.price) {
    const owner = monoState.props[cell.pos];
    if(!owner && monoState.aiMoney >= cell.price && Math.random() > 0.25) {
      monoState.aiMoney -= cell.price;
      monoState.props[cell.pos] = 'ai';
      monoLog('🤖 AI купив: ' + cell.label.replace('\n',' '), 'info');
      renderMonoBoard(); updateMonoInfo();
    } else if(owner === 'player') {
      const rent = cell.rent || 25;
      monoState.aiMoney -= rent; monoState.playerMoney += rent;
      monoLog('💰 AI платить ренту: +' + rent + '₴ вам!', 'good');
      updateMonoInfo();
      if(monoState.aiMoney <= 0) { monoGameOver('player'); return; }
    }
  }
  monoEndAiTurn();
}

function monoEndAiTurn() {
  monoState.turn = 'player';
  const rollBtn = document.getElementById('monoRollBtn');
  if(rollBtn) rollBtn.disabled = false;
  monoLog('— Ваш хід —', 'info');
}

function monoSpecialCard(who) {
  const cards = [
    { text:'+100₴ Знахідка!',        dm: 1, da: 0, extra:100 },
    { text:'-75₴ Штраф',             dm:-1, da: 0, extra:75  },
    { text:'+50₴ від банку',         dm: 1, da: 0, extra:50  },
    { text:'+150₴ Дивіденди',        dm: 1, da: 0, extra:150 },
    { text:'-50₴ Ремонт',            dm:-1, da: 0, extra:50  },
    { text:'Вийди з в\'язниці!',     jail:true               },
    { text:'+200₴ Велика удача!',    dm: 1, da: 0, extra:200 },
  ];
  const card = cards[Math.floor(Math.random()*cards.length)];
  if(card.jail) {
    if(who==='player') monoState.jailPlayer=0; else monoState.jailAi=0;
  } else {
    const sign = card.dm;
    if(who==='player') monoState.playerMoney += sign * (card.extra||0);
    else monoState.aiMoney += sign * (card.extra||0);
  }
  monoLog('🃏 ' + (who==='player'?'Ви':'AI') + ': ' + card.text, who==='player'?'good':'info');
  updateMonoInfo(); renderMonoBoard();
  if(monoState.playerMoney <= 0) monoGameOver('ai');
  if(monoState.aiMoney <= 0) monoGameOver('player');
}


function surrenderMonopoly() {
  if(!monoState || monoState.gameOver) return;
  if(confirm('Здатись і програти ставку?')) monoGameOver('ai');
}

function monoGameOver(winner) {
  if(!monoState || monoState.gameOver) return;
  monoState.gameOver = true;
  const rollBtn = document.getElementById('monoRollBtn');
  if(rollBtn) rollBtn.disabled = true;

  const isWin = winner === 'player';
  const prize = Math.floor(monoState.bet * 1.9);
  if(isWin) {
    db.ref('users/' + currentUser + '/balance').set(SlotDB.inc(prize));
    monoLog('🏆 ВИ ПЕРЕМОГЛИ! +' + prize + '₴', 'good');
    addToHistory('Магнат: +' + prize + '₴');
    playSound('win');
    notify('🎩 Перемога в «Магнаті»! +' + prize + '₴', 'success');
  } else {
    monoLog('💀 AI переміг. Гру завершено.', 'bad');
    addToHistory('Магнат: -' + monoState.bet + '₴');
    notify('😔 Комп’ютер переміг у «Магнаті»', 'error');
  }
  setTimeout(() => {
    const ss = document.getElementById('monoStartScreen');
    const gs = document.getElementById('monoGameScreen');
    if(ss) ss.classList.remove('hidden');
    if(gs) gs.classList.add('hidden');
    monoState = null;
  }, 3000);
}

function monoLog(text, cls) {
  const log = document.getElementById('monoLog');
  if(!log) return;
  const item = document.createElement('div');
  item.className = 'mono-log-item ' + (cls||'');
  item.textContent = text;
  log.appendChild(item);
  log.scrollTop = log.scrollHeight;
}


