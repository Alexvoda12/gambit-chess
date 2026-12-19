/* Gambit Chess — game screen, analysis, puzzles, lessons and replay. */
(function (global) {
  'use strict';
  const App = global.App;
  if (!App) return;
  const U = App.U, D = App.D, C = App.C;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = U.escapeHtml;
  const FILES = 'abcdefgh';
  const OPP = { w: 'b', b: 'w' };
  const REASON_RU = {
    checkmate: 'Мат', stalemate: 'Пат', time: 'Время истекло', resign: 'Сдача',
    agreement: 'Ничья по согласию', fifty: 'Правило 50 ходов', threefold: 'Троекратное повторение',
    material: 'Недостаточно материала', draw: 'Ничья', timeout: 'Время истекло'
  };
  const PIECE_RU = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
  const RESULT_REVEAL_MS = 1200;
  const RESULT_REVEAL_FINAL_MS = 2400;
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const MITTENS_WEAK_MOVES = 20;
  const MITTENS_WEAK_RATING = 300;
  const MITTENS_TOP_RATING = 2800;

  function materialScore(fen) {
    const board = String(fen || '').split(' ')[0];
    let score = 0;
    for (const ch of board) {
      const v = VALUE[ch.toLowerCase()] || 0;
      if (!v) continue;
      score += ch === ch.toLowerCase() ? -v : v;
    }
    return score;
  }

  function totalMaterial(fen) {
    const board = String(fen || '').split(' ')[0];
    let total = 0;
    for (const ch of board) total += VALUE[ch.toLowerCase()] || 0;
    return total;
  }

  function candidateScore(info) {
    const raw = Number(info && info.score) || 0;
    if (info && String(info.scoreType || '').toLowerCase() === 'mate') {
      return raw > 0 ? 100000 - raw * 1000 : -100000 - Math.abs(raw) * 1000;
    }
    return raw;
  }

  // Mittens gives away the first 20 moves at a very low rating, then snaps
  // straight into Patricia mode on move 21.
  function mittensProgress(botMoves) {
    return (Number(botMoves) || 0) >= MITTENS_WEAK_MOVES ? 1 : 0;
  }

  function mittensRating(botMoves) {
    return MITTENS_WEAK_RATING
      + (MITTENS_TOP_RATING - MITTENS_WEAK_RATING) * mittensProgress(botMoves);
  }

  // Patricia-style selector: among Stockfish MultiPV candidates prefer checks,
  // attacks on the king and pieces thrown forward (especially sacrifices).
  // Captures that simplify the position are mildly discouraged.
  function chooseMittensMove(game, multipv, intensity) {
    intensity = Math.max(0, Math.min(1, Number(intensity) || 0));
    if (!game || !Array.isArray(multipv) || multipv.length < 2 || intensity <= 0) return null;
    const rootFen = game.fen();
    const side = game.turn();
    const enemy = opp(side);
    const material = materialScore(rootFen);
    const materialBefore = side === 'w' ? material : -material;
    const totalBefore = totalMaterial(rootFen);
    const deficit = Math.max(0, -materialBefore);
    const candidates = [];
    let bestScore = null;
    for (const info of multipv) {
      if (!info || !Array.isArray(info.pv) || !info.pv.length) continue;
      const uci = String(info.pv[0] || '').toLowerCase();
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) continue;
      const score = candidateScore(info);
      if (bestScore == null) bestScore = score;
      candidates.push({ uci, score });
    }
    if (!candidates.length) return null;
    const enemyKing = game.kingSquare(enemy);
    const enemyKingName = enemyKing >= 0 ? C.util.squareName(enemyKing) : '';
    let bestUci = null;
    let bestTotal = -Infinity;
    for (const cand of candidates) {
      let trial;
      try {
        trial = new C.Chess(rootFen);
        if (!trial.move(cand.uci)) continue;
      } catch (e) { continue; }
      const to = cand.uci.slice(2, 4);
      const moved = trial.get(to);
      const movedType = moved ? moved.type : 'p';
      let aggression = 0;
      if (trial.inCheck()) aggression += 60;
      if (moved && moved.color === side && trial.isSquareAttacked(to, enemy)) {
        const defended = trial.isSquareAttacked(to, side);
        aggression += (defended ? 70 : 130) + (VALUE[movedType] || 0) * 28;
      }
      if (movedType !== 'k' && movedType !== 'p' && enemyKingName) {
        const df = Math.abs(FILES.indexOf(to[0]) - FILES.indexOf(enemyKingName[0]));
        const dr = Math.abs(parseInt(to[1], 10) - parseInt(enemyKingName[1], 10));
        const dist = Math.max(df, dr);
        if (dist <= 2) aggression += 50;
        else if (dist <= 3) aggression += 22;
      }
      const totalAfter = totalMaterial(trial.fen());
      if (totalAfter < totalBefore) aggression -= Math.min(60, (totalBefore - totalAfter) * 4);
      aggression *= 1 + Math.min(0.55, deficit * 0.12);
      const evalLoss = Math.max(0, bestScore - cand.score);
      const total = aggression * intensity - evalLoss * 0.35;
      if (total > bestTotal) {
        bestTotal = total;
        bestUci = cand.uci;
      }
    }
    return bestUci;
  }

  function resultRevealDelay(reason) {
    // A mate or stalemate is the one moment the player needs to study the
    // final position: which piece delivered it and why the king has no moves.
    return reason === 'checkmate' || reason === 'stalemate'
      ? RESULT_REVEAL_FINAL_MS
      : RESULT_REVEAL_MS;
  }

  function resultMoveLabel(move) {
    if (!move || move.to == null) return '';
    const piece = PIECE_RU[move.promotion || move.piece];
    const to = typeof move.to === 'string' ? move.to : C.util.squareName(move.to);
    return piece && to ? `${piece} ${to}` : '';
  }

  function statusFinalMove(reason, move) {
    return reason === 'checkmate' || reason === 'stalemate'
      ? resultMoveLabel(move)
      : '';
  }
  const REPORT_CATEGORIES = [
    { id: 'brilliant', label: 'Блестящие', short: '!!', tone: 'brilliant' },
    { id: 'great', label: 'Сильные', short: '!', tone: 'great' },
    { id: 'best', label: 'Лучшие', short: '★', tone: 'best' },
    { id: 'excellent', label: 'Превосходные', short: '👍', tone: 'excellent' },
    { id: 'good', label: 'Хорошие', short: '✓', tone: 'good' },
    { id: 'book', label: 'Теория', short: '📖', tone: 'book' },
    { id: 'inaccuracy', label: 'Неточности', short: '?!', tone: 'inaccuracy' },
    { id: 'mistake', label: 'Ошибки', short: '?', tone: 'mistake' },
    { id: 'miss', label: 'Промахи', short: '✕', tone: 'miss' },
    { id: 'blunder', label: 'Зевки', short: '??', tone: 'blunder' }
  ];

  function opp(c) { return c === 'w' ? 'b' : 'w'; }
  function sqName(idx) { return C.util.squareName(idx); }
  function uciOf(m) {
    return C.util.squareName(m.from) + C.util.squareName(m.to) + (m.promotion ? 'pnbrqk'[(m.promotion & 7) - 1] : '');
  }
  function clockText(ms) {
    if (ms == null) return '∞';
    ms = Math.max(0, ms);
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60), s = total % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }
  function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* Horizontal move strip shared by the live game and the review screen. */
  function stripStartChip(current, act) {
    return `<button type="button" class="move-chip mc-start${current ? ' current' : ''}" data-act="${act}" data-ply="0" aria-label="Начальная позиция" aria-current="${current ? 'true' : 'false'}">${App.icon('skip', 12)}</button>`;
  }

  function stripMoveChip(m, ply, current, act) {
    const num = ply % 2 === 1 ? `<span class="mc-num">${(ply + 1) / 2}.</span>` : '';
    const piece = current && m && m.piece ? `<span class="mc-piece">${U.pieceSVG(m.piece, m.color)}</span>` : '';
    const san = m && m.san ? m.san : '';
    return `<button type="button" class="move-chip${current ? ' current' : ''}" data-act="${act}" data-ply="${ply}" aria-current="${current ? 'true' : 'false'}">${num}${piece}<span class="mc-san">${esc(san)}</span></button>`;
  }

  // Empty flex items on both ends give the first and last move enough room
  // to sit in the middle of the strip, not just at its left/right edge.
  function stripPad() {
    return '<span class="strip-pad" aria-hidden="true"></span>';
  }

  function scrollStripToCurrent(host, instant) {
    if (!host) return;
    // While the user is scrubbing the strip, do not move it under their finger.
    // The strip is re-centered once the scroll settles.
    if (!instant && host._stripUserScroll) return;
    const cur = host.querySelector('.move-chip.current');
    if (!cur) return;
    if (instant) {
      host._stripAutoScroll = false;
      host._stripUserScroll = false;
      if (host._stripAutoTimer) { clearTimeout(host._stripAutoTimer); host._stripAutoTimer = 0; }
    } else {
      host._stripAutoScroll = true;
      host._stripUserScroll = false;
      if (host._stripAutoTimer) clearTimeout(host._stripAutoTimer);
      host._stripAutoTimer = setTimeout(() => {
        host._stripAutoScroll = false;
        host._stripAutoTimer = 0;
      }, 800);
    }
    const hostRect = host.getBoundingClientRect();
    const curRect = cur.getBoundingClientRect();
    const curCenter = curRect.left - hostRect.left + host.scrollLeft + curRect.width / 2;
    const target = Math.max(0, curCenter - host.clientWidth / 2);
    try {
      // Smooth scrolling is a compositor animation that can stutter on a
      // weak phone; the strip still lands on the same chip instantly.
      if (instant || (App.perf && App.perf.low)) host.scrollLeft = target;
      else host.scrollTo({ left: target, behavior: 'smooth' });
    } catch (e) { host.scrollLeft = target; }
  }

  function updateStripArrows(row) {
    if (!row) return;
    const host = row.querySelector('.move-strip');
    if (!host) return;
    const count = host.querySelectorAll('.move-chip').length;
    // The start chip is data-ply="0" and every move chip follows it, so the
    // current ply is also the chip index. This avoids scanning every chip on
    // each scrub step.
    const idx = host.dataset.currentPly == null ? -1 : Number(host.dataset.currentPly);
    const left = row.querySelector('.strip-arrow.left');
    const right = row.querySelector('.strip-arrow.right');
    if (left) left.disabled = idx <= 0;
    if (right) right.disabled = idx < 0 || idx >= count - 1;
    row.classList.toggle('no-scroll', count <= 1);
  }

  // Updates the active chip in place. The strip itself is built once, so
  // scrubbing never destroys the DOM element under the user's finger.
  // Only the old/new active chips are touched instead of walking the whole
  // move list on every selection.
  function updateMoveStripCurrent(host, ply, moveAt) {
    if (!host) return null;
    const row = host.closest('.move-strip-row');
    const prevPly = host.dataset.currentPly;
    const prevChip = prevPly != null && Number(prevPly) !== ply
      ? host.querySelector(`.move-chip[data-ply="${prevPly}"]`) : null;
    const chip = host.querySelector(`.move-chip[data-ply="${ply}"]`);

    if (prevChip) {
      prevChip.classList.remove('current');
      prevChip.setAttribute('aria-current', 'false');
      if (!host._stripUserScroll) {
        const oldPiece = prevChip.querySelector('.mc-piece');
        if (oldPiece) oldPiece.remove();
      }
    }
    if (chip) {
      const wasCurrent = chip.classList.contains('current');
      chip.classList.add('current');
      chip.setAttribute('aria-current', 'true');
      // During a scrub the strip must keep stable widths. The current chip's
      // piece icon is restored when the scroll settles.
      if (!host._stripUserScroll) {
        let piece = chip.querySelector('.mc-piece');
        const m = moveAt ? moveAt(ply) : null;
        if (!m || !m.piece) {
          if (piece) piece.remove();
        } else if (!wasCurrent || !piece) {
          if (!piece) {
            piece = document.createElement('span');
            piece.className = 'mc-piece';
            const san = chip.querySelector('.mc-san');
            chip.insertBefore(piece, san || null);
          }
          piece.innerHTML = U.pieceSVG(m.piece, m.color);
        }
      }
    }
    host.dataset.currentPly = String(ply);
    updateStripArrows(row);
    return row;
  }

  function bindMoveStrip(row) {
    if (!row || row.dataset.stripBound) return;
    const host = row.querySelector('.move-strip');
    if (!host) return;
    row.dataset.stripBound = '1';

    let scrollTimer = 0;
    let liveFrame = 0;
    let pointerDown = false;
    let touchDown = false;
    const isDown = () => pointerDown || touchDown;

    const beginUserScroll = () => {
      host._stripAutoScroll = false;
      if (host._stripAutoTimer) { clearTimeout(host._stripAutoTimer); host._stripAutoTimer = 0; }
      host._stripUserScroll = true;
      // Piece icons change chip widths. Keep them out of the way while the
      // finger is scrubbing so the center chip does not jitter.
      host.querySelectorAll('.move-chip .mc-piece').forEach((el) => el.remove());
    };

    const selectCenterMove = () => {
      if (!host.isConnected) return;
      const chips = Array.from(host.querySelectorAll('.move-chip'));
      if (!chips.length) return;
      const hostRect = host.getBoundingClientRect();
      const center = hostRect.left + hostRect.width / 2;
      let best = null, bestDist = Infinity;
      for (const chip of chips) {
        const r = chip.getBoundingClientRect();
        const dist = Math.abs(r.left + r.width / 2 - center);
        if (dist < bestDist) { bestDist = dist; best = chip; }
      }
      if (!best) return;
      if (best.classList.contains('current')) {
        if (!host._stripUserScroll) scrollStripToCurrent(host);
      } else {
        best.click();
      }
    };

    const scheduleFinish = () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        scrollTimer = 0;
        if (!host.isConnected) { host._stripUserScroll = false; return; }
        // Keep the strip under the finger until it is actually released.
        if (isDown()) return;
        if (host._stripAutoScroll || !host._stripUserScroll) return;
        host._stripUserScroll = false;
        selectCenterMove();
        if (host._stripRefreshCurrent) host._stripRefreshCurrent();
      }, 140);
    };

    const scheduleLiveSelect = () => {
      if (liveFrame) return;
      liveFrame = requestAnimationFrame(() => {
        liveFrame = 0;
        if (!host.isConnected || host._stripAutoScroll || !host._stripUserScroll) return;
        selectCenterMove();
      });
    };

    const markUserScroll = () => {
      beginUserScroll();
      scheduleFinish();
    };

    const cancelAutoScroll = () => {
      host._stripAutoScroll = false;
      if (host._stripAutoTimer) { clearTimeout(host._stripAutoTimer); host._stripAutoTimer = 0; }
    };

    const onPointerDown = () => {
      pointerDown = true;
      cancelAutoScroll();
    };

    const onTouchDown = () => {
      touchDown = true;
      cancelAutoScroll();
    };

    const onPointerRelease = (ev) => {
      const isTouch = !!(ev && ev.type && ev.type.indexOf('touch') === 0);
      if (isTouch) touchDown = false;
      else pointerDown = false;
      if (!isDown() && host._stripUserScroll) scheduleFinish();
    };

    host._markStripUserScroll = markUserScroll;
    host.addEventListener('pointerdown', onPointerDown, { passive: true });
    host.addEventListener('touchstart', onTouchDown, { passive: true });
    host.addEventListener('pointerup', onPointerRelease, { passive: true });
    host.addEventListener('pointercancel', onPointerRelease, { passive: true });
    host.addEventListener('touchend', onPointerRelease, { passive: true });
    host.addEventListener('touchcancel', onPointerRelease, { passive: true });
    host.addEventListener('wheel', markUserScroll, { passive: true });
    host.addEventListener('scroll', () => {
      updateStripArrows(row);
      // Only a user-initiated scroll turns the strip into a scrubber. Auto
      // centering after a move selection must not change the selected move.
      if (host._stripAutoScroll) return;
      if (!host._stripUserScroll) {
        if (!isDown()) return;
        beginUserScroll();
      }
      scheduleLiveSelect();
      scheduleFinish();
    }, { passive: true });

    // Review badges are added after the strip is rendered and make some chips
    // wider. Re-center the current move whenever the strip content changes.
    if (typeof MutationObserver !== 'undefined') {
      let frame = 0;
      const recenter = () => {
        frame = 0;
        scrollStripToCurrent(host);
      };
      const observer = new MutationObserver(() => {
        if (frame) return;
        frame = requestAnimationFrame(recenter);
      });
      observer.observe(host, { childList: true, subtree: true, characterData: true });
      host._stripObserver = observer;
    }
    updateStripArrows(row);
  }

  App.scrollMoveStrip = function (el, dir) {
    const row = el && el.closest ? el.closest('.move-strip-row') : null;
    if (!row) return;
    const host = row.querySelector('.move-strip');
    if (!host) return;
    if (host._markStripUserScroll) host._markStripUserScroll();
    const step = Math.max(90, host.clientWidth * 0.7);
    try { host.scrollBy({ left: dir * step, behavior: 'smooth' }); }
    catch (e) { host.scrollLeft += dir * step; }
  };

  /* =====================================================================
     GAME SCREEN
     ===================================================================== */
  class GameScreen {
    constructor(opts) {
      this.opts = opts || {};
      this.fromRoute = !!this.opts.fromRoute;
      this.mode = this.opts.mode === 'local' ? 'local' : 'bot';
      this.examChapterId = this.opts.examChapterId || null;
      this.examChapter = this.examChapterId ? D.getChapter(this.examChapterId) : null;
      this.isExam = !!(this.opts.exam && this.examChapter && this.examChapter.gate);
      this.examTraining = !!this.opts.training;
      this.examPassed = false;
      const botKey = this.opts.botId || (this.opts.botRating != null ? this.opts.botRating : (App.state.prefs.botId || App.state.prefs.botRating));
      this.bot = this.mode === 'bot'
        ? D.getBot(botKey, this.opts.botRating != null ? this.opts.botRating : App.state.prefs.processorRating)
        : null;
      if (this.bot) {
        const overrides = {};
        if (this.opts.botRating != null) overrides.rating = Number(this.opts.botRating) || this.bot.rating;
        if (this.opts.botName) overrides.name = this.opts.botName;
        if (this.opts.botCountry) overrides.country = this.opts.botCountry;
        if (this.opts.botAvatar != null) {
          const avatar = Number(this.opts.botAvatar);
          if (Number.isInteger(avatar) && avatar >= 0 && avatar < D.AVATARS.length) overrides.avatar = avatar;
        }
        if (Object.keys(overrides).length) this.bot = Object.assign({}, this.bot, overrides);
      }
      this.botId = this.bot ? this.bot.id : null;
      this.playerColor = this.mode === 'bot' ? (this.opts.playerColor || 'w') : 'w';
      this.orientation = this.mode === 'bot' ? this.playerColor : 'w';
      this.tc = D.getTimeControl(this.opts.timeId || App.state.prefs.timeControl);
      this.inc = this.tc.inc || 0;
      this.timeMs = this.tc.minutes ? this.tc.minutes * 60000 : null;
      this.clocks = this.timeMs ? { w: this.timeMs, b: this.timeMs } : null;
      this.game = new C.Chess();
      this.recordId = this.opts.recordId || (this.opts.resume && this.opts.resume.id) || null;
      this.record = null;
      this.branch = this.opts.branch || null;
      this.seedMoves = Array.isArray(this.opts.seedMoves) ? this.opts.seedMoves.slice() : null;
      this.selected = null;
      this.lastMove = null;
      this.viewPly = null;
      this.viewGame = null;
      this.newMoveWhileViewing = false;
      this.hint = null;
      this.arrows = [];
      this.over = false;
      this.thinking = false;
      this.paused = false;
      this.pauseDepth = 0;
      this.token = 0;
      this.botTimer = 0;
      this.botSearch = null;
      this.active = true;
      this.clockStarted = false;
      this.lastTick = performance.now();
      this.lastSaveAt = 0;
      this.lastLowSecond = -1;
      this.startTime = Date.now();
      this.ratingDelta = 0;
      this.oldRating = App.state.stats.rating;
      this.finalText = '';
      this.resultToken = '*';
      this.pendingPromo = null;
      this.hintTimer = null;
      this.hintLoading = false;
      this.hintRequest = 0;
      this.hintWorker = null;
      this.hintWatchdog = null;
      this._hintBtnHtml = '';
      this.crownPotential = 3;
      this.assistUndo = 0;
      this.assistHint = 0;
      this.crownFxQueue = [];
      this.crownFxBusy = false;
      this.crownFxTimers = [];
      this.earnedCrowns = 0;
      this.bestCrowns = 0;
      this.crownsImproved = false;
      this.endReason = '';
      this._saveTimer = 0;
      this.resultTimer = 0;
      this._onVisibility = null;
      this._bgPaused = false;
      this._bgShouldResume = false;

      if (this.opts.resume) {
        try { this.restore(this.opts.resume); }
        catch (e) {
          console.warn('resume failed', e);
          this.active = false;
          throw e;
        }
      } else if (this.seedMoves && this.seedMoves.length) {
        try { this.applySeed(this.seedMoves); }
        catch (e) { console.warn('seed failed', e); this.seedMoves = null; }
      }
      this.record = this.recordId ? App.findGame(this.recordId) : null;
      this.open();
    }

    applySeed(moves) {
      for (const uci of moves) {
        if (!this.game.move(uci)) throw new Error('bad seed move');
      }
      this.lastMove = this.game.history.length ? this.game.history[this.game.history.length - 1] : null;
      this.startTime = Date.now();
    }

    restore(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad save');
      const recordId = typeof data.id === 'string' ? data.id.trim() : '';
      if (!recordId) throw new Error('bad save id');
      const mode = typeof data.mode === 'string' ? data.mode.trim().toLowerCase() : '';
      if (mode !== 'local' && mode !== 'bot') throw new Error('bad save mode');
      const color = typeof data.playerColor === 'string' ? data.playerColor.trim().toLowerCase() : '';
      if (mode === 'bot' && data.playerColor != null && color !== 'w' && color !== 'b') {
        throw new Error('bad save player color');
      }
      const controls = Array.isArray(D.TIME_CONTROLS) ? D.TIME_CONTROLS : [];
      const timeId = typeof data.timeId === 'string' ? data.timeId.trim() : data.timeId;
      if (timeId != null && controls.length && !controls.some((t) => t && t.id === timeId)) {
        throw new Error('bad save time control');
      }
      const moves = Array.isArray(data.moves) ? data.moves : null;
      if (!moves || !moves.length) throw new Error('bad save moves');
      const validMove = typeof App.isValidUciMove === 'function'
        ? App.isValidUciMove
        : (move) => typeof move === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move);
      if (!moves.every(validMove)) throw new Error('bad save move');
      const playerColor = color === 'b' ? 'b' : 'w';
      const botKey = data.botId || data.botRating || data.bot || App.state.prefs.botId || App.state.prefs.botRating;
      let bot = mode === 'bot' ? D.getBot(botKey, data.botRating) : null;
      if (bot) {
        bot = Object.assign({}, bot);
        if (data.botRating != null) bot.rating = Number(data.botRating) || bot.rating;
        if (data.botName) bot.name = data.botName;
        if (data.botCountry) bot.country = data.botCountry;
        if (data.botAvatar != null) {
          const avatar = Number(data.botAvatar);
          if (Number.isInteger(avatar) && avatar >= 0 && avatar < D.AVATARS.length) bot.avatar = avatar;
        }
      }
      const tc = D.getTimeControl(timeId || '5+0');
      const game = new C.Chess();
      for (const uci of moves) {
        if (!game.move(uci)) throw new Error('bad move in save');
      }
      this.recordId = recordId;
      this.mode = mode;
      this.bot = bot;
      this.botId = bot ? bot.id : null;
      this.tc = tc;
      this.inc = tc.inc || 0;
      this.timeMs = tc.minutes ? tc.minutes * 60000 : null;
      this.playerColor = mode === 'bot' ? playerColor : 'w';
      const savedOrientation = data.orientation === 'w' || data.orientation === 'b' ? data.orientation : null;
      this.orientation = savedOrientation
        || (mode === 'bot' ? this.playerColor : (App.state.settings.autoFlipLocal !== false ? game.turn() : 'w'));
      this.game = game;
      const clocks = data.clocks && Number.isFinite(Number(data.clocks.w)) && Number.isFinite(Number(data.clocks.b))
        ? { w: Math.max(0, Number(data.clocks.w)), b: Math.max(0, Number(data.clocks.b)) }
        : (this.timeMs ? { w: this.timeMs, b: this.timeMs } : null);
      this.clocks = clocks;
      this.clockStarted = !!data.clockStarted && !!this.clocks;
      const startedAt = Number(data.startedAt);
      this.startTime = Number.isFinite(startedAt) && startedAt > 0 ? startedAt : Date.now();
      this.lastMove = game.history.length ? game.history[game.history.length - 1] : null;
      this.lastTick = performance.now();
      const crownPotential = Number(data.crownPotential);
      this.crownPotential = Number.isFinite(crownPotential) ? Math.max(1, Math.min(3, Math.round(crownPotential))) : 3;
      this.assistUndo = Math.max(0, Math.round(Number(data.assistUndo) || 0));
      this.assistHint = Math.max(0, Math.round(Number(data.assistHint) || 0));
    }

    isBranch() {
      if (this.branch || this.opts.unrated) return true;
      return App.isBranchGame(this.record);
    }

    isRated() {
      return this.mode === 'bot' && !this.isBranch() && !this.isExam;
    }

    autoFlipLocalEnabled() {
      return this.mode === 'local' && App.state.settings.autoFlipLocal !== false;
    }

    autoFlipSettingChanged() {
      if (!this.autoFlipLocalEnabled() || this.over || this.viewPly != null) return;
      if (this.game.status()) return;
      const turn = this.game.turn();
      if (this.orientation === turn) return;
      this.orientation = turn;
      this.selected = null;
      this.renderAll(false);
      this.saveSaved();
    }

    open() {
      const branch = this.isBranch();
      const exam = this.isExam;
      const finalExam = exam && D.LESSON_CHAPTERS.length
        && D.LESSON_CHAPTERS[D.LESSON_CHAPTERS.length - 1].id === this.examChapterId;
      const title = exam ? 'Экзамен · ' + this.examChapter.title : (branch ? 'Товарищеская партия' : (this.mode === 'local' ? 'Игра вдвоём' : 'Партия с ботом'));
      const botActions = exam ? `
        <button class="ga-btn" data-act="game-flip">${App.icon('refresh', 21)}<span>Повернуть</span></button>
        <button class="ga-btn" data-act="game-draw">${App.icon('handshake', 21)}<span>Ничья</span></button>
        <button class="ga-btn danger" data-act="game-resign">${App.icon('flag', 21)}<span>Сдаться</span></button>` : `
        <button class="ga-btn" data-act="game-undo">${App.icon('undo', 21)}<span>Отмена</span></button>
        <button class="ga-btn" data-act="game-flip">${App.icon('refresh', 21)}<span>Повернуть</span></button>
        <button class="ga-btn" data-act="game-hint">${App.icon('bulb', 21)}<span>Подсказка</span></button>
        <button class="ga-btn" data-act="game-draw">${App.icon('handshake', 21)}<span>Ничья</span></button>
        <button class="ga-btn danger" data-act="game-resign">${App.icon('flag', 21)}<span>Сдаться</span></button>`;
      const localActions = `
        <button class="ga-btn" data-act="game-undo">${App.icon('undo', 21)}<span>Отмена</span></button>
        <button class="ga-btn" data-act="game-flip">${App.icon('refresh', 21)}<span>Повернуть</span></button>
        <button class="ga-btn" data-act="game-draw">${App.icon('handshake', 21)}<span>Ничья</span></button>
        <button class="ga-btn danger" data-act="game-resign">${App.icon('flag', 21)}<span>Сдаться</span></button>`;
      const html = `
        <div class="screen game-screen">
          <div class="screen-head">
            <div class="sh-side"><button class="icon-btn" data-act="game-back" aria-label="Назад">${App.icon('back', 20)}</button></div>
            <div class="sh-title">${title}</div>
            <div class="sh-side right"><button class="icon-btn" data-act="game-menu" aria-label="Меню партии">${App.icon('more', 20)}</button></div>
          </div>
          <div class="screen-body game-body">
            <div class="game-main">
              <div id="topPlayer" class="player-bar"></div>
              <div class="game-board-wrap"><div id="gameBoard"></div></div>
              <div id="bottomPlayer" class="player-bar"></div>
            </div>
            <div class="game-side">
              ${exam ? `<div class="exam-banner"><span class="eb-ico">${App.icon('crown', 18)}</span><span class="eb-body"><b>Экзамен главы «${esc(this.examChapter.title)}»</b><small>Победите ${esc(App.botCase(this.bot, 'acc'))} (${this.bot.rating}). Подсказки и отмена недоступны. Победа ${finalExam ? 'завершит курс' : 'откроет следующую главу'}.</small></span></div>` : ''}
              ${branch ? `<div class="game-unrated-note">${App.icon('info', 13)} Товарищеская партия · без рейтинга</div>` : ''}
              <div id="gameStatus" class="game-status"></div>
              <div id="gameMoveStripRow" class="move-strip-row">
                <button class="strip-arrow left" data-act="move-strip-left" aria-label="Прокрутить ходы влево">${App.icon('chevron', 16)}</button>
                <div id="moveStrip" class="move-strip"></div>
                <button class="strip-arrow right" data-act="move-strip-right" aria-label="Прокрутить ходы вправо">${App.icon('chevron', 16)}</button>
              </div>
              <div class="game-log" id="gameLog">
                <div class="gl-head"><span>Ходы</span><span class="gl-count" id="gameLogCount"></span></div>
                <div class="gl-list" id="gameLogList"></div>
              </div>
              <div class="game-actions">${this.mode === 'local' ? localActions : botActions}</div>
            </div>
          </div>
          <div id="crownFx" class="crown-fx" aria-live="polite"></div>
        </div>`;
      this.screen = App.openScreen(html, {
        onMount: () => this.mount(),
        onBack: () => { this.requestLeave(); },
        onClose: () => this.cleanup()
      });
    }

    mount() {
      if (!this.screen || this.screen.el.dataset.closed) return;
      App.ui.gameScreen = this;
      App.ui.gameOver = null;
      const host = $('#gameBoard', this.screen.el);
      this.board = new App.Board.BoardView(host, {
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive: false
      });
      this.board.setGame(this.game, {
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive: false
      });
      this.renderAll(false);
      const stripRow = $('#gameMoveStripRow', this.screen.el);
      bindMoveStrip(stripRow);
      const stripHost = stripRow && $('#moveStrip', stripRow);
      if (stripHost) stripHost._stripRefreshCurrent = () => this.renderMoves();
      this.lastTick = performance.now();
      if (this.game.history.length && this.clocks) this.clockStarted = !!this.clockStarted;
      if (this.mode === 'bot' && !this.over && this.game.turn() !== this.playerColor) {
        this.maybeBot();
      }
      if (!this.fromRoute && !App._routeApplying && this.recordId && App.routePath) {
        App.routePath(App.gameRoutePath(this.recordId), false);
      }
      this.saveSaved();
      // Warm the audio engine up while the player is already looking at the
      // board, so the first move does not pay for creating the context.
      try { if (App.sound && App.sound.enabled) App.sound.ensure(); } catch (e) {}
      if (!this._onVisibility) {
        this._onVisibility = () => {
          if (document.visibilityState === 'hidden') this.suspendForBackground();
          else this.resumeFromBackground();
        };
        document.addEventListener('visibilitychange', this._onVisibility);
      }
      if (!this._onPageHide) {
        this._onPageHide = () => this.flushSaved();
        if (window.addEventListener) {
          window.addEventListener('pagehide', this._onPageHide);
          window.addEventListener('beforeunload', this._onPageHide);
        }
      }
    }

    cleanup() {
      this.flushSaved();
      if (this._onVisibility) {
        document.removeEventListener('visibilitychange', this._onVisibility);
        this._onVisibility = null;
      }
      if (this._onPageHide) {
        if (window.removeEventListener) {
          window.removeEventListener('pagehide', this._onPageHide);
          window.removeEventListener('beforeunload', this._onPageHide);
        }
        this._onPageHide = null;
      }
      this.active = false;
      this.token++;
      this.clearBotTimer();
      this.cancelBotSearch();
      this.cancelHint();
      if (this.hintTimer) { clearTimeout(this.hintTimer); this.hintTimer = null; }
      if (this.resultTimer) { clearTimeout(this.resultTimer); this.resultTimer = 0; }
      this.crownFxTimers.forEach((t) => clearTimeout(t));
      this.crownFxTimers = [];
      this.crownFxQueue = [];
      this.crownFxBusy = false;
      if (App.ui.gameScreen === this) App.ui.gameScreen = null;
      if (App.ui.gameOver === this) App.ui.gameOver = null;
      App.updateKeepScreen();
    }

    close(immediate) {
      this.active = false;
      this.token++;
      this.clearBotTimer();
      this.cancelBotSearch();
      this.cancelHint();
      if (this.resultTimer) { clearTimeout(this.resultTimer); this.resultTimer = 0; }
      if (this.screen && !this.screen.el.dataset.closed) this.screen.close(immediate);
      if (App.ui.gameScreen === this) App.ui.gameScreen = null;
    }

    botMovesMade() {
      let botMoves = 0;
      for (const m of this.game.history) if (m.color !== this.playerColor) botMoves++;
      return botMoves;
    }

    botRatingNow() {
      if (this.bot && this.bot.isSpecial) {
        return Math.round(mittensRating(this.botMovesMade()));
      }
      return this.bot ? this.bot.rating : 0;
    }

    mittensPatricia() {
      return !!(this.bot && this.bot.isSpecial && mittensProgress(this.botMovesMade()) > 0);
    }

    infoFor(color) {
      if (this.mode === 'bot') {
        if (color === this.playerColor) {
          return {
            name: App.state.profile.name, rating: App.state.stats.rating, flag: App.state.profile.country,
            avatar: App.playerAvatar(), isBot: false
          };
        }
        return {
          name: this.bot.name, rating: this.botRatingNow(), flag: this.bot.country,
          avatar: App.botAvatar(this.bot, this.mittensPatricia()), isBot: true
        };
      }
      if (color === 'w') {
        return { name: App.state.profile.name, rating: null, flag: App.state.profile.country, avatar: App.playerAvatar(), isBot: false, localName: 'Белые' };
      }
      return { name: 'Гость', rating: null, flag: null, avatar: U.avatarSVG(D.AVATARS[5]), isBot: false, localName: 'Чёрные' };
    }

    // Captured pieces come from the move history, not from the pieces left on
    // the board. Counting the board against the starting set breaks on
    // promotion: the pawn disappears (and looked captured) while the new queen
    // exceeded the starting set (and was ignored).
    captureSnapshot(color) {
      const list = [];
      const hist = this.game.history || [];
      for (let i = 0; i < hist.length; i++) {
        const m = hist[i];
        if (m && m.color === color && m.captured) list.push(m.captured);
      }
      return list;
    }

    boardMaterial(color) {
      let sum = 0;
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = this.game.board[f + r * 16];
          if (!p || (p >= 8 ? 'b' : 'w') !== color) continue;
          sum += VALUE['pnbrqk'[(p & 7) - 1]] || 0;
        }
      }
      return sum;
    }

    capturedBy(color) {
      return this.captureSnapshot(color);
    }

    captureInfo(color) {
      const mine = this.captureSnapshot(color);
      // The advantage is the material on the board, so a queen made by a pawn
      // promotion counts for its side and the missing pawn counts against it.
      const adv = this.boardMaterial(color) - this.boardMaterial(opp(color));
      return { caps: mine, adv };
    }

    materialAdvantage(color) {
      return this.captureInfo(color).adv;
    }

    renderPlayer(color, top) {
      const info = this.infoFor(color);
      const active = !this.over && !this.paused && this.game.turn() === color && this.clockStarted;
      const ms = this.clocks ? this.clocks[color] : null;
      const low = ms != null && ms <= 15000;
      const dead = ms != null && ms <= 0;
      const cap = this.captureInfo(color);
      const capHtml = cap.caps.length ? `<span class="pb-captures" data-captures="${color}">${cap.caps.map((t) => `<span class="cap-piece">${U.pieceSVG(t, opp(color))}</span>`).join('')}${cap.adv > 0 ? `<span class="cap-adv">+${cap.adv}</span>` : ''}</span>` : '';
      const sub = this.mode === 'local'
        ? `<span class="pb-sub-text">${info.localName}${this.game.turn() === color && !this.over ? ' · ход' : ''}</span>`
        : `<span class="pb-sub-text">${info.isBot ? 'Бот' : 'Вы'}${info.rating ? ' · ' + info.rating : ''}</span>${info.flag ? App.flag(info.flag, 13) : ''}${capHtml}`;
      return `
        <div class="pb-avatar">${info.avatar}</div>
        <div class="pb-info">
          <div class="pb-name">${esc(info.name)}${info.flag ? App.flag(info.flag, 15) : ''}</div>
          <div class="pb-sub">${sub}</div>
        </div>
        <div class="clock ${active ? 'active' : ''} ${low ? 'low' : ''} ${dead ? 'dead' : ''}" data-clock="${color}">
          ${clockText(ms)}${this.inc ? `<span class="clk-inc">+${this.inc}</span>` : ''}
        </div>`;
    }

    renderPlayers() {
      if (!this.screen) return;
      const topColor = opp(this.orientation);
      const bottomColor = this.orientation;
      const top = $('#topPlayer', this.screen.el);
      const bottom = $('#bottomPlayer', this.screen.el);
      if (!top || !bottom) return;
      top.innerHTML = this.renderPlayer(topColor, true);
      bottom.innerHTML = this.renderPlayer(bottomColor, false);
      top.dataset.capsSig = this.captureSignature(topColor);
      bottom.dataset.capsSig = this.captureSignature(bottomColor);
      this._playersBuilt = true;
      this._playersOrientation = this.orientation;
    }

    captureSignature(color) {
      const cap = this.captureInfo(color);
      return cap.caps.join('') + '|' + cap.adv;
    }

    // Update the player bars in place. Re-creating both bars (including all
    // avatar/captured-piece SVG markup) on every move was a needless cost on
    // slower phones.
    updatePlayers() {
      if (!this.screen) return;
      const topColor = opp(this.orientation);
      const bottomColor = this.orientation;
      const update = (color, isTop) => {
        const bar = isTop ? $('#topPlayer', this.screen.el) : $('#bottomPlayer', this.screen.el);
        if (!bar) return;
        if (this.mode === 'local') {
          const info = this.infoFor(color);
          const sub = bar.querySelector('.pb-sub-text');
          if (sub) sub.textContent = info.localName + (this.game.turn() === color && !this.over ? ' · ход' : '');
          return;
        }
        const cap = this.captureInfo(color);
        const sig = cap.caps.join('') + '|' + cap.adv;
        if (bar.dataset.capsSig === sig) return;
        bar.dataset.capsSig = sig;
        const old = bar.querySelector('.pb-captures');
        if (old) old.remove();
        if (!cap.caps.length) return;
        const html = `<span class="pb-captures" data-captures="${color}">${cap.caps.map((t) => `<span class="cap-piece">${U.pieceSVG(t, opp(color))}</span>`).join('')}${cap.adv > 0 ? `<span class="cap-adv">+${cap.adv}</span>` : ''}</span>`;
        const host = bar.querySelector('.pb-sub');
        if (host) host.insertAdjacentHTML('beforeend', html);
      };
      update(topColor, true);
      update(bottomColor, false);
    }

    updateClocks() {
      if (!this.screen) return;
      $$('[data-clock]', this.screen.el).forEach((el) => {
        const color = el.dataset.clock;
        const ms = this.clocks ? this.clocks[color] : null;
        const active = !this.over && !this.paused && this.game.turn() === color && this.clockStarted;
        const txt = clockText(ms);
        const label = txt + (this.inc ? `<span class="clk-inc">+${this.inc}</span>` : '');
        // The clock ticks 5 times per second, but the text changes only once
        // per second. Avoid re-parsing the markup on every tick.
        if (el._clockLabel !== label) {
          el._clockLabel = label;
          el.innerHTML = label;
        }
        el.classList.toggle('active', active);
        el.classList.toggle('low', ms != null && ms <= 15000 && ms > 0);
        el.classList.toggle('dead', ms != null && ms <= 0);
      });
    }

    renderMoves() {
      const host = this.screen && $('#moveStrip', this.screen.el);
      if (!host) return;
      const h = this.game.history;
      const currentPly = this.viewPly == null ? h.length : this.viewPly;
      const row = this.screen && $('#gameMoveStripRow', this.screen.el);
      if (!h.length) {
        if (host.dataset.historyLen !== '0') {
          host.innerHTML = '<span class="empty-moves">Сделайте первый ход</span>';
          host.dataset.historyLen = '0';
          delete host.dataset.currentPly;
        }
        this.renderLog();
        if (row) updateStripArrows(row);
        return;
      }
      // Rebuild only when a new move appears. Selection changes update the
      // existing chips in place so scrubbing keeps the strip under the finger.
      // If a bot replies while the user is scrubbing history, keep the strip
      // alive and add the new move when the scroll settles.
      const oldLen = Number(host.dataset.historyLen);
      const defer = !!(host._stripUserScroll && this.viewPly != null);
      if (host.dataset.historyLen !== String(h.length) && !defer) {
        if (Number.isFinite(oldLen) && oldLen > 0 && h.length > oldLen && h.length - oldLen <= 2) {
          // Only append the new chip(s). Rebuilding the whole strip on every
          // move got expensive in long games on slower phones.
          const parts = [];
          for (let i = oldLen; i < h.length; i++) {
            parts.push(stripMoveChip(h[i], i + 1, false, 'game-view'));
          }
          const tail = host.lastElementChild;
          if (tail && tail.classList.contains('strip-pad')) tail.insertAdjacentHTML('beforebegin', parts.join(''));
          else host.insertAdjacentHTML('beforeend', parts.join(''));
        } else {
          const parts = [stripPad(), stripStartChip(false, 'game-view')];
          for (let i = 0; i < h.length; i++) {
            parts.push(stripMoveChip(h[i], i + 1, false, 'game-view'));
          }
          parts.push(stripPad());
          host.innerHTML = parts.join('');
          delete host.dataset.currentPly;
        }
        host.dataset.historyLen = String(h.length);
      }
      updateMoveStripCurrent(host, currentPly, (cp) => (cp > 0 ? h[cp - 1] : null));
      host.querySelectorAll('.move-chip.new').forEach((el) => el.classList.remove('new'));
      if (this.viewPly != null && h.length > this.viewPly) {
        const latest = host.querySelector(`.move-chip[data-ply="${h.length}"]`);
        if (latest) latest.classList.add('new');
      }
      scrollStripToCurrent(host);
      this.renderLog();
      if (row) updateStripArrows(row);
    }

    renderLog() {
      const host = this.screen && $('#gameLogList', this.screen.el);
      const count = this.screen && $('#gameLogCount', this.screen.el);
      if (!host) return;
      const h = this.game.history;
      if (count) {
        const moves = Math.ceil(h.length / 2);
        count.textContent = h.length ? `${moves} ${App.pluralMoves(moves)}` : '';
      }
      if (!h.length) {
        if (host.dataset.logLen !== '0') {
          host.innerHTML = '<div class="gl-empty">История ходов появится здесь</div>';
          host.dataset.logLen = '0';
          delete host.dataset.logCurPly;
        }
        return;
      }
      const currentPly = this.viewPly == null ? h.length : this.viewPly;
      const oldLen = Number(host.dataset.logLen);
      const grew = Number.isFinite(oldLen) && oldLen > 0 && h.length > oldLen && h.length - oldLen <= 2;
      if (!grew && oldLen !== h.length) {
        const rows = [];
        for (let n = 0; n < h.length; n += 2) {
          const w = h[n];
          const b = h[n + 1];
          rows.push(`<div class="gl-row"><span class="gl-num">${n / 2 + 1}.</span><span class="gl-san" data-ply="${n}">${esc(w.san)}</span>${b ? `<span class="gl-san" data-ply="${n + 1}">${esc(b.san)}</span>` : '<span></span>'}</div>`);
        }
        host.innerHTML = rows.join('');
        delete host.dataset.logCurPly;
      } else if (grew) {
        // Append the new move(s) instead of re-creating the whole log.
        let n = oldLen;
        if (n % 2 === 1) {
          const lastRow = host.lastElementChild;
          if (lastRow && lastRow.classList.contains('gl-row')) {
            const span = document.createElement('span');
            span.className = 'gl-san';
            span.dataset.ply = String(n);
            span.textContent = h[n].san;
            lastRow.appendChild(span);
          }
          n++;
        }
        for (; n < h.length; n += 2) {
          const row = document.createElement('div');
          row.className = 'gl-row';
          const num = document.createElement('span');
          num.className = 'gl-num';
          num.textContent = (n / 2 + 1) + '.';
          const w = document.createElement('span');
          w.className = 'gl-san';
          w.dataset.ply = String(n);
          w.textContent = h[n].san;
          row.appendChild(num);
          row.appendChild(w);
          if (h[n + 1]) {
            const b = document.createElement('span');
            b.className = 'gl-san';
            b.dataset.ply = String(n + 1);
            b.textContent = h[n + 1].san;
            row.appendChild(b);
          } else {
            row.appendChild(document.createElement('span'));
          }
          host.appendChild(row);
        }
      }
      host.dataset.logLen = String(h.length);

      // Move the highlight between the old and the new ply only.
      const curPly = currentPly - 1;
      const prevCur = host.dataset.logCurPly;
      if (prevCur != null && Number(prevCur) !== curPly) {
        const old = host.querySelector(`.gl-san[data-ply="${prevCur}"]`);
        if (old) old.classList.remove('cur');
      }
      const cur = curPly >= 0 ? host.querySelector(`.gl-san[data-ply="${curPly}"]`) : null;
      if (cur) cur.classList.add('cur');
      host.dataset.logCurPly = String(curPly);

      const shouldScroll = host.dataset.logPly !== String(currentPly) || grew;
      host.dataset.logPly = String(currentPly);
      if (shouldScroll) {
        // A live move always targets the last row. Writing scrollTop directly
        // avoids scrollIntoView's layout walk on every move; history scrubbing
        // still uses the nearest-row behavior.
        if (currentPly >= h.length) {
          try { host.scrollTop = host.scrollHeight; } catch (e) {}
        } else if (cur) {
          try { cur.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        } else {
          try { host.scrollTop = 0; } catch (e) {}
        }
      }
    }

    renderStatus() {
      const host = this.screen && $('#gameStatus', this.screen.el);
      if (!host) return;
      if (this.viewPly != null) {
        const h = this.game.history;
        const ply = this.viewPly;
        const m = ply > 0 ? h[ply - 1] : null;
        const label = ply === 0 ? 'Начальная позиция' : `Просмотр: ${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${m ? m.san : ''}`;
        const note = this.thinking ? ' · соперник думает…' : (this.newMoveWhileViewing ? (this.mode === 'local' ? ' · новый ход' : ' · новый ход соперника') : '');
        host.innerHTML = `<span class="view-dot"></span><span class="view-label">${esc(label)}</span>${note ? `<span class="status-new">${note}</span>` : ''}<button class="mini-link status-live" data-act="game-live">${App.icon('play', 12)} Вернуться</button>`;
        return;
      }
      if (this.over) {
        const finalMove = statusFinalMove(this.endReason, this.lastMove);
        host.innerHTML = `${App.icon(this.resultToken === '1-0' || this.resultToken === '0-1' ? 'trophy' : 'handshake', 15)} ${esc(this.finalText || 'Партия завершена')}${finalMove ? ` · <span class="status-final-move">${esc(finalMove)}</span>` : ''}`;
        return;
      }
      if (this.hintLoading) {
        host.innerHTML = `<span class="thinking"><i></i><i></i><i></i></span> Ищу подсказку…`;
        return;
      }
      if (this.thinking) {
        host.innerHTML = `<span class="thinking"><i></i><i></i><i></i></span> Соперник думает…`;
        return;
      }
      if (this.game.inCheck()) {
        host.innerHTML = `<span class="dot-live" style="background:var(--red);box-shadow:0 0 8px var(--red)"></span> ${this.mode === 'local' ? 'Шах!' : (this.game.turn() === this.playerColor ? 'Вам шах!' : 'Шах сопернику!')}`;
        return;
      }
      if (this.hint) {
        host.innerHTML = `${App.icon('bulb', 14)} Подсказка на доске`;
        return;
      }
      if (this.mode === 'local') {
        host.innerHTML = `<span class="dot-live"></span> Ход ${this.game.turn() === 'w' ? 'белых' : 'чёрных'}`;
      } else if (this.game.turn() === this.playerColor) {
        host.innerHTML = `<span class="dot-live"></span> Ваш ход`;
      } else {
        host.innerHTML = `<span class="dot-live"></span> Ход соперника`;
      }
    }

    legalForSelected() {
      if (!this.selected) return [];
      return this.game.moves({ square: this.selected, verbose: true });
    }

    boardInteractive() {
      if (this.viewPly != null || this.over || this.thinking || this.paused) return false;
      return this.mode === 'local' || this.game.turn() === this.playerColor;
    }

    refreshBoard(animate) {
      if (!this.board || !this.screen) return;
      const viewing = this.viewPly != null;
      const game = viewing ? this.viewGame : this.game;
      if (!game) return;
      const interactive = this.boardInteractive();
      const legal = viewing ? [] : this.legalForSelected();
      const checkSq = game.inCheck() ? sqName(game.kingSquare(game.turn())) : null;
      const lastMove = viewing
        ? (this.viewPly > 0 ? this.game.history[this.viewPly - 1] : null)
        : this.lastMove;
      const opts = {
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive,
        showLegal: viewing ? false : App.state.settings.showLegal,
        selected: viewing ? null : this.selected,
        legal,
        lastMove,
        check: checkSq,
        hint: viewing ? null : this.hint,
        arrows: viewing ? [] : this.arrows,
        // Reuse piece elements on every live update. This is independent of
        // the animation setting: turning animations off must not force a full
        // 32-piece DOM rebuild on each move.
        preservePieces: true,
        animate: !!(animate && !viewing && App.state.settings.animate),
        onSelect: (sq) => {
          if (this.viewPly != null) return;
          this.selected = sq;
          this.board.setSelection(sq, this.legalForSelected());
        },
        onMove: (from, to, target) => {
          if (this.viewPly != null) return;
          this.handleBoardMove(from, to, target);
        }
      };
      if (this.board.game !== game) this.board.setGame(game, opts);
      else this.board.render(opts);
    }

    renderAll(animate) {
      if (!this.screen || this.screen.el.dataset.closed) return;
      if (!this._playersBuilt || this._playersOrientation !== this.orientation) this.renderPlayers();
      else this.updatePlayers();
      this.renderStatus();
      this.refreshBoard(animate);
      this.renderMoves();
      this.updateClocks();
    }

    viewHistory(ply, opts) {
      if (!this.screen) return;
      this.cancelHint();
      const h = this.game.history;
      const n = Math.max(0, Math.min(h.length, Number(ply) || 0));
      if (n === h.length) { this.returnToLive(); return; }
      this.viewPly = n;
      this.viewGame = n === 0 ? new C.Chess() : new C.Chess(h[n - 1].after);
      this.selected = null;
      this.hint = null;
      this.arrows = [];
      this.newMoveWhileViewing = false;
      if (this.hintTimer) { clearTimeout(this.hintTimer); this.hintTimer = null; }
      this.renderMoves();
      this.renderStatus();
      this.refreshBoard(false);
      if (!(opts && opts.silent)) App.haptic(4);
    }

    returnToLive() {
      if (this.viewPly == null) return;
      this.cancelHint();
      this.viewPly = null;
      this.viewGame = null;
      this.newMoveWhileViewing = false;
      this.selected = null;
      if (this.autoFlipLocalEnabled() && !this.over && !this.game.status()) {
        this.orientation = this.game.turn();
      }
      this.renderAll(false);
    }

    handleBoardMove(from, to, target) {
      if (this.viewPly != null) return;
      if (this.over || this.thinking) return;
      if (this.mode === 'bot' && this.game.turn() !== this.playerColor) return;
      if (target && target.promotion) {
        this.openPromotion(from, to);
        return;
      }
      this.makeMove({ from, to });
    }

    openPromotion(from, to) {
      const color = this.game.turn();
      this.pauseLayer();
      this.pendingPromo = { from, to };
      const body = `
        <div style="text-align:center">
          <h3>Превращение пешки</h3>
          <p>Выберите фигуру, в которую превратится пешка.</p>
          <div class="promo-list">
            ${['q', 'r', 'b', 'n'].map((p) => `<button class="promo-btn" data-act="promo-choose" data-piece="${p}">${U.pieceSVG(p, color)}</button>`).join('')}
          </div>
        </div>`;
      const modal = App.showModal({
        body,
        onClose: () => {
          this.pendingPromo = null;
          this.resumeLayer();
        }
      });
      this.promoModal = modal;
    }

    makeMove(input) {
      if (this.over) return null;
      this.cancelHint();
      const mover = this.game.turn();
      // The tick timer may be delayed by the browser. Settle the clock first,
      // and never accept a move (or add increment) after the flag has fallen.
      if (this.settleClock() || this.over) return null;
      const m = this.game.move(input);
      if (!m) { this.refreshBoard(false); return null; }
      this.clockStarted = !!this.clocks;
      if (this.clocks) {
        this.clocks[mover] = Math.max(0, (this.clocks[mover] || 0) + this.inc * 1000);
        this.lastTick = performance.now();
      }
      this.lastMove = m;
      if (this.viewPly != null) this.newMoveWhileViewing = true;
      this.selected = null;
      this.hint = null;
      this.arrows = [];
      if (this.hintTimer) { clearTimeout(this.hintTimer); this.hintTimer = null; }
      // In a shared-device game the next player should see their own side.
      // Skip the turn at the end of the game so the final position stays put.
      if (this.autoFlipLocalEnabled() && this.viewPly == null && !this.game.status()) {
        this.orientation = this.game.turn();
      }
      // Paint the board first so the piece animation starts without waiting
      // for storage, sound or the rest of the side panels.
      this.renderAll(true);
      if (global.GambitPerf && global.GambitPerf.startFrameProbe) {
        global.GambitPerf.startFrameProbe();
      }
      // A human move is activity. Ignore the bot's automatic replies so simply
      // opening a game as Black does not light the flame without the player.
      if (this.mode === 'local' || mover === this.playerColor) {
        setTimeout(() => App.markActivity(), 0);
      }
      if (m.checkmate) this.sound('check');
      else if (m.captured) this.sound('capture');
      else if (m.promotion) this.sound('promote');
      else if (m.flags === 'k' || m.flags === 'q') this.sound('castle');
      else this.sound('move');
      if (m.check && !m.checkmate) this.sound('check');
      App.haptic(m.captured ? 18 : 8);
      this.saveSaved();
      this.checkGameOver();
      if (!this.over && this.mode === 'bot' && this.game.turn() !== this.playerColor) this.maybeBot();
      return m;
    }

    sound(name) {
      if (!App.state.settings.sound) return;
      try { App.sound[name](); } catch (e) {}
    }

    toast(msg, type) {
      App.toast(msg, type);
    }

    checkGameOver() {
      if (this.over) return true;
      if (this.game.isCheckmate()) {
        this.endGame('checkmate', opp(this.game.turn()));
        return true;
      }
      const st = this.game.status();
      if (st) {
        this.endGame(st, null);
        return true;
      }
      return false;
    }

    settleClock() {
      if (!this.clocks || !this.clockStarted || this.over || this.paused) return false;
      const now = performance.now();
      let dt = now - this.lastTick;
      if (dt < 0) dt = 0;
      const side = this.game.turn();
      this.clocks[side] = Math.max(0, this.clocks[side] - dt);
      this.lastTick = now;
      if (this.clocks[side] <= 0) {
        this.updateClocks();
        this.endGame('time', opp(side));
        return true;
      }
      return false;
    }

    tick() {
      if (!this.active || !this.screen || this.screen.el.dataset.closed) return;
      const now = performance.now();
      if (!this.over && this.clocks && this.clockStarted && !this.paused) {
        const side = this.game.turn();
        let dt = now - this.lastTick;
        if (dt < 0) dt = 0;
        this.clocks[side] = Math.max(0, this.clocks[side] - dt);
        this.lastTick = now;
        this.updateClocks();
        if (this.clocks[side] <= 0) {
          this.endGame('time', opp(side));
          return;
        }
        if (this.clocks[side] <= 10000) {
          const sec = Math.ceil(this.clocks[side] / 1000);
          if (sec !== this.lastLowSecond) {
            this.lastLowSecond = sec;
            this.sound('lowTime');
          }
        }
      } else {
        this.lastTick = now;
      }
      if (!this.over && this.game.history.length && this.clocks && this.clockStarted && now - this.lastSaveAt > 5000) {
        this.lastSaveAt = now;
        this.saveSaved();
      }
    }

    pause() {
      if (this.paused) return;
      this.settleClock();
      this.cancelHint();
      // Opening a menu or dialog must cancel a bot reply that was already
      // scheduled. Bumping the token also invalidates a callback that is
      // already queued.
      this.token++;
      this.clearBotTimer();
      this.cancelBotSearch();
      this.thinking = false;
      this.paused = true;
      this.lastTick = performance.now();
      this.updatePlayers();
      this.updateClocks();
      this.renderStatus();
      if (this.board) this.board.setInteractive(false);
    }

    resume() {
      if (!this.paused || this.over) return;
      this.paused = false;
      this.lastTick = performance.now();
      this.updatePlayers();
      this.updateClocks();
      this.renderStatus();
      if (this.board) this.board.setInteractive(this.boardInteractive());
      // The pause cancelled the pending reply, so give the bot exactly one
      // new chance to move if it is still its turn.
      if (this.mode === 'bot' && !this.over && this.game.turn() !== this.playerColor) {
        this.maybeBot();
      }
    }

    // The app has one clock policy: time only runs while the game is in the
    // foreground and not covered by a menu or dialog. Native onPause/onResume
    // call these through window.appPause/appResume, and visibilitychange does
    // the same, so both paths share the same idempotent guard.
    suspendForBackground() {
      if (this._bgPaused) return;
      this._bgPaused = true;
      this._bgShouldResume = !this.paused && !this.over;
      if (this._bgShouldResume) this.pause();
      this.flushSaved();
    }

    resumeFromBackground() {
      if (!this._bgPaused) return;
      this._bgPaused = false;
      const shouldResume = this._bgShouldResume;
      this._bgShouldResume = false;
      if (shouldResume) this.resume();
    }

    clearBotTimer() {
      if (!this.botTimer) return;
      clearTimeout(this.botTimer);
      this.botTimer = 0;
    }

    // A running search lives in a worker; cancelling it is instant, so pause,
    // the end of the game and leaving the screen drop the reply immediately.
    cancelBotSearch() {
      if (!this.botSearch) return;
      const job = this.botSearch;
      this.botSearch = null;
      try { job.cancel(); } catch (e) {}
    }

    // Run a search off the main thread. The UI stays responsive while the
    // engine thinks, which matters on the strongest levels (up to 2.2 s).
    engineJob(fen, rating, opts) {
      if (global.GambitEngine) return global.GambitEngine.search(fen, rating, opts);
      // Tests and exotic environments load features.js without the worker
      // client; keep the old synchronous behaviour there.
      const job = { cancelled: false };
      const promise = new Promise((resolve) => {
        setTimeout(() => {
          if (job.cancelled) return;
          let found = null;
          try { found = new C.Engine().findBestMove(fen, rating, opts); } catch (e) {}
          if (!found || !found.move) { resolve(null); return; }
          const move = found.move;
          const from = C.util.squareName(move.from);
          const to = C.util.squareName(move.to);
          const promotion = move.promotion ? 'pnbrqk'[(move.promotion & 7) - 1] : '';
          resolve({ uci: from + to + promotion, from, to, promotion, score: found.score, depth: found.depth });
        }, 0);
      });
      return { promise, cancel() { job.cancelled = true; } };
    }

    pauseLayer() {
      this.pauseDepth++;
      if (this.pauseDepth === 1) this.pause();
    }

    resumeLayer() {
      if (this.pauseDepth > 0) this.pauseDepth--;
      if (this.pauseDepth === 0) this.resume();
    }

    ask(opts) {
      this.pauseLayer();
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.resumeLayer();
      };
      const o = Object.assign({}, opts);
      o.onClose = release;
      o.onConfirm = () => {
        release();
        if (opts && opts.onConfirm) opts.onConfirm();
      };
      return App.confirm(o);
    }

    maybeBot() {
      if (this.mode !== 'bot' || this.over || this.paused || this.pauseDepth > 0 || this.thinking) return;
      if (!this.active || !this.screen || this.screen.el.dataset.closed) return;
      if (this.game.turn() === this.playerColor) return;
      this.thinking = true;
      if (this.board) this.board.setInteractive(false);
      this.renderStatus();
      const token = ++this.token;
      const fen = this.game.fen();
      const mittens = !!(this.bot && this.bot.isSpecial);
      let rating = this.bot.rating;
      let aggression = 0;
      if (mittens) {
        aggression = mittensProgress(this.botMovesMade());
        rating = Math.round(mittensRating(this.botMovesMade()));
      }
      const level = C.levelForRating ? C.levelForRating(rating) : (C.LEVELS[rating] || C.LEVELS[1200]);
      let clockCap = 0;
      if (this.clocks && this.clockStarted) {
        clockCap = Math.max(120, this.clocks[this.game.turn()] - 180);
      }
      const think = clockCap > 0 ? Math.min(level.time, clockCap) : level.time;
      // Native Stockfish gets Skill Level from engine-client; this is the
      // extra chess.com-style blunder layer for weak bots.
      let blunder = Math.max(0, Math.min(0.25, (level.blunder || 0) * 0.4));
      if (mittens) blunder = aggression > 0 ? 0 : 0.55;
      this.botTimer = setTimeout(() => {
        this.botTimer = 0;
        if (token !== this.token || this.over || !this.active || this.paused || this.pauseDepth > 0) return;
        if (!this.screen || this.screen.el.dataset.closed) return;
        if (this.game.turn() === this.playerColor) {
          this.thinking = false;
          this.renderStatus();
          return;
        }
        if (blunder > 0 && Math.random() < blunder) {
          const legal = this.game.moves();
          this.thinking = false;
          if (legal.length) this.makeMove(legal[Math.floor(Math.random() * legal.length)]);
          else this.renderAll(false);
          return;
        }
        const job = this.engineJob(fen, rating, {
          time: think,
          native: true,
          clockCap,
          multipv: mittens ? 5 : 1
        });
        this.botSearch = job;
        const finish = (result) => {
          if (this.botSearch === job) this.botSearch = null;
          if (token !== this.token || this.over || !this.active || this.paused || this.pauseDepth > 0) return;
          if (!this.screen || this.screen.el.dataset.closed) return;
          this.thinking = false;
          if (!result || !result.uci) {
            // A failed search must not leave the bot's turn hanging.
            if (this.checkGameOver()) return;
            const legal = this.game.moves();
            if (legal.length) this.makeMove(legal[Math.floor(Math.random() * legal.length)]);
            else this.renderAll(false);
            return;
          }
          const chosen = (mittens && aggression > 0 && result.multipv)
            ? chooseMittensMove(this.game, result.multipv, aggression)
            : null;
          this.makeMove(chosen || result.uci);
        };
        // A rejected search (engine error, or a cancelled search) still has to
        // release the board, otherwise the bot's turn never ends.
        job.promise.then(finish, () => finish(null));
      }, 0);
    }

    undo() {
      if (this.isExam) { this.toast('В экзамене отмена недоступна'); return; }
      if (this.viewPly != null) this.returnToLive();
      this.cancelHint();
      if (this.over || this.thinking) { this.toast('Сейчас нельзя отменить ход'); return; }
      if (!this.game.history.length) return;
      if (this.mode === 'local') {
        this.game.undo();
        this.selected = null; this.lastMove = this.game.history[this.game.history.length - 1] || null;
        this.hint = null; this.arrows = [];
        if (this.autoFlipLocalEnabled()) this.orientation = this.game.turn();
        this.renderAll(false); this.saveSaved();
        return;
      }
      let lastHuman = -1;
      this.game.history.forEach((m, i) => { if (m.color === this.playerColor) lastHuman = i; });
      if (lastHuman < 0) { this.toast('Вы ещё не сделали ход'); return; }
      while (this.game.history.length > lastHuman) this.game.undo();
      this.selected = null;
      this.lastMove = this.game.history[this.game.history.length - 1] || null;
      this.hint = null; this.arrows = [];
      this.thinking = false;
      this.renderAll(false);
      this.saveSaved();
      this.spendCrown('undo');
      App.haptic(10);
    }

    hintButton() {
      return this.screen ? $('[data-act="game-hint"]', this.screen.el) : null;
    }

    setHintLoading(on) {
      on = !!on;
      if (this.hintLoading === on) return;
      this.hintLoading = on;
      const btn = this.hintButton();
      if (btn) {
        if (on) {
          if (!this._hintBtnHtml) this._hintBtnHtml = btn.innerHTML;
          btn.disabled = true;
          btn.classList.add('is-loading');
          btn.innerHTML = `<span class="thinking"><i></i><i></i><i></i></span><span>Поиск…</span>`;
        } else {
          btn.disabled = false;
          btn.classList.remove('is-loading');
          if (this._hintBtnHtml) {
            btn.innerHTML = this._hintBtnHtml;
            this._hintBtnHtml = '';
          }
        }
      }
      this.renderStatus();
    }

    cancelHint() {
      this.hintRequest++;
      if (this.hintWatchdog) {
        clearTimeout(this.hintWatchdog);
        this.hintWatchdog = null;
      }
      if (this.hintWorker) {
        try { this.hintWorker.terminate(); } catch (e) {}
        this.hintWorker = null;
      }
      if (this.hintLoading) this.setHintLoading(false);
    }

    finishHintWorker() {
      if (this.hintWatchdog) {
        clearTimeout(this.hintWatchdog);
        this.hintWatchdog = null;
      }
      if (this.hintWorker) {
        try { this.hintWorker.terminate(); } catch (e) {}
        this.hintWorker = null;
      }
      this.setHintLoading(false);
    }

    hintMove() {
      if (this.isExam) { this.toast('В экзамене подсказки недоступны'); return; }
      if (this.viewPly != null) this.returnToLive();
      if (this.over || this.thinking || this.hintLoading) return;
      if (this.mode === 'bot' && this.game.turn() !== this.playerColor) return;
      if (this.hintTimer) { clearTimeout(this.hintTimer); this.hintTimer = null; }
      this.hint = null;
      this.arrows = [];
      this.refreshBoard(false);
      const fen = this.game.fen();
      const id = ++this.hintRequest;
      this.setHintLoading(true);
      let worker;
      try {
        if (typeof Worker === 'undefined') throw new Error('Worker unavailable');
        worker = new Worker('js/engine-worker.js');
      } catch (e) {
        console.warn('hint worker unavailable', e);
        this.setHintLoading(false);
        this.toast('Не удалось запустить поиск подсказки');
        return;
      }
      this.hintWorker = worker;
      this.hintWatchdog = setTimeout(() => {
        if (id !== this.hintRequest) return;
        this.cancelHint();
        this.toast('Не удалось найти подсказку');
      }, 5000);
      worker.onmessage = (event) => {
        if (id !== this.hintRequest) return;
        const data = event.data || {};
        this.finishHintWorker();
        if (!data.ok || !data.from || !data.to) {
          this.toast('Не удалось найти подсказку');
          return;
        }
        if (!this.active || !this.screen || this.over || this.game.fen() !== fen) return;
        this.applyHint(data.from, data.to);
      };
      worker.onerror = (event) => {
        if (id !== this.hintRequest) return;
        console.warn('hint worker error', event && event.message);
        this.finishHintWorker();
        this.toast('Не удалось найти подсказку');
      };
      try {
        worker.postMessage({ type: 'hint', id, fen, rating: 2800, time: 500 });
      } catch (e) {
        console.warn('hint worker post failed', e);
        this.finishHintWorker();
        this.toast('Не удалось найти подсказку');
      }
    }

    applyHint(from, to) {
      this.hint = { from, to };
      this.arrows = [{ from, to, color: App.arrowColor('hint') }];
      this.renderStatus();
      this.refreshBoard(false);
      this.toast('Лучший ход подсвечен');
      this.spendCrown('hint');
      if (this.hintTimer) clearTimeout(this.hintTimer);
      this.hintTimer = setTimeout(() => {
        this.hint = null; this.arrows = []; this.renderStatus(); this.refreshBoard(false);
      }, 5200);
    }

    spendCrown(kind) {
      if (this.mode !== 'bot' || this.over || this.crownPotential <= 1) return;
      const before = this.crownPotential;
      this.crownPotential -= 1;
      if (kind === 'undo') this.assistUndo += 1;
      else if (kind === 'hint') this.assistHint += 1;
      this.saveSaved();
      this.queueCrownFx(before, kind);
    }

    queueCrownFx(count, kind) {
      if (count < 2) return;
      this.crownFxQueue.push({ count, kind });
      if (!this.crownFxBusy) this.runCrownFxQueue();
    }

    runCrownFxQueue() {
      if (this.crownFxBusy) return;
      if (!this.active || !this.screen || !this.crownFxQueue.length) { this.crownFxBusy = false; return; }
      const host = $('#crownFx', this.screen.el);
      if (!host) { this.crownFxQueue = []; this.crownFxBusy = false; return; }
      const job = this.crownFxQueue.shift();
      const total = Math.max(2, Math.min(3, Math.round(job.count)));
      this.crownFxBusy = true;
      const icons = Array.from({ length: total }, (_, i) => `
        <span class="crown-fx-item ${i === total - 1 ? 'falling' : ''}">
          ${App.icon('crown', 40)}
          <svg class="crack" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.4 2.2 10.1 8.1l4 2.5-4.2 4.9 2.4 5.8"/></svg>
        </span>`).join('');
      host.innerHTML = `<div class="crown-fx-card">
        <div class="crown-fx-title">Короны за партию</div>
        <div class="crown-fx-row">${icons}</div>
        <div class="crown-fx-sub">${job.kind === 'undo' ? '−1 за отмену хода' : '−1 за подсказку'}</div>
      </div>`;
      host.classList.add('show');
      const t1 = setTimeout(() => {
        const falling = host.querySelector('.crown-fx-item.falling');
        if (falling) falling.classList.add('breaking');
      }, 380);
      const t2 = setTimeout(() => host.classList.remove('show'), 1740);
      const t3 = setTimeout(() => {
        host.innerHTML = '';
        this.crownFxBusy = false;
        if (this.active && this.crownFxQueue.length) this.runCrownFxQueue();
      }, 2000);
      this.crownFxTimers.push(t1, t2, t3);
    }

    offerDraw() {
      if (this.over) return;
      const local = this.mode === 'local';
      this.ask({
        title: local ? 'Объявить ничью?' : 'Предложить ничью?',
        text: local ? 'Партия завершится вничью по согласию сторон.' : `${this.bot.name} принимает ничью, только если позиция примерно равна.`,
        confirmText: local ? 'Ничья' : 'Предложить',
        icon: 'handshake',
        onConfirm: () => {
          if (local) { this.endGame('agreement', null); return; }
          const evalScore = new C.Engine().evaluate(new C.Chess(this.game.fen()));
          const nearEqual = Math.abs(evalScore) < 90 && this.game.history.length >= 16;
          if (nearEqual) {
            this.endGame('agreement', null);
          } else {
            this.toast(this.bot.name + ' отклоняет ничью');
          }
        }
      });
    }

    resign() {
      if (this.over) return;
      const loser = this.mode === 'local' ? this.game.turn() : this.playerColor;
      this.ask({
        title: 'Сдаться?',
        text: this.mode === 'local' ? `Сдаются ${loser === 'w' ? 'белые' : 'чёрные'}.` : 'Партия будет засчитана как поражение.',
        confirmText: 'Сдаться',
        danger: true,
        icon: 'flag',
        onConfirm: () => { this.endGame('resign', opp(loser)); }
      });
    }

    requestLeave() {
      if (this.over) {
        this.close();
        App.setTab('home');
        return;
      }
      this.ask({
        title: 'Покинуть партию?',
        text: this.game.history.length ? 'Партия сохранится. Вы сможете продолжить её с главного экрана.' : 'Вы ещё не сделали ни одного хода.',
        confirmText: 'Выйти',
        cancelText: 'Продолжить',
        icon: 'back',
        onConfirm: () => {
          this.saveSaved();
          this.pauseDepth = 0;
          this.close();
          App.setTab('home');
        }
      });
    }

    gameMenu() {
      if (this.over) { App.setTab('home'); this.close(); return; }
      this.pauseLayer();
      const sheet = App.showSheet({
        title: 'Партия',
        body: `
          <div class="menu-list" style="margin-top:0">
            <button class="menu-row" data-act="game-share-pgn"><span class="mr-ico">${App.icon('share', 17)}</span><span class="mr-t">Поделиться PGN</span></button>
            <button class="menu-row" data-act="game-copy-pgn"><span class="mr-ico">${App.icon('copy', 17)}</span><span class="mr-t">Скопировать PGN</span></button>
            <button class="menu-row" data-act="game-save-pgn"><span class="mr-ico">${App.icon('download', 17)}</span><span class="mr-t">Сохранить PGN</span></button>
            <button class="menu-row" data-act="open-settings"><span class="mr-ico">${App.icon('gear', 17)}</span><span class="mr-t">Настройки</span></button>
            <button class="menu-row" data-act="game-flip"><span class="mr-ico">${App.icon('refresh', 17)}</span><span class="mr-t">Перевернуть доску</span></button>
            ${this.mode === 'local' ? `<div class="menu-row" style="cursor:default">
              <span class="mr-ico">${App.icon('refresh', 17)}</span><span class="mr-t">Переворачивать после хода</span>
              <button class="toggle ${this.autoFlipLocalEnabled() ? 'on' : ''}" data-act="toggle-setting" data-key="autoFlipLocal" aria-label="Переворачивать доску после каждого хода"></button>
            </div>` : ''}
            <button class="menu-row" data-act="game-leave"><span class="mr-ico" style="color:var(--red)">${App.icon('back', 17)}</span><span class="mr-t" style="color:var(--red)">Покинуть партию</span></button>
          </div>
          <p class="tiny muted" style="text-align:center;margin:14px 0 8px">Часы приостановлены, пока открыто меню</p>`,
        onClose: () => this.resumeLayer()
      });
      this.menuSheet = sheet;
    }

    copyPgn() {
      const pgn = this.buildPgn();
      App.copyTextWithToast(pgn);
    }

    sharePgn() {
      App.shareText(this.buildPgn(), 'Партия в Gambit');
    }

    savePgn() {
      const pgn = this.buildPgn();
      try {
        if (global.GambitNative && GambitNative.savePgn) { GambitNative.savePgn(pgn); return; }
      } catch (e) {}
      App.copyTextWithToast(pgn);
    }

    buildPgn() {
      const u = this.infoFor('w'), b = this.infoFor('b');
      const res = this.resultToken !== '*' ? this.resultToken : (this.game.result() || '*');
      const d = new Date();
      const headers = {
        Event: this.isExam ? 'Экзамен · ' + this.examChapter.title : (this.mode === 'local' ? 'Игра вдвоём' : (this.isBranch() ? 'Товарищеская партия' : 'Партия с ботом')),
        Site: 'Gambit — офлайн',
        Date: d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0'),
        White: u.name, Black: b.name, Result: res
      };
      let pgn = '';
      try { pgn = this.game.pgn(headers); } catch (e) {}
      if (pgn && !pgn.trim().endsWith(res)) pgn = pgn.trim() + ' ' + res;
      return pgn;
    }

    buildRecord(status) {
      const id = this.recordId || (this.record && this.record.id) || App.newGameId();
      this.recordId = id;
      const now = Date.now();
      const bot = this.bot;
      const finished = status === 'finished' || this.over;
      return {
        v: 1,
        id,
        mode: this.mode,
        bot: bot ? bot.rating : null,
        botId: bot ? bot.id : null,
        botRating: bot ? bot.rating : null,
        botName: bot ? bot.name : null,
        botCountry: bot ? bot.country : null,
        botAvatar: bot && Number.isInteger(Number(bot.avatar)) && Number(bot.avatar) >= 0 ? Number(bot.avatar) : null,
        botProcessor: !!(bot && bot.isProcessor),
        playerColor: this.playerColor,
        orientation: this.orientation,
        playerName: App.state.profile.name,
        timeId: this.tc.id,
        clocks: this.clocks ? { w: Math.max(0, Math.round(this.clocks.w)), b: Math.max(0, Math.round(this.clocks.b)) } : null,
        clockStarted: this.clockStarted,
        moves: this.game.history.map((m) => m.uci || uciOf(m)),
        crownPotential: this.crownPotential,
        assistUndo: this.assistUndo,
        assistHint: this.assistHint,
        status: finished ? 'finished' : 'open',
        result: this.resultToken || '*',
        resultText: this.finalText || '',
        reason: this.endReason || '',
        ratingDelta: this.ratingDelta || 0,
        oldRating: this.oldRating || null,
        bestCrowns: this.bestCrowns || 0,
        startedAt: this.startTime,
        finishedAt: finished ? ((this.record && this.record.finishedAt) || now) : ((this.record && this.record.finishedAt) || null),
        sourceId: (this.branch && this.branch.sourceId) || (this.record && this.record.sourceId) || null,
        branchPly: this.branch && this.branch.ply != null ? this.branch.ply : (this.record && this.record.branchPly != null ? this.record.branchPly : null),
        exam: this.isExam,
        examChapterId: this.examChapterId,
        training: this.examTraining,
        unrated: this.isBranch() || this.isExam
      };
    }

    syncRecord(status) {
      this.record = App.saveGameRecord(this.buildRecord(status));
      if (!this.fromRoute && !App._routeApplying && this.recordId && App.routePath) {
        App.routePath(App.gameRoutePath(this.recordId), false);
      }
      return this.record;
    }

    saveSaved() {
      if (this.over || !this.game.history.length) return;
      // Saving the archive writes the whole state to localStorage, which is
      // synchronous. Coalesce those writes and let the move animation finish
      // first, otherwise the drop can hitch on weaker phones.
      if (this._saveTimer) clearTimeout(this._saveTimer);
      // The archive write serializes the whole state. On a weak phone, doing
      // that right after every move steals frames from the piece animation;
      // flushSaved() still writes immediately when the app goes to background.
      const delay = App.perf && App.perf.low ? 900 : 320;
      this._saveTimer = setTimeout(() => {
        this._saveTimer = 0;
        if (this.over || !this.game.history.length) return;
        this.syncRecord('open');
      }, delay);
    }

    flushSaved() {
      if (this._saveTimer) {
        clearTimeout(this._saveTimer);
        this._saveTimer = 0;
      }
      if (this.over || !this.game.history.length) return;
      this.syncRecord('open');
    }

    endGame(reason, winner, opts) {
      if (this.over) return;
      this.cancelHint();
      const recordId = this.recordId || (this.record && this.record.id) || App.newGameId();
      this.recordId = recordId;
      this.over = true;
      this.thinking = false;
      this.token++;
      this.clearBotTimer();
      this.cancelBotSearch();
      this.paused = true;
      this.pendingPromo = null;
      this.selected = null;
      this.hint = null;
      this.arrows = [];
      if (this.hintTimer) { clearTimeout(this.hintTimer); this.hintTimer = null; }
      const draw = winner == null;
      const score = this.mode === 'local' ? (draw ? 0.5 : (winner === 'w' ? 1 : 0)) : (draw ? 0.5 : (winner === this.playerColor ? 1 : 0));
      let title, icon, tone;
      if (this.mode === 'local') {
        title = draw ? 'Ничья' : (winner === 'w' ? 'Победа белых' : 'Победа чёрных');
        icon = draw ? 'handshake' : 'trophy';
        tone = draw ? 'draw' : '';
      } else {
        title = score === 1 ? 'Победа!' : score === 0 ? 'Поражение' : 'Ничья';
        icon = score === 1 ? 'trophy' : score === 0 ? 'flag' : 'handshake';
        tone = score === 1 ? '' : score === 0 ? 'lose' : 'draw';
      }
      this.endReason = reason || '';
      this.finalText = title + (reason ? ' · ' + (REASON_RU[reason] || '') : '');
      this.resultToken = draw ? '1/2-1/2' : (winner === 'w' ? '1-0' : '0-1');
      const rated = this.isRated();
      if (rated) {
        const st = App.state.stats;
        const old = st.rating;
        const expected = 1 / (1 + Math.pow(10, (this.bot.rating - old) / 400));
        let delta = Math.round(24 * (score - expected));
        if (score === 1) delta = Math.max(2, delta);
        else if (score === 0) delta = Math.min(-2, delta);
        else delta = Math.max(-3, Math.min(3, delta));
        st.rating = Math.max(400, old + delta);
        const appliedDelta = st.rating - old;
        st.games = (st.games || 0) + 1;
        if (score === 1) st.wins = (st.wins || 0) + 1;
        else if (score === 0) st.losses = (st.losses || 0) + 1;
        else st.draws = (st.draws || 0) + 1;
        st.history = st.history || [];
        st.history.push({ gameId: recordId, t: Date.now(), rating: st.rating, delta: appliedDelta, res: score === 1 ? 'win' : score === 0 ? 'loss' : 'draw', opp: this.bot.name, oppRating: this.bot.rating });
        if (st.history.length > 120) st.history = st.history.slice(-120);
        this.oldRating = old;
        this.ratingDelta = appliedDelta;
        App.syncRatingSnapshot();
      }
      this.bestCrowns = rated ? App.botCrowns(this.bot.id) : 0;
      this.earnedCrowns = 0;
      this.crownsImproved = false;
      if (rated && reason === 'checkmate' && winner === this.playerColor) {
        const earned = Math.max(1, Math.min(3, this.crownPotential));
        const previous = App.botCrowns(this.bot.id);
        const best = Math.max(previous, earned);
        if (best > previous) {
          App.state.crowns = App.state.crowns || {};
          App.state.crowns[this.bot.id] = best;
          this.crownsImproved = true;
        }
        this.earnedCrowns = earned;
        this.bestCrowns = best;
      }
      App.state.savedGame = null;
      if (this._saveTimer) {
        clearTimeout(this._saveTimer);
        this._saveTimer = 0;
      }
      this.syncRecord('finished');
      if (this.isExam) {
        this.examPassed = score === 1;
        if (this.examPassed) {
          App.passGate(this.examChapterId, {
            gameId: this.recordId,
            result: this.resultToken,
            botRating: this.bot.rating,
            source: 'exam'
          });
        }
      }
      App.state.lastPgn = this.buildPgn();
      App.state.lastGame = { date: Date.now(), mode: this.mode, title: this.finalText, result: this.resultToken, bot: this.bot ? this.bot.rating : null, botId: this.bot ? this.bot.id : null, crowns: this.bestCrowns, unrated: this.isBranch() || this.isExam, recordId: this.recordId };
      App.save();
      this.renderAll(false);
      const status = $('#gameStatus', this.screen.el);
      const finalMove = statusFinalMove(reason, this.lastMove);
      if (status) status.innerHTML = `${App.icon(icon, 15)} ${esc(this.finalText)}${finalMove ? ` · <span class="status-final-move">${esc(finalMove)}</span>` : ''}`;
      if (this.mode === 'local') this.sound(draw ? 'draw' : 'win');
      else this.sound(score === 1 ? 'win' : score === 0 ? 'lose' : 'draw');
      if (!(opts && opts.silent)) {
        if (this.resultTimer) clearTimeout(this.resultTimer);
        this.resultTimer = setTimeout(() => {
          this.resultTimer = 0;
          if (!this.active) return;
          if (this.isExam) this.showExamResult(score, draw, title, icon, tone);
          else this.showGameOver(score, draw, title, icon, tone);
        }, resultRevealDelay(reason));
      }
    }

    reportCount(review, color, cat) {
      if (!review) return '—';
      if (review.mode === 'bot' && color !== review.playerColor) return '—';
      const counts = review.counts && review.counts[color] ? review.counts[color] : {};
      return String(counts[cat] || 0);
    }

    reportAccuracy(review, color) {
      if (!review) return '—';
      if (review.mode === 'bot' && color !== review.playerColor) return '—';
      const acc = review.accuracy && review.accuracy[color];
      return acc == null ? '—' : acc + '%';
    }

    reportCategoryRows(review) {
      const u = this.infoFor('w'), b = this.infoFor('b');
      const oppW = this.mode === 'bot' && this.playerColor !== 'w';
      const oppB = this.mode === 'bot' && this.playerColor !== 'b';
      const head = `<div class="report-count-head">
        <span></span>
        <span class="rch-name${oppW ? ' opp' : ''}">${esc(u.name)}</span>
        <span></span>
        <span class="rch-name${oppB ? ' opp' : ''}">${esc(b.name)}</span>
      </div>`;
      const rows = REPORT_CATEGORIES.map((cat) => {
        const cw = this.reportCount(review, 'w', cat.id);
        const cb = this.reportCount(review, 'b', cat.id);
        return `<div class="report-count-row">
          <span class="rc-label">${esc(cat.label)}</span>
          <span class="rc-count${oppW ? ' opp' : ''}">${esc(cw)}</span>
          <span class="report-cat-icon review-badge ${cat.tone}">${App.reviewIcon(cat.id, cat.short, 14, 'review-glyph')}</span>
          <span class="rc-count${oppB ? ' opp' : ''}">${esc(cb)}</span>
        </div>`;
      }).join('');
      return head + rows + `<button type="button" class="report-count-toggle" data-act="gameover-toggle-counts" aria-label="Свернуть статистику" aria-expanded="true">${App.icon('chevron', 16)}</button>`;
    }

    reportTraining(review, color, kind) {
      if (!review) return null;
      if (review.mode === 'bot' && color !== review.playerColor) return null;
      const counts = review.counts && review.counts[color] ? review.counts[color] : {};
      const acc = review.accuracy && review.accuracy[color];
      if (kind === 'opening') return (counts.book || 0) > 0 ? 'check' : 'star';
      if (kind === 'tactics') return ((counts.mistake || 0) + (counts.miss || 0) + (counts.blunder || 0)) > 0 ? 'star' : 'check';
      return acc != null && acc >= 80 ? 'check' : 'star';
    }

    reportTrainingRows(review) {
      const items = [
        { id: 'opening', label: 'Дебют' },
        { id: 'tactics', label: 'Тактика' },
        { id: 'strategy', label: 'Стратегия' }
      ];
      const icon = (v) => v === 'check' ? App.icon('check', 13) : v === 'star' ? App.icon('star', 13) : '—';
      return items.map((item) => {
        const w = this.reportTraining(review, 'w', item.id);
        const b = this.reportTraining(review, 'b', item.id);
        return `<div class="report-training-row">
          <span class="rt-label">${esc(item.label)}</span>
          <span class="rt-icon ${w || ''}">${icon(w)}</span>
          <span class="rt-icon ${b || ''}">${icon(b)}</span>
        </div>`;
      }).join('');
    }

    reportGraphHTML(review) {
      if (!review || !review.positions || review.positions.length < 2) {
        return `<div class="report-graph-empty">График оценки появится после разбора</div>`;
      }
      const ps = review.positions;
      const total = Math.max(1, ps.length - 1);
      const points = [];
      for (let i = 0; i < ps.length; i++) {
        let ep = ps[i].epWhite;
        if (ps[i].missing || ep == null) {
          let l = i - 1, r = i + 1;
          while (l >= 0 && (ps[l].missing || ps[l].epWhite == null)) l--;
          while (r < ps.length && (ps[r].missing || ps[r].epWhite == null)) r++;
          if (l >= 0 && r < ps.length) ep = ps[l].epWhite + (ps[r].epWhite - ps[l].epWhite) * (i - l) / (r - l);
          else if (l >= 0) ep = ps[l].epWhite;
          else if (r < ps.length) ep = ps[r].epWhite;
          else ep = .5;
        }
        const x = 8 + (i / total) * 304;
        const y = 44 - Math.max(0, Math.min(1, ep)) * 36;
        points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      const area = `8,44 ${points.join(' ')} 312,44`;
      const last = points[points.length - 1].split(',');
      return `<svg viewBox="0 0 320 54" preserveAspectRatio="none" role="img" aria-label="График оценки партии">
        <defs><linearGradient id="reportGraphFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#81b64c" stop-opacity=".26"></stop><stop offset="1" stop-color="#81b64c" stop-opacity="0"></stop></linearGradient></defs>
        <line class="report-grid" x1="8" x2="312" y1="8" y2="8"></line>
        <line class="report-grid report-grid-mid" x1="8" x2="312" y1="26" y2="26"></line>
        <line class="report-grid" x1="8" x2="312" y1="44" y2="44"></line>
        <polygon class="report-area" points="${area}"></polygon>
        <polyline points="${points.join(' ')}"></polyline>
        <circle class="report-graph-dot" cx="${last[0]}" cy="${last[1]}" r="2.4"></circle>
      </svg>`;
    }

    reportCoachText(review, score, draw) {
      if (!review) return 'Тренер разбирает партию…';
      if (this.mode === 'local') {
        return 'Партия завершена. Посмотрим, как сыграли обе стороны, и найдём ключевые моменты.';
      }
      const color = this.playerColor || 'w';
      const counts = (review.counts && review.counts[color]) || {};
      const good = (counts.brilliant || 0) + (counts.great || 0) + (counts.best || 0) + (counts.excellent || 0);
      const bad = (counts.mistake || 0) + (counts.miss || 0) + (counts.blunder || 0);
      if (draw) return 'Боевая ничья. В партии были интересные моменты — давайте разберём их.';
      if (score === 1) {
        return good
          ? 'Отличная партия! Вы нашли сильные ходы и довели её до победы. Посмотрим, что можно улучшить.'
          : 'Победа есть победа! Посмотрим партию и найдём моменты, где можно было сыграть точнее.';
      }
      if (good) return 'Эта партия сложилась не в вашу пользу, но вы нашли несколько сильных ходов. Разберём её!';
      if (bad) return 'Эта партия сложилась не в вашу пользу. Посмотрим, где можно было сыграть точнее, и что стоит потренировать.';
      return 'Эта партия сложилась не в вашу пользу. Давайте посмотрим ключевые моменты.';
    }

    reportPlayerHTML(info, color, review, me) {
      const acc = this.reportAccuracy(review, color);
      const rating = info.rating != null ? String(info.rating) : '';
      const sub = rating ? `${rating}${info.isBot ? ' · бот' : ''}` : (info.isBot ? 'Бот' : 'Без рейтинга');
      return `<div class="report-player${me ? ' me' : ''}">
        <span class="rp-av">${info.avatar}</span>
        <span class="rp-name">${esc(info.name)}</span>
        <span class="rp-sub">${esc(sub)}</span>
        <span class="rp-acc" id="gameOverAcc${color === 'w' ? 'W' : 'B'}" aria-live="polite" aria-label="Точность">${esc(acc)}</span>
      </div>`;
    }

    reportRatingHTML() {
      if (this.mode !== 'bot' || !this.bot || this.isBranch()) {
        return `<div class="report-rating">
          <span class="rr-label">Рейтинг</span>
          <span class="rr-box">—</span>
          <span class="rr-box">—</span>
        </div>
        <div class="report-rating-note">Товарищеская партия · без рейтинга</div>`;
      }
      const delta = this.ratingDelta || 0;
      return `<div class="report-rating">
        <span class="rr-label">Рейтинг</span>
        <span class="rr-box me">${App.state.stats.rating}</span>
        <span class="rr-box">${this.bot.rating}</span>
      </div>
      <div class="report-rating-note">${signed(delta)} · ${this.oldRating} → ${App.state.stats.rating}</div>`;
    }

    applyReportProgress(progress) {
      if (!this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected) return;
      const wrap = this.overModal.panel.querySelector('#gameOverCoachProgress');
      if (!wrap) return;
      if (!progress) {
        wrap.hidden = true;
        wrap.classList.remove('indeterminate');
        return;
      }
      wrap.hidden = false;
      const total = Math.max(1, Number(progress.total) || 1);
      const done = Math.max(0, Math.min(total, Number(progress.done) || 0));
      const pct = progress.benchmarking ? 0 : Math.round(done / total * 100);
      wrap.classList.toggle('indeterminate', !!progress.benchmarking);
      const bar = wrap.querySelector('#gameOverCoachBar');
      if (bar) bar.style.width = pct + '%';
      const pctEl = wrap.querySelector('#gameOverCoachPct');
      if (pctEl) pctEl.textContent = pct + '%';
      const stage = wrap.querySelector('#gameOverCoachStage');
      if (stage) {
        if (progress.benchmarking) stage.textContent = 'Подбор профиля';
        else if (progress.depth) stage.textContent = `Глубина ${progress.depth}${progress.targetDepth && progress.targetDepth > progress.depth ? ' / ' + progress.targetDepth : ''}`;
        else stage.textContent = 'Разбор партии';
      }
    }

    applyReportReview(review, score, draw) {
      if (!this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected) return;
      if (this.reportReviewCancelled) { this.applyReportUnavailable(); return; }
      const current = global.ChessyReview && global.ChessyReview.isCurrentReview;
      if (!review || !current || !current(review, this.record && this.record.moves)) {
        this.applyReportUnavailable();
        return;
      }
      this.reportReviewCancelled = false;
      this.applyReportProgress(null);
      const panel = this.overModal.panel;
      const coach = panel.querySelector('#gameOverCoachText');
      if (coach) coach.textContent = this.reportCoachText(review, score, draw);
      const cancel = panel.querySelector('.report-coach-cancel');
      if (cancel) cancel.hidden = true;
      const accW = panel.querySelector('#gameOverAccW');
      if (accW) accW.textContent = this.reportAccuracy(review, 'w');
      const accB = panel.querySelector('#gameOverAccB');
      if (accB) accB.textContent = this.reportAccuracy(review, 'b');
      const counts = panel.querySelector('#gameOverCounts');
      if (counts) {
        const wasCollapsed = counts.classList.contains('collapsed');
        counts.innerHTML = this.reportCategoryRows(review);
        const btn = counts.querySelector('.report-count-toggle');
        if (wasCollapsed) {
          counts.classList.add('collapsed');
          if (btn) {
            btn.classList.add('collapsed');
            btn.setAttribute('aria-expanded', 'false');
            btn.setAttribute('aria-label', 'Развернуть статистику');
          }
        } else if (btn) {
          btn.setAttribute('aria-expanded', 'true');
          btn.setAttribute('aria-label', 'Свернуть статистику');
        }
      }
      const training = panel.querySelector('#gameOverTraining');
      if (training) training.innerHTML = this.reportTrainingRows(review);
      const graph = panel.querySelector('#gameOverGraph');
      if (graph) graph.innerHTML = this.reportGraphHTML(review);
    }

    applyReportUnavailable() {
      if (!this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected) return;
      this.applyReportProgress(null);
      const panel = this.overModal.panel;
      const coach = panel.querySelector('#gameOverCoachText');
      if (coach) coach.textContent = this.reportReviewCancelled
        ? 'Разбор отменён. Откройте подробный разбор, чтобы запустить его снова.'
        : 'Разбор пока недоступен. Вы можете посмотреть партию по ходам.';
      const cancel = panel.querySelector('.report-coach-cancel');
      if (cancel) cancel.hidden = true;
      const graph = panel.querySelector('#gameOverGraph');
      if (graph) graph.innerHTML = '<div class="report-graph-empty">График оценки недоступен</div>';
    }

    showGameOver(score, draw, title, icon, tone) {
      if (!this.active || this.over === false) return;
      this.reportReviewCancelled = false;
      const u = this.infoFor('w'), b = this.infoFor('b');
      const isMateWin = this.isRated() && this.endReason === 'checkmate' && score === 1;
      const crownNote = isMateWin ? `<div class="result-crowns">
          ${App.crownsHTML(this.earnedCrowns, 'lg')}
          <span><b>${this.crownsImproved ? 'Новый рекорд!' : 'Короны за мат'}</b><small>Лучший результат: ${this.bestCrowns} ${App.crownWord(this.bestCrowns)}</small></span>
        </div>` : '';
      const confettiCount = App.perf && App.perf.low ? 12 : 26;
      const confetti = (!draw && score === 1 && App.state.settings.confetti) ? `<div class="confetti">${Array.from({ length: confettiCount }).map((_, i) => `<i style="left:${Math.random() * 100}%;background:${['#f0b93b', '#81b64c', '#4aa8df', '#e88948', '#b9a9ff'][i % 5]};animation-duration:${1.6 + Math.random() * 1.4}s;animation-delay:${Math.random() * .7}s;transform:rotate(${Math.random() * 360}deg)"></i>`).join('')}</div>` : '';
      const willReview = !!(global.ChessyReview && this.record && Array.isArray(this.record.moves) && this.record.moves.length);
      const initialCoach = willReview ? 'Тренер разбирает партию…' : 'Разбор пока недоступен. Вы можете посмотреть партию по ходам.';
      const meW = this.mode === 'bot' && this.playerColor === 'w';
      const meB = this.mode === 'bot' && this.playerColor === 'b';
      const body = `
        <div class="game-over-card report-card">
          ${confetti}
          <div class="report-head">
            <button class="icon-btn report-icon-btn" data-act="gameover-close" aria-label="К списку">${App.icon('back', 20)}</button>
            <div class="report-title">Отчет о партии</div>
            <button class="icon-btn report-icon-btn" data-act="game-share-pgn" aria-label="Поделиться">${App.icon('share', 18)}</button>
          </div>
          <div class="report-result">
            <span class="report-result-icon ${tone}">${App.icon(icon, 24)}</span>
            <span class="report-result-main"><b>${esc(title)}</b><small>${esc(REASON_RU[this.endReason] || '')}</small></span>
            <span class="report-score">${this.resultToken === '1/2-1/2' ? '½–½' : this.resultToken === '1-0' ? '1–0' : '0–1'}</span>
          </div>
          ${crownNote}
          <div class="report-coach">
            <span class="report-coach-avatar">${U.avatarSVG(D.AVATARS[8])}</span>
            <div class="report-coach-bubble">
              <span id="gameOverCoachText" aria-live="polite">${esc(initialCoach)}</span>
              <div class="report-coach-progress" id="gameOverCoachProgress" hidden>
                <div class="rcp-line"><span id="gameOverCoachStage">Разбор партии</span><b id="gameOverCoachPct">0%</b></div>
                <div class="rcp-track"><i id="gameOverCoachBar"></i></div>
              </div>
              ${willReview ? `<button type="button" class="report-coach-cancel" data-act="gameover-cancel-review">Отменить разбор</button>` : ''}
            </div>
          </div>
          <div class="report-graph" id="gameOverGraph">${this.reportGraphHTML(null)}</div>
          <div class="report-players">
            ${this.reportPlayerHTML(u, 'w', null, meW)}
            <span class="report-vs">vs</span>
            ${this.reportPlayerHTML(b, 'b', null, meB)}
          </div>
          <div class="report-counts" id="gameOverCounts">${this.reportCategoryRows(null)}</div>
          ${this.reportRatingHTML()}
          <div class="report-training" id="gameOverTraining">${this.reportTrainingRows(null)}</div>
          <div class="report-actions">
            <button class="btn btn-secondary" data-act="gameover-rematch">${App.icon('refresh', 16)} Новая партия</button>
            <button class="btn btn-primary" data-act="gameover-analysis">${App.icon('chart', 16)} Смотреть отчет</button>
          </div>
        </div>`;
      App.ui.gameOver = this;
      this.overModal = App.showModal({
        body,
        panelClass: 'report-modal',
        closable: false,
        ariaLabel: 'Отчет о партии',
        onClose: () => {
          if (App.ui.gameOver === this) App.ui.gameOver = null;
          try { if (global.ChessyReview && global.ChessyReview.cancelActive) global.ChessyReview.cancelActive(); } catch (e) {}
        }
      });
      if (willReview) {
        this.applyReportProgress({ benchmarking: true, done: 0, total: 1, depth: 0, targetDepth: 0 });
        try {
          const auto = global.ChessyReview.autoAnalyze(this.record, {
            isCancelled: () => this.reportReviewCancelled
              || !this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected,
            onProgress: (progress) => this.applyReportProgress(progress)
          });
          const apply = (review) => {
            if (!this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected) return;
            if (this.reportReviewCancelled) { this.applyReportUnavailable(); return; }
            if (review) { this.applyReportReview(review, score, draw); return; }
            const store = global.ChessyReview._store;
            const current = global.ChessyReview.isCurrentReview;
            if (store && store.get && current) {
              store.get(this.record.id).then((old) => {
                if (!this.overModal || !this.overModal.panel || !this.overModal.panel.isConnected) return;
                if (old && current(old, this.record.moves)) {
                  if (store.touch) store.touch(this.record.id);
                  this.applyReportReview(old, score, draw);
                } else {
                  this.applyReportUnavailable();
                }
              }).catch(() => this.applyReportUnavailable());
            } else {
              this.applyReportUnavailable();
            }
          };
          if (auto && auto.then) auto.then(apply).catch(() => this.applyReportUnavailable());
          else this.applyReportUnavailable();
        } catch (e) {
          console.warn('game over review', e);
          this.applyReportUnavailable();
        }
      } else {
        this.applyReportUnavailable();
      }
    }

    showExamResult(score, draw, title, icon, tone) {
      if (!this.active || this.over === false) return;
      const gate = this.examChapter.gate;
      const passed = score === 1;
      const chapterIndex = D.LESSON_CHAPTERS.findIndex((chapter) => chapter.id === this.examChapterId);
      const nextChapter = D.LESSON_CHAPTERS[chapterIndex + 1] || null;
      const confettiCount = App.perf && App.perf.low ? 12 : 24;
      const confetti = passed && App.state.settings.confetti
        ? `<div class="confetti">${Array.from({ length: confettiCount }).map((_, i) => `<i style="left:${Math.random() * 100}%;background:${['#f0b93b', '#81b64c', '#4aa8df', '#e88948', '#b9a9ff'][i % 5]};animation-duration:${1.6 + Math.random() * 1.2}s;animation-delay:${Math.random() * .6}s;transform:rotate(${Math.random() * 360}deg)"></i>`).join('')}</div>`
        : '';
      const body = `
        <div class="exam-result-card ${passed ? 'passed' : 'failed'}">
          ${confetti}
          <div class="er-icon">${App.icon(passed ? 'trophy' : 'flag', 34)}</div>
          <div class="er-kicker">Экзамен главы «${esc(this.examChapter.title)}»</div>
          <h2>${passed ? 'Экзамен сдан!' : 'Экзамен не сдан'}</h2>
          <p>${passed
            ? `Вы победили ${esc(App.botCase(this.bot, 'acc'))} (${this.bot.rating}). ${nextChapter ? 'Следующая глава открыта.' : 'Финальная глава курса пройдена.'}`
            : `Чтобы ${nextChapter ? 'открыть следующую главу' : 'завершить курс'}, нужна победа над ${esc(App.botCase(this.bot, 'instr'))} (${this.bot.rating}). Ничья и поражение не засчитываются.`}</p>
          <div class="er-stats">
            <span><b>${this.resultToken === '1/2-1/2' ? '½–½' : this.resultToken === '1-0' ? '1–0' : '0–1'}</b><small>результат</small></span>
            <span><b>${esc(this.bot.name)}</b><small>${this.bot.rating} рейтинг</small></span>
            <span><b>${this.game.history.length}</b><small>полуходов</small></span>
          </div>
          <div class="modal-actions exam-actions">
            ${passed
              ? `<button class="btn btn-primary btn-sm" data-act="exam-next" data-final="${nextChapter ? '' : '1'}">${nextChapter ? 'Следующая глава' : 'К урокам'} ${App.icon('arrowRight', 16)}</button>`
              : `<button class="btn btn-primary btn-sm" data-act="exam-retry" data-chapter="${this.examChapterId}">${App.icon('refresh', 16)} Повторить экзамен</button>`}
            <button class="btn btn-secondary btn-sm" data-act="exam-training" data-chapter="${this.examChapterId}">${App.icon('play', 16)} Тренировочная партия</button>
            <button class="btn btn-ghost btn-sm" data-act="exam-review">${App.icon('chart', 16)} Разбор партии</button>
            ${passed && !nextChapter ? '' : `<button class="btn btn-ghost btn-sm" data-act="exam-lessons">${App.icon('cap', 16)} К урокам</button>`}
          </div>
        </div>`;
      App.ui.gameOver = this;
      this.overModal = App.showModal({
        body,
        panelClass: 'exam-result-modal',
        closable: false,
        backdropClose: false,
        ariaLabel: 'Результат экзамена',
        onClose: () => {
          if (App.ui.gameOver === this) App.ui.gameOver = null;
        }
      });
    }
  }

  App.resultRevealDelay = resultRevealDelay;
  App.resultMoveLabel = resultMoveLabel;
  App.GameScreen = GameScreen;

  App.startGame = function () {
    const s = App.state;
    const selected = App.D.getBot(s.prefs.botId || s.prefs.botRating, s.prefs.processorRating);
    s.prefs.botRating = selected.rating;
    const color = s.prefs.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : s.prefs.color;
    new GameScreen({ mode: 'bot', botId: selected.id, botRating: selected.rating, playerColor: color, timeId: s.prefs.timeControl });
  };

  App.openLocalGame = function () {
    new GameScreen({ mode: 'local', timeId: App.state.prefs.timeControl });
  };

  App.resumeGame = function (id, opts) {
    const record = id ? App.findGame(id) : App.latestUnfinishedGame();
    if (!record) { App.toast('Нет сохранённой партии'); return null; }
    if (record.status === 'finished') { App.openSavedGameView(record.id, opts); return record; }
    try {
      const screen = new GameScreen({ resume: record, recordId: record.id, fromRoute: !!(opts && opts.fromRoute) });
      return screen;
    } catch (e) {
      console.warn(e);
      App.toast('Не удалось загрузить партию', 'red');
      return null;
    }
  };

  App.openGameRoute = function (id, opts) {
    const record = App.findGame(id);
    if (!record) { App.toast('Партия не найдена', 'red'); return null; }
    if (record.status === 'finished') {
      App.openSavedGameView(record.id, { fromRoute: !!(opts && opts.fromRoute) });
      return record;
    }
    return App.resumeGame(record.id, opts);
  };

  App.startClockLoop = function () {
    if (App._clockLoop) return;
    App._clockLoop = setInterval(() => {
      if (App.refreshDay) App.refreshDay();
      const g = App.ui.gameScreen;
      if (g) { try { g.tick(); } catch (e) { console.warn('clock', e); } }
    }, 200);
  };

  /* =====================================================================
     ANALYSIS
     ===================================================================== */
  App.openAnalysis = function (data) {
    const moves = (data && data.moves) || [];
    const record = (data && data.record) || null;
    const branchable = !!(data && data.branchable && record && record.mode === 'bot');
    const branchColor = (data && data.playerColor) || (record && record.playerColor) || 'w';
    const built = global.ChessyReviewCore ? global.ChessyReviewCore.buildPositions(moves) : { positions: [], uciMoves: [] };
    const positions = built.positions;
    const uciMoves = built.uciMoves;
    const total = positions.length - 1;
    const start = Math.min(total, Math.max(0, data.start == null ? total : data.start));
    let ply = start;
    let arrowOn = App.state.settings.analysisBestArrows !== false;
    let threatOn = App.state.settings.analysisThreatArrows !== false;
    let bestArrow = null;
    let bestArrowPly = -1;
    let arrowJob = null;
    let arrowRequest = 0;
    let evalValue = 0;
    let selected = null;
    let board = null;
    let screen = null;
    let controller = null;
    let stripPly = -1;
    let navToken = 0;

    function evalText(whitePov) {
      if (Math.abs(whitePov) > 9000) return '#';
      const p = whitePov / 100;
      return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toFixed(1);
    }

    function moveNo(n) {
      return Math.ceil(n / 2) + (n % 2 ? '.' : '…');
    }

    function updateStripCurrent(host, p) {
      updateMoveStripCurrent(host, p, (cp) => positions[cp] && positions[cp].last);
      scrollStripToCurrent(host);
    }

    function update(opts) {
      if (!screen) return;
      const boardOnly = !!(opts && opts.boardOnly);
      const skipBoard = !!(opts && opts.skipBoard);
      const animateBoard = !!(opts && opts.animate);
      const pos = positions[ply];
      const g = new C.Chess(pos.fen);
      const turn = g.turn();
      const inCheck = g.inCheck();
      const last = pos.last;
      const endStatus = g.status();
      const canBranch = branchable && !endStatus && turn === branchColor;
      const legal = canBranch && selected ? g.moves({ square: selected, verbose: true }) : [];
      if (!canBranch) selected = null;
      const reviewController = global.ChessyReview && global.ChessyReview._current;
      const reviewedMove = reviewController && reviewController.moveAt ? reviewController.moveAt(ply) : null;
      if (!arrowOn || endStatus) {
        bestArrow = null;
        bestArrowPly = -1;
      } else if (reviewController && reviewController.bestMoveAt) {
        const reviewedBest = reviewController.bestMoveAt(ply);
        if (reviewedBest) {
          bestArrow = reviewedBest;
          bestArrowPly = ply;
        } else if (bestArrowPly !== ply) {
          bestArrow = null;
          bestArrowPly = -1;
        }
      } else if (bestArrowPly !== ply) {
        bestArrow = null;
        bestArrowPly = -1;
      }
      const threatArrows = threatOn && !endStatus && global.ChessyAnalysisArrows
        ? global.ChessyAnalysisArrows.threats(g)
        : [];
      const arrows = global.ChessyAnalysisArrows
        ? global.ChessyAnalysisArrows.merge(bestArrow, threatArrows)
        : (bestArrow ? [bestArrow] : []);
      const boardBadge = reviewedMove && reviewedMove.reviewed && reviewedMove.category && last && last.to
        ? { square: last.to, category: reviewedMove.category, short: reviewedMove.categoryShort,
          label: reviewedMove.categoryLabel }
        : null;
      if (!skipBoard) board.setGame(g, {
        orientation: data.orientation || 'w',
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive: canBranch,
        showLegal: App.state.settings.showLegal,
        selected: canBranch ? selected : null,
        legal,
        lastMove: last,
        check: inCheck ? sqName(g.kingSquare(turn)) : null,
        hint: null,
        arrows,
        badge: boardBadge,
        animate: animateBoard,
        animationDuration: 150,
        preservePieces: true,
        onSelect: (sq) => {
          selected = sq;
          board.setSelection(sq, sq ? g.moves({ square: sq, verbose: true }) : []);
        },
        onMove: (from, to, target) => branchMove(from, to, target)
      });
      if (boardOnly) return;
      if (endStatus === 'checkmate') {
        evalValue = turn === 'w' ? -C.MATE : C.MATE;
      } else if (endStatus) {
        evalValue = 0;
      } else {
        const reviewed = global.ChessyReview && global.ChessyReview._current;
        const rp = reviewed && reviewed.evalAt ? reviewed.evalAt(ply) : null;
        if (rp) evalValue = rp.cpWhite || 0;
        else {
          let ev = 0;
          try { ev = new C.Engine().evaluate(g); } catch (e) {}
          evalValue = turn === 'w' ? ev : -ev;
        }
      }
      const clamped = Math.max(-1200, Math.min(1200, evalValue));
      const whiteShare = 1 / (1 + Math.exp(-clamped / 220));
      const bar = $('.eval-bar .eval-white', screen.el);
      if (bar) bar.style.height = Math.round(whiteShare * 100) + '%';
      const evLabel = $('#analysisEval', screen.el);
      if (evLabel) evLabel.innerHTML = `<b>${evalText(evalValue)}</b><span>оценка</span>`;
      const meta = $('#analysisMeta', screen.el);
      if (meta) meta.textContent = ply === 0 ? 'Начальная позиция' : `Ход ${moveNo(ply)} ${positions[ply].san || ''}`;
      $$('[data-ply]', screen.el).forEach((el) => el.classList.toggle('cur', parseInt(el.dataset.ply, 10) === ply));
      const stripHost = $('#analysisMoveStrip', screen.el);
      if (stripHost && !stripHost.dataset.stripBuilt) {
        stripHost.dataset.stripBuilt = '1';
        const parts = [stripPad(), stripStartChip(false, 'analysis-goto')];
        for (let i = 1; i < positions.length; i++) {
          const last = positions[i].last;
          const m = last ? { san: positions[i].san, piece: last.piece, color: last.color } : { san: positions[i].san };
          parts.push(stripMoveChip(m, i, false, 'analysis-goto'));
        }
        parts.push(stripPad());
        stripHost.innerHTML = parts.join('');
      }
      if (stripHost && stripPly !== ply) {
        stripPly = ply;
        updateStripCurrent(stripHost, ply);
      }
      $$('.analysis-move-row button', screen.el).forEach((el) => {
        el.classList.toggle('cur', parseInt(el.dataset.ply, 10) === ply);
      });
      const commentHost = $('#analysisComment', screen.el);
      if (commentHost) {
        const reviewComment = reviewController && reviewController.commentAt ? reviewController.commentAt(ply) : '';
        const coachMove = reviewedMove;
        const coachLabel = $('.coach-label', commentHost);
        const coachBody = $('.coach-body', commentHost);
        const coachBadge = $('#coachBadge', commentHost);
        const coachCancel = $('#coachCancel', commentHost);
        let label = 'ТРЕНЕР';
        let text = ply === 0
          ? 'Листайте ходы, чтобы посмотреть партию.'
          : `Ход ${moveNo(ply)} ${positions[ply].san || ''}. Листайте ходы, чтобы посмотреть партию.`;
        if (reviewComment) {
          text = reviewComment;
        } else if (reviewController && reviewController.running) {
          const p = reviewController.progress || {};
          if (p.benchmarking) {
            label = 'ПОДБОР ПРОФИЛЯ';
            text = 'Тренер подбирает глубину анализа для этого устройства.';
          } else {
            label = p.total ? `АНАЛИЗ ПАРТИИ · ${Math.min(p.done || 0, p.total)}/${p.total}` : 'АНАЛИЗ ПАРТИИ';
            text = p.depth
              ? (p.targetDepth && p.targetDepth > p.depth
                ? `Тренер анализирует варианты: глубина ${p.depth} из ${p.targetDepth}.`
                : `Тренер анализирует варианты на глубине ${p.depth}.`)
              : 'Тренер анализирует варианты, чтобы объяснить последствия хода.';
          }
        } else if (reviewController && reviewController.review && coachMove && !coachMove.reviewed) {
          text = 'В партии против бота разбираются только ваши ходы. Нажмите «Далее», чтобы перейти к следующему отмеченному ходу.';
        } else if (reviewController && reviewController.review && coachMove && coachMove.reviewed && !coachMove.category) {
          text = 'Оценка этого хода недоступна. Остальные разобранные ходы и комментарии сохранены.';
        } else if (last && last.comment) text = last.comment;
        else if (ply === 0) text = data.intro || 'Начальная позиция. Листайте ленту ходов или нажмите «Далее», чтобы перейти к отмеченному ходу.';
        else if (endStatus === 'checkmate') text = `Мат. Партия завершена ходом ${positions[ply].san}.`;
        if (coachBadge) {
          const hasBadge = !!(coachMove && coachMove.reviewed && coachMove.category);
          coachBadge.hidden = !hasBadge;
          coachBadge.className = 'coach-badge' + (hasBadge ? ' ' + coachMove.category : '');
          coachBadge.innerHTML = hasBadge
            ? `<span class="coach-badge-symbol">${App.reviewIcon(coachMove.category, coachMove.categoryShort, 12, 'review-glyph')}</span>`
              + `<span class="coach-badge-label">${esc(coachMove.categoryLabel || '')}</span>`
            : '';
        }
        if (coachCancel) {
          coachCancel.hidden = !(reviewController && reviewController.running);
          coachCancel.onclick = () => { if (reviewController) reviewController.cancel(); };
        }
        if (coachLabel) coachLabel.textContent = label;
        if (coachBody) coachBody.textContent = text;
        else commentHost.textContent = text;
      }
      const branchBtn = $('#analysisBranchBtn', screen.el);
      if (branchBtn) branchBtn.disabled = !!endStatus;
      const nextMarkedBtn = $('#analysisNextKey', screen.el);
      if (nextMarkedBtn) {
        const reviewForNext = global.ChessyReview && global.ChessyReview._current;
        const nextMarked = reviewForNext && !reviewForNext.stale && reviewForNext.nextMarkedPly ? reviewForNext.nextMarkedPly(ply) : null;
        nextMarkedBtn.disabled = nextMarked == null;
        nextMarkedBtn.dataset.ply = nextMarked == null ? '' : String(nextMarked);
        nextMarkedBtn.title = nextMarked == null ? 'Отмеченных ходов больше нет' : 'Следующий отмеченный ход';
      }
      const reviewCursor = global.ChessyReview && global.ChessyReview._current;
      if (reviewCursor && reviewCursor.cursor) reviewCursor.cursor(ply);
      if (reviewCursor && reviewCursor.decorate) reviewCursor.decorate();
    }

    function currentBestFromReview() {
      const reviewed = global.ChessyReview && global.ChessyReview._current;
      return reviewed && reviewed.bestMoveAt ? reviewed.bestMoveAt(ply) : null;
    }

    function cancelArrowJob() {
      arrowRequest++;
      if (!arrowJob) return;
      const job = arrowJob;
      arrowJob = null;
      try { job.cancel(); } catch (e) {}
    }

    function refreshArrow(allowEngine) {
      // Every navigation invalidates the previous suggestion: the search may
      // still be running, and its answer belongs to another position now.
      cancelArrowJob();
      if (!arrowOn) {
        bestArrow = null;
        bestArrowPly = -1;
        return;
      }
      bestArrow = null;
      bestArrowPly = -1;
      const reviewedMove = currentBestFromReview();
      if (reviewedMove) {
        bestArrow = reviewedMove;
        bestArrowPly = ply;
        return;
      }
      if (!allowEngine || !positions[ply]) return;
      const targetPly = ply;
      const fen = positions[ply].fen;
      if (!global.GambitEngine) {
        // Tests and environments without the worker client.
        const res = new C.Engine().findBestMove(fen, 2600, { time: 260 });
        if (res && res.move) {
          bestArrow = { from: sqName(res.move.from), to: sqName(res.move.to), color: App.arrowColor('best') };
          bestArrowPly = targetPly;
        }
        return;
      }
      const req = arrowRequest;
      const job = global.GambitEngine.search(fen, 2600, { time: 260 });
      arrowJob = job;
      job.promise.then((res) => {
        if (arrowJob === job) arrowJob = null;
        if (req !== arrowRequest || !screen || screen.el.dataset.closed) return;
        if (targetPly !== ply || !res || !res.from) return;
        const rc = global.ChessyReview && global.ChessyReview._current;
        if (rc && rc.running) return;
        bestArrow = { from: res.from, to: res.to, color: App.arrowColor('best') };
        bestArrowPly = targetPly;
        update({ boardOnly: true });
      }).catch(() => {});
    }

    function syncArrowSettings() {
      arrowOn = App.state.settings.analysisBestArrows !== false;
      threatOn = App.state.settings.analysisThreatArrows !== false;
      if (arrowOn) {
        const rc = global.ChessyReview && global.ChessyReview._current;
        refreshArrow(!(rc && rc.running));
      } else {
        cancelArrowJob();
        bestArrow = null;
        bestArrowPly = -1;
      }
      update();
    }

    function goTo(n, opts) {
      const target = Math.max(0, Math.min(total, n));
      if (target === ply) return;
      const token = ++navToken;
      const animate = !!(opts && opts.animate) && !!board;
      // Review navigation animates instead of teleporting. Short jumps (the
      // move strip scrub, the next/prev arrows) walk ply by ply; longer jumps
      // still tween the pieces straight to the target so nothing snaps.
      const canStep = animate && Math.abs(target - ply) <= 4;
      if (canStep) {
        const dir = target > ply ? 1 : -1;
        const steps = [];
        for (let p = ply + dir; ; p += dir) { steps.push(p); if (p === target) break; }
        const step = (i) => {
          if (token !== navToken || !screen || screen.el.dataset.closed) return;
          ply = steps[i];
          selected = null;
          if (arrowOn) {
            bestArrow = null;
            bestArrowPly = -1;
          }
          update({ animate: true, boardOnly: true });
          if (i + 1 < steps.length) {
            setTimeout(() => step(i + 1), 150);
          } else {
            const rc = global.ChessyReview && global.ChessyReview._current;
            refreshArrow(!(rc && rc.running));
            update({ skipBoard: true });
          }
        };
        step(0);
        return;
      }
      ply = target;
      selected = null;
      const rc = global.ChessyReview && global.ChessyReview._current;
      refreshArrow(!(rc && rc.running));
      update(animate ? { animate: true } : undefined);
    }

    function startBranch(seedMoves) {
      if (!record || record.mode !== 'bot') return;
      const seed = (seedMoves || []).slice();
      const opts = {
        mode: 'bot',
        botId: record.botId || record.bot || record.botRating,
        botRating: record.botRating != null ? record.botRating : record.bot,
        botName: record.botName || undefined,
        botCountry: record.botCountry || undefined,
        botAvatar: record.botAvatar != null ? record.botAvatar : undefined,
        playerColor: record.playerColor || branchColor,
        timeId: record.timeId || App.state.prefs.timeControl,
        seedMoves: seed,
        branch: { sourceId: record.id, ply: seed.length },
        unrated: true
      };
      if (screen) screen.close();
      new GameScreen(opts);
    }

    function doBranch(from, to, promotion) {
      const pos = positions[ply];
      if (!pos) return;
      const g = new C.Chess(pos.fen);
      const input = { from, to };
      if (promotion) input.promotion = promotion;
      const m = g.move(input);
      if (!m) return;
      const seed = uciMoves.slice(0, ply).concat([m.uci || uciOf(m)]);
      startBranch(seed);
    }

    function askPromotion(color, cb) {
      const modal = App.showModal({
        body: `<div style="text-align:center">
          <h3>Превращение пешки</h3>
          <p>Выберите фигуру для новой партии.</p>
          <div class="promo-list">
            ${['q', 'r', 'b', 'n'].map((p) => `<button class="promo-btn" data-promo="${p}">${U.pieceSVG(p, color)}</button>`).join('')}
          </div>
        </div>`,
        onMount: (panel, handle) => {
          panel.querySelectorAll('[data-promo]').forEach((btn) => {
            btn.addEventListener('click', () => {
              handle.close();
              cb(btn.dataset.promo);
            }, { once: true });
          });
        }
      });
      return modal;
    }

    function branchMove(from, to, target) {
      if (!branchable) return;
      const pos = positions[ply];
      if (!pos) return;
      if (target && target.promotion) {
        askPromotion(new C.Chess(pos.fen).turn(), (piece) => doBranch(from, to, piece));
        return;
      }
      doBranch(from, to, null);
    }

    function branchHere() {
      if (!branchable) return;
      const pos = positions[ply];
      if (!pos || new C.Chess(pos.fen).status()) return;
      startBranch(uciMoves.slice(0, ply));
    }

    function resumeHere() {
      if (!record || record.status === 'finished') return;
      if (screen) screen.close();
      App.resumeGame(record.id);
    }

    const moveRowList = [];
    for (let n = 1; n <= total; n += 2) {
      const w = positions[n];
      const b = positions[n + 1];
      moveRowList.push(`<div class="analysis-move-row">
        <span class="am-num">${(n + 1) / 2}.</span>
        <button data-act="analysis-goto" data-ply="${n}" class="${n === ply ? 'cur' : ''}">${esc(w.san)}</button>
        ${b ? `<button data-act="analysis-goto" data-ply="${n + 1}" class="${n + 1 === ply ? 'cur' : ''}">${esc(b.san)}</button>` : '<span></span>'}
      </div>`);
    }
    const moveRows = moveRowList.join('');

    const html = `
      <div class="screen analysis-screen">
        <div class="screen-head">
          <div class="sh-side"><button class="icon-btn" data-act="analysis-back">${App.icon('back', 20)}</button></div>
          <div class="sh-title">${esc(data.title || 'Разбор партии')}</div>
          <div class="sh-side right">
            ${record && record.status !== 'finished' ? `<button class="icon-btn" data-act="analysis-resume" aria-label="Продолжить партию">${App.icon('play', 18)}</button>` : ''}
          </div>
        </div>
         <div class="screen-body analysis-body">
          <div class="analysis-main">
            <div class="game-board-wrap">
              <div class="eval-bar"><div class="eval-white" style="height:50%"></div></div>
              <div id="analysisBoard"></div>
            </div>
          </div>
          <div class="analysis-side">
            <div class="analysis-head">
              <span class="analysis-eval" id="analysisEval"><b>+0.0</b><span>оценка</span></span>
              <span class="spacer"></span>
              <span class="muted tiny" id="analysisMeta">Начальная позиция</span>
            </div>
            ${data.subtitle ? `<div class="analysis-subtitle">${esc(data.subtitle)}</div>` : ''}
            <div class="viewer-comment" id="analysisComment">
              <span class="coach-avatar">${U.avatarSVG(D.AVATARS[8])}</span>
              <div class="coach-message">
                <div class="coach-head"><span class="coach-label">ТРЕНЕР</span><span class="coach-badge" id="coachBadge" hidden></span><button class="coach-cancel" id="coachCancel" type="button" hidden>Отмена</button></div>
                <div class="coach-body">Выберите ход, чтобы увидеть разбор позиции.</div>
              </div>
            </div>
            <div class="analysis-nav">
              <div class="move-strip-row analysis-strip-row" id="analysisMoveStripRow">
                <button class="strip-arrow left" data-act="move-strip-left" aria-label="Прокрутить ходы влево">${App.icon('chevron', 16)}</button>
                <div id="analysisMoveStrip" class="move-strip"></div>
                <button class="strip-arrow right" data-act="move-strip-right" aria-label="Прокрутить ходы вправо">${App.icon('chevron', 16)}</button>
              </div>
              <div class="analysis-controls">
                <button class="btn btn-primary btn-sm" id="analysisNextKey" data-act="analysis-next-key">${App.icon('chevron', 16)} Далее</button>
              </div>
            </div>
            <div id="reviewSummary"></div>
            <div id="reviewGraph"></div>
            ${branchable ? `<div class="analysis-branch-row"><button class="mini-link analysis-branch-btn" id="analysisBranchBtn" data-act="analysis-branch">${App.icon('refresh', 12)} Новая партия</button></div>` : ''}
            <div id="reviewKey"></div>
            <div class="analysis-moves">${moveRows || '<div class="empty-state" style="padding:18px">Нет ходов для разбора</div>'}</div>
          </div>
        </div>
      </div>`;
    screen = App.openScreen(html, {
      onMount: () => {
        board = new App.Board.BoardView($('#analysisBoard', screen.el), { orientation: data.orientation || 'w', theme: App.state.settings.theme, coords: App.state.settings.coords, interactive: false });
        if (global.ChessyReview) global.ChessyReview._current = null;
        update();
        bindMoveStrip($('#analysisMoveStripRow', screen.el));
        const stripHost = $('#analysisMoveStrip', screen.el);
        if (stripHost) stripHost._stripRefreshCurrent = () => updateStripCurrent(stripHost, ply);
        controller = global.ChessyReview ? global.ChessyReview.attach({ gameId: record && record.id, record, positions, uciMoves, auto: !!data.auto, screen, getPly: () => ply, goTo, update }) : null;
        if (global.ChessyReview) global.ChessyReview._current = controller;
        // If there is no saved review and auto-analysis is off, the green
        // suggestion is computed locally. While the native trainer is running
        // we wait for its best move instead of competing with it.
        setTimeout(() => {
          if (!screen || screen.el.dataset.closed) return;
          const rc = global.ChessyReview && global.ChessyReview._current;
          if (arrowOn && !(rc && rc.running)) refreshArrow(true);
          update();
        }, 300);
      },
      onClose: () => {
        cancelArrowJob();
        try { if (controller && controller.cancel) controller.cancel(); } catch (e) {}
        if (global.ChessyReview && global.ChessyReview._current === controller) global.ChessyReview._current = null;
        if (App._analysis && App._analysis.screen === screen) App._analysis = null;
        setTimeout(() => {
          try { if (global.App && App.hydrateSavedGameReviews) App.hydrateSavedGameReviews(true); } catch (e) {}
        }, 250);
      }
    });
    App._analysis = {
      goTo, syncArrowSettings, positions, branchHere, branchMove, resumeHere,
      nextMarked() {
        const rc = global.ChessyReview && global.ChessyReview._current;
        const next = rc && !rc.stale && rc.nextMarkedPly ? rc.nextMarkedPly(ply) : null;
        if (next != null) goTo(next, { animate: true });
      },
      get ply() { return ply; }, get record() { return record; }, screen,
       refresh() { update(); }
    };
    return screen;
  };

  App.openSavedGameView = function (id, opts) {
    const record = App.findGame(id);
    if (!record) { App.toast('Партия не найдена', 'red'); return; }
    const names = App.gamePlayerNames(record);
    const info = App.gameResultInfo(record);
    const bot = record.mode === 'bot' ? App.gameBot(record) : null;
    const title = record.mode === 'bot' ? 'Партия · ' + (record.botName || (bot && bot.name) || 'Бот') : 'Игра вдвоём';
    const statusLine = info.label + (info.detail ? ' · ' + info.detail : '');
    const intro = record.status === 'finished'
      ? `${statusLine}. Листайте ходы, чтобы разобрать партию.`
      : `Партия не закончена. Листайте ходы или начните новую с любой позиции.`;
    let whiteLabel = names.white;
    let blackLabel = names.black;
    const savedBotRating = record.mode === 'bot'
      ? (record.botRating != null ? record.botRating : (bot && bot.rating))
      : null;
    if (savedBotRating != null) {
      if (record.playerColor === 'b') whiteLabel += ' (' + savedBotRating + ')';
      else blackLabel += ' (' + savedBotRating + ')';
    }
    const start = opts && opts.start != null
      ? opts.start
      : (record.status === 'finished' ? 0 : (record.moves || []).length);
    if (!(opts && opts.fromRoute) && !App._routeApplying && App.routePath) {
      App.routePath(App.gameRoutePath(id), false);
    }
    return App.openAnalysis({
      moves: record.moves || [],
      orientation: record.orientation === 'w' || record.orientation === 'b'
        ? record.orientation
        : (record.mode === 'bot' ? (record.playerColor || 'w') : 'w'),
      start,
      record,
      playerColor: record.playerColor || 'w',
      branchable: record.mode === 'bot',
      title,
      subtitle: `${whiteLabel} — ${blackLabel} · ${statusLine}`,
      intro
      ,auto: record.status === 'finished' || !!(opts && opts.auto)
    });
  };

  /* =====================================================================
     PUZZLES
     ===================================================================== */
  class PuzzleSession {
    constructor(opts) {
      this.list = opts.list || [];
      this.index = Math.max(0, Math.min(this.list.length - 1, opts.index || 0));
      this.daily = !!opts.daily;
      this.dailyKey = this.daily ? (opts.dailyKey || App.todayKey()) : null;
      this.dailyPuzzleId = null;
      this.category = opts.category || null;
      this.screen = null;
      this.board = null;
      this.solved = false;
      this.errors = 0;
      this.usedHint = false;
      this.hintArrow = null;
      this.ply = 0;
      this.busy = false;
      this.game = null;
      this.puzzle = null;
      this.active = true;
      this.startedAt = Date.now();
      this.loadCurrent();
    }

    loadCurrent() {
      this.active = true;
      this.puzzle = this.list[this.index] || null;
      if (!this.puzzle) { App.toast('Все задачи решены!'); this.close(); return; }
      if (this.daily) this.dailyPuzzleId = this.puzzle.id;
      this.game = new C.Chess(this.puzzle.fen);
      this.orientation = this.puzzle.side || this.game.turn();
      this.ply = 0;
      this.solved = false;
      this.errors = 0;
      this.usedHint = false;
      this.hintArrow = null;
      // A new puzzle starts from its own position: never keep the last-move
      // highlight, selection or pending promotion from the previous one.
      this.selected = null;
      this.lastMove = null;
      this.pendingPromo = null;
      this.busy = false;
      this.feedback = { type: 'info', title: 'Найдите лучший ход', sub: this.puzzle.tag || 'Задача' };
      const already = !!(App.state.stats.puzzleDone && App.state.stats.puzzleDone[this.puzzle.id]);
      if (already) this.feedback.sub = 'Знакомая задача — повторите решение';
      this.openScreen();
    }

    openScreen() {
      const p = this.puzzle;
      const total = this.list.length;
      const cat = D.PUZZLE_CATEGORIES.find((c) => c.id === p.category);
      const title = this.daily ? 'Задача дня' : (cat ? cat.name : 'Задача');
      const html = `
        <div class="screen puzzle-screen">
          <div class="screen-head">
            <div class="sh-side"><button class="icon-btn" data-act="puzzle-close">${App.icon('close', 20)}</button></div>
            <div class="sh-title">${title}</div>
            <div class="sh-side right"><span class="pill" style="margin-right:4px">${p.rating}</span></div>
          </div>
          <div class="screen-body">
            <div class="puzzle-meta"><b>${this.index + 1} / ${total}</b><span>${esc(p.tag || '')}</span><span class="spacer"></span><span>${p.side === 'w' ? 'Ход белых' : 'Ход чёрных'}</span></div>
            <div class="puzzle-progress"><i style="width:${Math.round((this.index) / total * 100)}%"></i></div>
            <div class="puzzle-feedback show" id="puzzleFeedback">
              <span class="pf-icon" id="pfIcon">${App.icon('bulb', 18)}</span>
              <span class="pf-text"><span id="pfText">Найдите лучший ход</span><span class="pf-sub" id="pfSub">${esc(this.feedback.sub || '')}</span></span>
            </div>
            <div class="puzzle-main">
              <div class="game-board-wrap"><div id="puzzleBoard"></div></div>
              <div class="muted tiny" style="text-align:center;padding:6px 0">${App.state.settings.showLegal ? 'Точка показывает доступный ход' : 'Ваш ход'}</div>
            </div>
            <div class="puzzle-actions">
              <button class="side-btn" data-act="puzzle-hint">${App.icon('bulb', 19)}<span>Подсказка</span></button>
              <button class="btn btn-primary" id="puzzleNextBtn" data-act="puzzle-next" disabled>Далее</button>
              <button class="side-btn" data-act="puzzle-reset">${App.icon('refresh', 19)}<span>Ещё раз</span></button>
            </div>
          </div>
        </div>`;
      this.closeScreenSilent();
      this.screen = App.openScreen(html, {
        onMount: () => this.mount(),
        onBack: () => { this.close(); },
        onClose: () => { this.active = false; }
      });
      if (!App._routeApplying && App.routePath) {
        if (this.daily) App.routePath('/tasks/daily', false);
        else if (this.category) App.routePath(App.taskRoutePath(this.category), false);
      }
    }

    closeScreenSilent() {
      if (this.screen && !this.screen.el.dataset.closed) this.screen.close(true);
      this.screen = null;
    }

    mount() {
      if (!this.screen) return;
      App.ui.activePuzzle = this;
      this.board = new App.Board.BoardView($('#puzzleBoard', this.screen.el), {
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive: true
      });
      this.board.setGame(this.game, {
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive: true
      });
      this.refreshBoard();
      this.setFeedback(this.feedback.type, this.feedback.title, this.feedback.sub);
    }

    currentExpected() {
      return this.puzzle.moves[this.ply] || null;
    }

    expectedSan() {
      return (this.puzzle.san || '').split(' ')[this.ply] || '';
    }

    refreshBoard(animate) {
      if (!this.board || !this.screen) return;
      const turn = this.game.turn();
      const interactive = !this.solved && !this.busy && turn === this.puzzle.side;
      const checkSq = this.game.inCheck() ? sqName(this.game.kingSquare(turn)) : null;
      this.board.render({
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive,
        showLegal: App.state.settings.showLegal,
        selected: this.selected || null,
        legal: this.selected ? this.game.moves({ square: this.selected, verbose: true }) : [],
        lastMove: this.lastMove || null,
        check: checkSq,
        hint: this.hintArrow || null,
        arrows: this.hintArrow ? [{ from: this.hintArrow.from, to: this.hintArrow.to, color: App.arrowColor('hint') }] : [],
        animate: !!animate,
        preservePieces: !!animate,
        onSelect: (sq) => {
          this.selected = sq;
          const legal = sq ? this.game.moves({ square: sq, verbose: true }) : [];
          this.board.setSelection(sq, legal);
        },
        onMove: (from, to, target) => this.handleMove(from, to, target)
      });
    }

    promotionMoves(from, to) {
      return this.game.moves({ square: from, verbose: true })
        .filter((m) => m.to === to && m.promotion);
    }

    openPromotion(from, to) {
      if (this.promoModal) return;
      this.busy = true;
      this.selected = null;
      this.pendingPromo = { from, to };
      this.refreshBoard(false);
      const color = this.game.turn();
      this.promoModal = App.showModal({
        body: `<div style="text-align:center">
          <h3>Превращение пешки</h3>
          <p>Выберите фигуру, в которую превратится пешка.</p>
          <div class="promo-list">
            ${['q', 'r', 'b', 'n'].map((p) => `<button class="promo-btn" data-puzzle-promo="${p}">${U.pieceSVG(p, color)}</button>`).join('')}
          </div>
        </div>`,
        onMount: (panel, handle) => {
          panel.querySelectorAll('[data-puzzle-promo]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const piece = btn.dataset.puzzlePromo;
              handle.close();
              this.applyMove(from, to, piece);
            }, { once: true });
          });
        },
        onClose: () => {
          this.promoModal = null;
          this.pendingPromo = null;
          this.busy = false;
          if (this.active && this.screen) this.refreshBoard(false);
        }
      });
    }

    closePromotion() {
      const modal = this.promoModal;
      this.promoModal = null;
      this.pendingPromo = null;
      if (modal) modal.close();
    }

    setFeedback(type, title, sub) {
      if (!this.screen) return;
      const box = $('#puzzleFeedback', this.screen.el);
      if (!box) return;
      box.className = 'puzzle-feedback show ' + (type === 'error' ? 'error' : type === 'warn' ? 'warn' : '');
      const ic = $('#pfIcon', this.screen.el);
      if (ic) ic.innerHTML = App.icon(type === 'error' ? 'close' : type === 'success' ? 'check' : type === 'warn' ? 'bulb' : 'bulb', 18);
      const t = $('#pfText', this.screen.el);
      const s = $('#pfSub', this.screen.el);
      if (t) t.textContent = title;
      if (s) s.textContent = sub || '';
      this.feedback = { type, title, sub };
    }

    handleMove(from, to, target) {
      if (this.solved || this.busy) return;
      const expected = this.currentExpected();
      if (!expected) return;
      if (target && target.promotion) {
        this.openPromotion(from, to);
        return;
      }
      this.applyMove(from, to, '');
    }

    applyMove(from, to, selectedPromotion) {
      if (this.solved || this.busy) return;
      const expected = this.currentExpected();
      if (!expected) return;
      const expectedFrom = expected.slice(0, 2), expectedTo = expected.slice(2, 4);
      const expectedPromo = expected.length > 4 ? expected[4].toLowerCase() : '';
      const chosenPromo = selectedPromotion ? String(selectedPromotion).toLowerCase() : '';
      const isFinal = this.ply === this.puzzle.moves.length - 1;
      let trial = null;
      if (from === expectedFrom && to === expectedTo) {
        if (expectedPromo) {
          // Keep the promotion from the puzzle. A different piece is a
          // different move, even if it also gives check or mate.
          if (!chosenPromo || chosenPromo === expectedPromo) {
            trial = from + to + expectedPromo;
          }
        } else if (!chosenPromo) {
          trial = from + to;
        }
      } else if (isFinal) {
        // Accept any immediate checkmate on the last move of a mate puzzle.
        // Enumerate every legal promotion and keep the piece the player chose.
        trial = this.findAlternativeMate(from, to, chosenPromo);
      }
      if (!trial) {
        this.errors++;
        this.selected = null;
        this.refreshBoard(false);
        this.sound('wrong');
        const boardEl = $('#puzzleBoard', this.screen.el);
        if (boardEl) {
          const bv = this.board;
          if (bv && bv.flash) bv.flash('bad');
        }
        App.haptic(24);
        this.setFeedback('error', 'Не совсем', this.errors >= 2 ? 'Попробуйте ещё раз или откройте подсказку.' : 'Этот ход не решает задачу.');
        return;
      }
      this.busy = true;
      this.selected = null;
      const mover = this.game.turn();
      const m = this.game.move(trial);
      if (!m) { this.busy = false; return; }
      this.lastMove = m;
      this.ply++;
      // The hint was for the move just played; a multi-move puzzle would keep
      // an arrow pointing at it through the opponent's reply.
      this.hintArrow = null;
      this.sound(m.captured ? 'capture' : 'move');
      if (m.checkmate) this.sound('check');
      App.haptic(10);
      this.refreshBoard(true);
      if (m.checkmate || m.san.indexOf('#') >= 0) {
        this.setFeedback('success', m.san, 'Мат! Задача решена.');
        setTimeout(() => this.finish(true), 500);
        return;
      }
      if (this.ply >= this.puzzle.moves.length) {
        this.setFeedback('success', m.san, 'Отличный ход!');
        setTimeout(() => this.finish(true), 450);
        return;
      }
      this.setFeedback('info', m.san, 'Соперник отвечает…');
      setTimeout(() => {
        if (!this.active || !this.screen) return;
        const reply = this.puzzle.moves[this.ply];
        const rm = this.game.move(reply);
        if (rm) {
          this.lastMove = rm;
          this.ply++;
          this.sound(rm.captured ? 'capture' : 'move');
          this.refreshBoard(true);
          if (this.ply >= this.puzzle.moves.length) {
            this.setFeedback('success', rm.san, 'Продолжите решение.');
          } else {
            this.setFeedback('info', 'Ваш ход', 'Продолжите: ' + (this.puzzle.tag || 'задача'));
          }
        }
        this.busy = false;
        this.refreshBoard(false);
      }, 480);
    }

    findAlternativeMate(from, to, selectedPromotion) {
      const legal = this.game.moves({ verbose: true })
        .filter((m) => m.from === from && m.to === to);
      if (!legal.length) return null;
      const promotions = legal.filter((m) => m.promotion).map((m) => m.promotion);
      const options = promotions.length ? promotions : [''];
      const mates = [];
      for (const promo of options) {
        const test = this.game.clone();
        const input = { from, to };
        if (promo) input.promotion = promo;
        const m = test.move(input);
        if (m && m.checkmate) mates.push(m.uci);
      }
      if (!mates.length) return null;
      if (!selectedPromotion) return mates[0];
      return mates.find((uci) => uci.slice(4) === selectedPromotion) || null;
    }

    hint() {
      if (this.solved) return;
      this.usedHint = true;
      const exp = this.currentExpected();
      if (!exp) return;
      this.hintArrow = { from: exp.slice(0, 2), to: exp.slice(2, 4) };
      this.selected = null;
      this.refreshBoard(false);
      this.setFeedback('warn', 'Подсказка', 'Начните с хода ' + (this.expectedSan() || exp));
      App.haptic(8);
    }

    reset() {
      if (!this.screen) return;
      this.closePromotion();
      this.game = new C.Chess(this.puzzle.fen);
      this.ply = 0;
      this.solved = false;
      this.busy = false;
      this.errors = 0;
      this.usedHint = false;
      this.selected = null;
      this.lastMove = null;
      this.hintArrow = null;
      this.setFeedback('info', 'Найдите лучший ход', this.puzzle.tag || 'Задача');
      this.refreshBoard(false);
      const btn = $('#puzzleNextBtn', this.screen.el);
      if (btn) btn.disabled = true;
      $$('.puzzle-solved', this.screen.el).forEach((x) => x.remove());
    }

    finish(success) {
      if (this.solved) return;
      this.solved = true;
      this.busy = false;
      this.hintArrow = null;
      this.refreshBoard(false);
      const btn = this.screen && $('#puzzleNextBtn', this.screen.el);
      if (btn) btn.disabled = false;
      if (!success) return;
      const p = this.puzzle;
      const st = App.state.stats;
      const already = !!(st.puzzleDone && st.puzzleDone[p.id]);
      let delta = 0;
      if (!already) {
        const base = Math.max(4, Math.min(26, Math.round((p.rating - st.puzzleRating) / 35) + 8));
        delta = Math.max(2, base - this.errors * 2 - (this.usedHint ? 3 : 0));
        st.puzzleRating = Math.max(400, st.puzzleRating + delta);
        st.puzzlesSolved = (st.puzzlesSolved || 0) + 1;
        st.puzzleDone[p.id] = true;
      }
      // Any solved puzzle counts as activity for the daily flame. The helper
      // only credits the first action of the day, so repeating it is harmless.
      const today = App.todayKey();
      App.markActivity();
      st.puzzleAttempts = (st.puzzleAttempts || 0) + 1;
      if (this.daily) {
        // Tie the completion to the day the challenge was opened, not to the
        // clock at finish time (a solve can cross midnight).
        const key = this.dailyKey || today;
        App.state.daily = { key, done: true, puzzleId: this.dailyPuzzleId || p.id };
      }
      App.save();
      App.updateChrome();
      App.setTab(App.ui.tab, { keepScroll: true });
      this.sound('solved');
      if (this.board && this.board.flash) this.board.flash('good');
      setTimeout(() => this.showSolved(delta, already), 480);
    }

    showSolved(delta, already) {
      if (!this.screen) return;
      const total = this.list.length;
      const idx = this.index + 1;
      const stars = this.errors === 0 && !this.usedHint ? 3 : this.errors <= 2 && !this.usedHint ? 2 : 1;
      const nextExists = this.index + 1 < total;
      const nextLabel = this.daily ? 'К задачам' : nextExists ? 'Следующая задача' : 'К задачам';
      const body = `
        <div class="puzzle-solved">
          <div class="solved-card">
            <div class="sc-check">${App.icon('check', 38)}</div>
            <h3>${stars === 3 ? 'Безупречно!' : 'Задача решена'}</h3>
            <p>${esc(this.puzzle.tag || 'Отличная работа')} · ${esc(this.puzzle.san || '')}</p>
            <div class="solved-rating">${already ? 'Повторение' : (delta > 0 ? '+' + delta : '')}</div>
            <div class="solved-stats">
              <span><b>${idx}</b>из ${total}</span>
              <span><b>${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</b>точность</span>
              <span><b>${this.errors}</b>ошибок</span>
            </div>
            <button class="btn btn-primary btn-sm" data-act="puzzle-next" data-next="1">${nextLabel} ${App.icon('arrowRight', 16)}</button>
            <button class="btn btn-ghost btn-sm" style="margin-top:7px" data-act="puzzle-close">Выйти</button>
          </div>
        </div>`;
      const host = this.screen.el;
      host.insertAdjacentHTML('beforeend', body);
    }

    next() {
      if (!this.solved) {
        // Allow skipping only through the header/close.
        this.setFeedback('warn', 'Сначала решите задачу', 'Можно воспользоваться подсказкой.');
        return;
      }
      if (this.daily) { this.close(); return; }
      if (this.index + 1 >= this.list.length) {
        App.toast('Вы прошли все задачи этой подборки', 'green');
        this.close();
        return;
      }
      this.index++;
      this.closeScreenSilent();
      this.loadCurrent();
    }

    close() {
      this.active = false;
      this.closePromotion();
      if (App.ui.activePuzzle === this) App.ui.activePuzzle = null;
      if (this.screen && !this.screen.el.dataset.closed) this.screen.close();
      this.screen = null;
    }

    sound(n) {
      if (!App.state.settings.sound) return;
      try { App.sound[n](); } catch (e) {}
    }
  }

  App.PuzzleSession = PuzzleSession;

  App.openPuzzleCategory = function (cat, opts) {
    const all = D.PUZZLES.filter((p) => p.category === cat).sort((a, b) => a.rating - b.rating);
    if (!all.length) { App.toast('В этой категории пока нет задач'); return null; }
    const done = App.state.stats.puzzleDone || {};
    let idx = all.findIndex((p) => !done[p.id]);
    if (idx < 0) idx = 0;
    return new PuzzleSession({ list: all, index: idx, category: cat });
  };

  App.openDailyPuzzle = function () {
    const p = App.getDailyPuzzle();
    if (!p) { App.toast('Задачи не найдены'); return null; }
    return new PuzzleSession({ list: [p], index: 0, daily: true, dailyKey: App.todayKey() });
  };

  /* =====================================================================
     LESSONS
     ===================================================================== */
  class LessonSession {
    constructor(lessonId, startStep) {
      this.lesson = (D.getLesson ? D.getLesson(lessonId) : (D.LESSONS || []).find((l) => l.id === lessonId)) || D.LESSONS[0];
      this.stepIndex = Math.max(0, Math.min(this.lesson.steps.length - 1, startStep || 0));
      this.completed = false;
      this.screen = null;
      this.board = null;
      this.game = null;
      this.boardReady = false;
      this.lineIndex = 0;
      this.lineBusy = false;
      this.squareDone = false;
      this.open();
    }

    open() {
      const lesson = this.lesson;
      const chapter = D.getChapter ? D.getChapter(lesson.chapterId) : null;
      const html = `
        <div class="screen lesson-screen">
          <div class="screen-head">
            <div class="sh-side"><button class="icon-btn" data-act="lesson-close" aria-label="Назад к урокам">${App.icon('back', 20)}</button></div>
            <div class="sh-title">${esc(lesson.title)}</div>
            <div class="sh-side right"><span class="lesson-head-chip">${esc(chapter ? chapter.short : lesson.unit)}</span></div>
          </div>
          <div class="screen-body">
            <div class="lesson-progress" id="lessonProgress" aria-hidden="true"></div>
            <div class="lesson-content" id="lessonContent"></div>
          </div>
          <div class="lesson-footer" id="lessonFooter"></div>
        </div>`;
      this.screen = App.openScreen(html, {
        onMount: () => this.renderStep(),
        onBack: () => this.close(),
        onClose: () => { this.active = false; }
      });
      this.active = true;
    }

    renderStep() {
      if (!this.screen) return;
      const lesson = this.lesson;
      const step = lesson.steps[this.stepIndex];
      const chapter = D.getChapter(lesson.chapterId);
      const chapterLessons = D.getChapterLessons(lesson.chapterId);
      const chapterIndex = Math.max(0, chapterLessons.findIndex((item) => item.id === lesson.id)) + 1;
      this.step = step;
      const info = step.type === 'text' || step.type === 'diagram' || step.type === 'summary'
        || step.type === 'mistake' || step.type === 'practice';
      this.answered = info;
      this.stepDone = info;
      this.moveDone = false;
      this.quizDone = false;
      this.lineIndex = 0;
      this.lineBusy = false;
      this.squareDone = false;
      this.game = null;
      this.board = null;
      this.hint = null;
      this.selected = null;
      this.lastMove = null;
      const dots = lesson.steps.map((s, i) => `<i class="${i === this.stepIndex ? 'active' : i < this.stepIndex ? 'done' : ''}"></i>`).join('');
      const progress = $('#lessonProgress', this.screen.el);
      if (progress) progress.innerHTML = dots;

      let boardHtml = '';
      if (step.fen) boardHtml = '<div class="lesson-board"><div id="lessonBoard"></div></div>';
      let quizHtml = '';
      if (step.type === 'quiz') {
        quizHtml = `<div class="lesson-question">${esc(step.question)}</div>
          <div class="lesson-options" id="lessonOptions">${step.options.map((o, i) => `<button class="lesson-option" data-act="lesson-option" data-index="${i}">${esc(o)}</button>`).join('')}</div>
          <div class="lesson-hint" id="lessonHint" aria-live="polite">${App.icon('bulb', 15)} Выберите один ответ</div>`;
      }
      let pointsHtml = '';
      if (step.type === 'summary' && Array.isArray(step.points) && step.points.length) {
        pointsHtml = `<div class="lesson-points">${step.points.map((point) => `<div class="lesson-point">${App.icon('check', 15)}<span>${esc(point)}</span></div>`).join('')}</div>`;
      }
      let practiceHtml = '';
      if (step.type === 'practice') {
        const cat = step.category || (lesson.practice && lesson.practice.category) || '';
        practiceHtml = `<button class="btn btn-secondary btn-sm lesson-practice-btn" data-act="lesson-practice" data-cat="${esc(cat)}">${App.icon('puzzle', 16)} ${esc(step.button || 'Перейти к задачам')}</button>`;
      }
      const tipHtml = step.tip ? `<div class="lesson-tip">${App.icon('bulb', 15)}<span>${esc(step.tip)}</span></div>` : '';
      const mistakeHtml = step.mistake ? `<div class="lesson-mistake">${App.icon('info', 15)}<span>${esc(step.mistake)}</span></div>` : '';
      const interactionHint = step.type === 'move' || step.type === 'line' || step.type === 'square'
        ? `<div class="lesson-hint">${App.icon('bulb', 15)} ${esc(step.hint || (step.type === 'square' ? 'Нажмите на нужное поле' : 'Сделайте ход на доске'))}</div><div class="lesson-hint" id="lessonHint" aria-live="polite"></div>`
        : '';
      const content = $('#lessonContent', this.screen.el);
      content.innerHTML = `
        <div class="lesson-kicker">${esc(chapter ? chapter.title : lesson.unit)} · урок ${chapterIndex} из ${chapterLessons.length}</div>
        <h2>${esc(step.title)}</h2>
        ${step.text ? `<div class="lesson-text">${esc(step.text)}</div>` : ''}
        ${boardHtml}
        ${tipHtml}
        ${mistakeHtml}
        ${pointsHtml}
        ${practiceHtml}
        ${interactionHint}
        ${quizHtml}`;
      this.renderFooter();
      if (step.fen) {
        const host = $('#lessonBoard', this.screen.el);
        if (host) {
          this.game = new C.Chess(step.fen);
          this.orientation = step.orientation || this.game.turn();
          const interactive = step.type === 'move' || step.type === 'line' || step.type === 'square';
          const tapOnly = step.type === 'square';
          this.board = new App.Board.BoardView(host, {
            orientation: this.orientation,
            theme: App.state.settings.theme,
            coords: App.state.settings.coords,
            interactive,
            tapOnly
          });
          this.board.setGame(this.game, {
            orientation: this.orientation,
            theme: App.state.settings.theme,
            coords: App.state.settings.coords,
            interactive,
            tapOnly
          });
          this.refreshBoard(false);
        }
      }
      const body = $('.screen-body', this.screen.el);
      if (body) body.scrollTop = 0;
    }

    renderFooter() {
      const footer = this.screen && $('#lessonFooter', this.screen.el);
      if (!footer) return;
      const last = this.stepIndex >= this.lesson.steps.length - 1;
      const enabled = this.stepDone;
      footer.innerHTML = `<button class="btn btn-primary btn-sm" data-act="lesson-next" ${enabled ? '' : 'disabled'}>${last ? 'Завершить урок' : 'Продолжить'} ${App.icon('arrowRight', 16)}</button>`;
    }

    refreshBoard(animate) {
      if (!this.board || !this.screen) return;
      const step = this.step;
      const turn = this.game.turn();
      const checkSq = this.game.inCheck() ? sqName(this.game.kingSquare(turn)) : null;
      const interactive = (step.type === 'move' && !this.moveDone)
        || (step.type === 'line' && !this.stepDone && !this.lineBusy)
        || (step.type === 'square' && !this.squareDone);
      const arrows = (step.arrows || []).slice();
      if (this.hint) arrows.push({ from: this.hint.from, to: this.hint.to, color: App.arrowColor('hint') });
      this.board.render({
        orientation: this.orientation,
        theme: App.state.settings.theme,
        coords: App.state.settings.coords,
        interactive,
        tapOnly: step.type === 'square',
        showLegal: (step.type === 'move' || step.type === 'line') && App.state.settings.showLegal,
        selected: step.type === 'square' ? null : (this.selected || null),
        legal: step.type === 'square' || !this.selected ? [] : this.game.moves({ square: this.selected, verbose: true }),
        lastMove: this.lastMove,
        check: checkSq,
        hint: this.hint || null,
        arrows,
        marks: step.highlights || [],
        animate: !!animate,
        preservePieces: !!animate,
        onSelect: (sq) => {
          if (step.type === 'square') return;
          this.selected = sq;
          const legal = sq ? this.game.moves({ square: sq, verbose: true }) : [];
          this.board.setSelection(sq, legal);
        },
        onMove: (from, to, target) => this.handleMove(from, to, target),
        onSquare: (sq) => this.handleSquare(sq)
      });
    }

    wrongMove(message) {
      if (this.board && this.board.flash) this.board.flash('bad');
      this.sound('wrong');
      App.haptic(24);
      const hint = this.screen && $('#lessonHint', this.screen.el);
      if (hint) hint.innerHTML = `${App.icon('bulb', 15)} ${esc(message || (this.step && this.step.hint) || 'Попробуйте другой ход')}`;
      this.selected = null;
      this.refreshBoard(false);
    }

    handleMove(from, to, target) {
      if (!this.step || (this.step.type !== 'move' && this.step.type !== 'line')) return;
      if (this.step.type === 'move') {
        if (this.moveDone) return;
        const expected = this.step.solution && this.step.solution[0];
        if (!expected || from + to !== expected.slice(0, 4)) { this.wrongMove(); return; }
        const promo = expected.length > 4 ? expected[4] : (target && target.promotion ? 'q' : '');
        const m = this.game.move(from + to + promo);
        if (!m) { this.wrongMove(); return; }
        this.lastMove = m;
        this.moveDone = true;
        this.stepDone = true;
        this.selected = null;
        this.sound(m.captured ? 'capture' : 'move');
        App.haptic(9);
        if (this.board && this.board.flash) this.board.flash('good');
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('check', 15)} ${esc(this.step.success || 'Верно!')}`;
        this.refreshBoard(true);
        this.renderFooter();
        return;
      }

      if (this.stepDone || this.lineBusy) return;
      const line = this.step.line || [];
      const expected = line[this.lineIndex];
      if (!expected || from + to !== expected.slice(0, 4)) { this.wrongMove(); return; }
      const promo = expected.length > 4 ? expected[4] : (target && target.promotion ? 'q' : '');
      const m = this.game.move(from + to + promo);
      if (!m) { this.wrongMove(); return; }
      this.lastMove = m;
      this.selected = null;
      this.lineIndex++;
      this.sound(m.captured ? 'capture' : 'move');
      App.haptic(9);
      if (this.board && this.board.flash) this.board.flash('good');
      if (this.lineIndex >= line.length) {
        this.stepDone = true;
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('check', 15)} ${esc(this.step.success || 'Верно!')}`;
        this.refreshBoard(true);
        this.renderFooter();
        return;
      }
      const stepRef = this.step;
      const stepIndex = this.stepIndex;
      this.lineBusy = true;
      this.refreshBoard(true);
      this.renderFooter();
      setTimeout(() => {
        if (!this.screen || this.step !== stepRef || this.stepIndex !== stepIndex) return;
        const reply = line[this.lineIndex];
        const rm = this.game.move(reply);
        if (!rm) { this.lineBusy = false; this.refreshBoard(false); return; }
        this.lastMove = rm;
        this.lineIndex++;
        this.sound(rm.captured ? 'capture' : 'move');
        if (this.lineIndex >= line.length) {
          this.lineBusy = false;
          this.stepDone = true;
          const hint = $('#lessonHint', this.screen.el);
          if (hint) hint.innerHTML = `${App.icon('check', 15)} ${esc(this.step.success || 'Верно!')}`;
          this.refreshBoard(true);
          this.renderFooter();
        } else {
          this.lineBusy = false;
          this.refreshBoard(true);
          this.renderFooter();
        }
      }, 520);
    }

    handleSquare(square) {
      if (!this.step || this.step.type !== 'square' || this.squareDone) return;
      if (square === this.step.target) {
        this.squareDone = true;
        this.stepDone = true;
        this.sound('solved');
        App.haptic(10);
        if (this.board && this.board.flash) this.board.flash('good');
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('check', 15)} ${esc(this.step.success || 'Верно!')}`;
        this.refreshBoard(false);
        this.renderFooter();
      } else {
        if (this.board && this.board.flash) this.board.flash('bad');
        this.sound('wrong');
        App.haptic(20);
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('bulb', 15)} ${esc(this.step.hint || 'Попробуйте другое поле')}`;
      }
    }

    answerOption(index) {
      if (!this.step || this.step.type !== 'quiz' || this.quizDone) return;
      const options = $$('.lesson-option', this.screen.el);
      const correct = index === this.step.answer;
      if (correct) {
        options.forEach((o, i) => { o.classList.toggle('correct', i === index); o.disabled = true; });
        this.quizDone = true;
        this.stepDone = true;
        this.sound('solved');
        App.haptic(10);
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('check', 15)} ${esc(this.step.explain || 'Верно!')}`;
        this.renderFooter();
      } else {
        options[index].classList.add('wrong');
        options[index].disabled = true;
        this.sound('wrong');
        App.haptic(20);
        const hint = $('#lessonHint', this.screen.el);
        if (hint) hint.innerHTML = `${App.icon('close', 15)} Не совсем. Попробуйте ещё раз.`;
      }
    }

    next() {
      if (!this.stepDone) return;
      if (this.stepIndex < this.lesson.steps.length - 1) {
        this.stepIndex++;
        this.renderStep();
        return;
      }
      this.finish();
    }

    finish() {
      this.completed = true;
      App.markLessonDone(this.lesson.id);
      App.markActivity();
      App.updateChrome();
      this.sound('solved');
      const nextTarget = App.lessonNextTarget(this.lesson.id);
      const totals = App.lessonTotals();
      const nextLesson = nextTarget && nextTarget.type === 'lesson' ? nextTarget.lesson : null;
      const gate = nextTarget && nextTarget.type === 'gate' ? nextTarget.gate : null;
      const gateChapter = nextTarget && nextTarget.type === 'gate' ? nextTarget.chapter : null;
      let title = 'Урок пройден!';
      let text = `${this.lesson.title} · ${totals.done} из ${totals.total} уроков пройдено.`;
      if (gate) {
        const finalGate = D.LESSON_CHAPTERS.length
          && D.LESSON_CHAPTERS[D.LESSON_CHAPTERS.length - 1].id === gateChapter.id;
        title = 'Глава пройдена!';
        text = `Все уроки главы «${gateChapter.title}» пройдены. Теперь ${finalGate ? 'финальный экзамен' : 'экзамен'}: победите ${esc(App.botCase(gate.botId, 'acc', gate.rating))} (${gate.rating}), чтобы ${finalGate ? 'завершить курс' : 'открыть следующую главу'}.`;
      } else if (nextTarget && nextTarget.type === 'complete') {
        title = 'Курс пройден!';
        text = `Все ${totals.total} уроков и экзамены пройдены. Теперь играйте партии и разбирайте их.`;
      }
      const content = $('#lessonContent', this.screen.el);
      const footer = $('#lessonFooter', this.screen.el);
      content.innerHTML = `
        <div class="lesson-done-card">
          <div class="ld-star">${App.icon(gate ? 'trophy' : 'star', 38)}</div>
          <h2>${title}</h2>
          <p class="lesson-text" style="margin-top:8px">${esc(text)}</p>
          <div class="lesson-hint" style="justify-content:center;margin-top:16px">${App.icon('trophy', 16)} ${totals.done} / ${totals.total} уроков</div>
        </div>`;
      const progress = $('#lessonProgress', this.screen.el);
      if (progress) progress.innerHTML = this.lesson.steps.map(() => '<i class="done"></i>').join('');
      if (nextLesson) {
        footer.innerHTML = `<button class="btn btn-primary btn-sm" data-act="lesson-next-lesson" data-id="${nextLesson.id}">Следующий урок ${App.icon('arrowRight', 16)}</button>`;
      } else if (gate) {
        footer.innerHTML = `<button class="btn btn-primary btn-sm" data-act="lesson-open-exam" data-chapter="${gateChapter.id}">${App.icon('crown', 16)} Экзамен: ${esc(gate.name)} ${gate.rating}</button>`;
      } else {
        footer.innerHTML = `<button class="btn btn-primary btn-sm" data-act="lesson-close">К урокам ${App.icon('check', 16)}</button>`;
      }
    }

    close() {
      this.active = false;
      if (App._lesson === this) App._lesson = null;
      if (App.ui.activeLesson === this) App.ui.activeLesson = null;
      if (this.screen && !this.screen.el.dataset.closed) this.screen.close();
      this.screen = null;
      if (App.ui.tab === 'lessons' && !App._lesson) App.setTab('lessons', { keepScroll: true, replaceUrl: true });
    }

    sound(n) {
      if (!App.state.settings.sound) return;
      try { App.sound[n](); } catch (e) {}
    }
  }

  App.LessonSession = LessonSession;

  function closeActiveLesson() {
    const lesson = [App.ui.activeLesson, App._lesson].find((s) => s && s.screen);
    if (lesson) { lesson.close(); return; }
    App.closeScreen();
  }

  /* =====================================================================
     ACTIONS
     ===================================================================== */
  App.handleFeatureAction = function (act, el) {
    const game = App.ui.gameScreen;
    const overGame = App.ui.gameOver;
    switch (act) {
      case 'game-back': if (game) game.requestLeave(); break;
      case 'game-menu': if (game) game.gameMenu(); break;
      case 'game-undo': if (game) game.undo(); break;
      case 'game-hint': if (game) game.hintMove(); break;
      case 'game-draw': if (game) game.offerDraw(); break;
      case 'game-resign': if (game) game.resign(); break;
      case 'game-flip':
        if (game) {
          game.orientation = opp(game.orientation);
          game.selected = null;
          game.renderAll(false);
          game.saveSaved();
        }
        App.closeTopLayer();
        break;
      case 'game-view': {
        if (game) {
          const strip = el.closest ? el.closest('.move-strip') : null;
          game.viewHistory(parseInt(el.dataset.ply, 10), { silent: !!(strip && strip._stripUserScroll) });
        }
        break;
      }
      case 'game-live': if (game) game.returnToLive(); break;
      case 'move-strip-left': App.scrollMoveStrip(el, -1); break;
      case 'move-strip-right': App.scrollMoveStrip(el, 1); break;
      case 'game-copy-pgn': if (game) game.copyPgn(); break;
      case 'game-share-pgn': if (game) game.sharePgn(); break;
      case 'game-save-pgn': if (game) game.savePgn(); break;
      case 'game-leave': App.closeTopLayer(); if (game) game.requestLeave(); break;
      case 'promo-choose':
        if (game && game.pendingPromo) {
          const from = game.pendingPromo.from, to = game.pendingPromo.to;
          if (game.promoModal) game.promoModal.close();
          game.makeMove({ from, to, promotion: el.dataset.piece });
        }
        break;
      case 'gameover-rematch': {
        const g = overGame;
        try { if (global.ChessyReview && global.ChessyReview.cancelActive) global.ChessyReview.cancelActive(); } catch (e) {}
        App.closeTopLayer();
        if (!g) break;
        const opts = g.mode === 'local'
          ? { mode: 'local', timeId: g.tc.id }
          : { mode: 'bot', botId: g.bot.id, botRating: g.bot.rating, playerColor: g.playerColor, timeId: g.tc.id };
        g.close(true);
        App.ui.gameOver = null;
        new GameScreen(opts);
        break;
      }
      case 'gameover-analysis': {
        const g = overGame;
        try { if (global.ChessyReview && global.ChessyReview.cancelActive) global.ChessyReview.cancelActive(); } catch (e) {}
        App.closeTopLayer();
        if (!g) break;
        const recordId = g.recordId || (g.record && g.record.id);
        const hist = g.game.history.map((m) => ({ uci: m.uci, san: m.san }));
        const names = g.mode === 'bot'
          ? { orientation: g.playerColor, white: g.playerColor === 'w' ? App.state.profile.name : g.bot.name, black: g.playerColor === 'b' ? App.state.profile.name : g.bot.name }
          : { orientation: 'w', white: App.state.profile.name, black: 'Гость' };
        g.close(true);
        App.ui.gameOver = null;
        if (recordId) App.openSavedGameView(recordId, { start: 0, auto: true });
        else App.openAnalysis({ moves: hist, orientation: names.orientation, intro: 'Разбор партии ' + names.white + ' — ' + names.black });
        break;
      }
      case 'gameover-close': {
        const g = overGame;
        try { if (global.ChessyReview && global.ChessyReview.cancelActive) global.ChessyReview.cancelActive(); } catch (e) {}
        App.closeTopLayer();
        if (g) g.close(true);
        App.ui.gameOver = null;
        App.setTab('home');
        break;
      }
      case 'gameover-cancel-review': {
        const g = overGame;
        if (!g) break;
        g.reportReviewCancelled = true;
        try { if (global.ChessyReview && global.ChessyReview.cancelActive) global.ChessyReview.cancelActive(); } catch (e) {}
        g.applyReportUnavailable();
        break;
      }
      case 'gameover-toggle-counts': {
        const box = document.querySelector('.report-counts');
        if (box) {
          const collapsed = box.classList.toggle('collapsed');
          const btn = box.querySelector('.report-count-toggle');
          if (btn) {
            btn.classList.toggle('collapsed', collapsed);
            btn.setAttribute('aria-expanded', String(!collapsed));
            btn.setAttribute('aria-label', collapsed ? 'Развернуть статистику' : 'Свернуть статистику');
          }
        }
        break;
      }
      case 'analysis-back':
        App.closeScreen();
        break;
      case 'analysis-first': if (App._analysis) App._analysis.goTo(0); break;
      case 'analysis-prev': if (App._analysis) App._analysis.goTo(App._analysis.ply - 1, { animate: true }); break;
      case 'analysis-next': if (App._analysis) App._analysis.goTo(App._analysis.ply + 1, { animate: true }); break;
      case 'analysis-last': if (App._analysis) App._analysis.goTo(App._analysis.positions.length - 1); break;
      case 'analysis-next-key': if (App._analysis) App._analysis.nextMarked(); break;
      case 'analysis-branch': if (App._analysis) App._analysis.branchHere(); break;
      case 'analysis-resume': if (App._analysis) App._analysis.resumeHere(); break;
      case 'analysis-goto': if (App._analysis) App._analysis.goTo(parseInt(el.dataset.ply, 10), { animate: true }); break;
      case 'puzzle-close': {
        const p = App.ui.activePuzzle;
        if (p) p.close();
        break;
      }
      case 'puzzle-next': {
        const p = App.ui.activePuzzle;
        if (p) p.next();
        break;
      }
      case 'puzzle-hint': {
        const p = App.ui.activePuzzle;
        if (p) p.hint();
        break;
      }
      case 'puzzle-reset': {
        const p = App.ui.activePuzzle;
        if (p) p.reset();
        break;
      }
      case 'lesson-close':
        closeActiveLesson();
        break;
      case 'lesson-next': {
        const l = App._lesson;
        if (l) l.next();
        break;
      }
      case 'lesson-option': {
        const l = App._lesson;
        if (l) l.answerOption(parseInt(el.dataset.index, 10));
        break;
      }
      case 'lesson-next-lesson': {
        const nextId = el.dataset.id;
        closeActiveLesson();
        setTimeout(() => App.openLesson(nextId, 0), 240);
        break;
      }
      case 'lesson-open-exam': {
        const chapterId = el.dataset.chapter;
        closeActiveLesson();
        setTimeout(() => { if (App.openExam) App.openExam(chapterId); }, 240);
        break;
      }
      case 'lesson-practice': {
        const cat = el.dataset.cat;
        closeActiveLesson();
        App.setTab('puzzles');
        if (cat && App.openPuzzleCategory) setTimeout(() => App.openPuzzleCategory(cat), 260);
        break;
      }
      case 'open-exam':
        App.openExam(el.dataset.chapter);
        break;
      case 'open-bonus-exam':
        App.openBonusExam(el.dataset.bot);
        break;
      case 'exam-start': {
        const chapterId = el.dataset.chapter;
        App.closeTopLayer();
        App.startExam(chapterId);
        break;
      }
      case 'exam-start-bonus': {
        const botId = el.dataset.bot;
        App.closeTopLayer();
        App.startBonusGame(botId);
        break;
      }
      case 'exam-training': {
        const chapterId = el.dataset.chapter;
        const game = App.ui.gameOver;
        App.closeTopLayer();
        if (game) { game.close(true); App.ui.gameOver = null; }
        App.startExamTraining(chapterId);
        break;
      }
      case 'exam-retry': {
        const chapterId = el.dataset.chapter;
        const game = App.ui.gameOver;
        App.closeTopLayer();
        if (game) { game.close(true); App.ui.gameOver = null; }
        setTimeout(() => App.openExam(chapterId), 260);
        break;
      }
      case 'exam-next': {
        const game = App.ui.gameOver;
        App.closeTopLayer();
        if (game) { game.close(true); App.ui.gameOver = null; }
        App.setTab('lessons');
        App.toast(el.dataset.final ? 'Курс пройден!' : 'Глава открыта!', 'green');
        break;
      }
      case 'exam-lessons': {
        const game = App.ui.gameOver;
        App.closeTopLayer();
        if (game) { game.close(true); App.ui.gameOver = null; }
        App.setTab('lessons');
        break;
      }
      case 'exam-review': {
        const game = App.ui.gameOver;
        const recordId = game && game.recordId;
        App.closeTopLayer();
        if (game) { game.close(true); App.ui.gameOver = null; }
        if (recordId && App.openSavedGameView) setTimeout(() => App.openSavedGameView(recordId), 260);
        break;
      }
      default: break;
    }
  };

  // Track the current lesson for global actions.
  App.openLesson = function (id, step, opts) {
    const lesson = D.getLesson ? D.getLesson(id) : (D.LESSONS || []).find((l) => l.id === id);
    if (!lesson) return null;
    if (App.isLessonUnlocked && !App.isLessonUnlocked(id)) {
      App.toast('Сначала пройдите предыдущий урок', 'red');
      return null;
    }
    const inst = new LessonSession(id, step || 0);
    App._lesson = inst;
    App.ui.activeLesson = inst;
    if (!(opts && opts.fromRoute) && !App._routeApplying && App.routePath) {
      App.routePath(App.lessonRoutePath(id), false);
    }
    return inst;
  };

  /* ---------------- CHAPTER EXAMS ---------------- */

  App.openExam = function (chapterId) {
    const chapter = D.getChapter(chapterId);
    if (!chapter || !chapter.gate) {
      App.toast('У этой главы нет экзамена');
      return null;
    }
    const progress = App.chapterProgress(chapterId);
    if (!progress.unlocked) {
      App.toast('Сначала откройте эту главу', 'red');
      return null;
    }
    if (!progress.allDone) {
      App.toast(`Сначала пройдите все уроки главы (${progress.done}/${progress.total})`, 'red');
      return null;
    }
    const gate = chapter.gate;
    const bot = D.getBot(gate.botId, gate.rating);
    const passed = App.gatePassed(chapterId);
    const body = `
      <div class="exam-start-card">
        <div class="es-kicker">${App.icon('crown', 15)} Экзамен главы ${D.LESSON_CHAPTERS.findIndex((c) => c.id === chapterId) + 1}</div>
        <h2>${esc(chapter.title)}</h2>
        <p class="es-sub">${esc(chapter.subtitle)}</p>
        <div class="es-bot">
          <span class="es-avatar">${App.botAvatar(bot)}</span>
          <span class="es-bot-info"><b>${esc(bot.name)}</b><small>${bot.rating} рейтинг · ${esc(bot.tag || '')}</small></span>
          ${App.flag(bot.country, 18)}
        </div>
        <div class="es-rules">
          <div>${App.icon('check', 15)} Победа засчитывается любым способом: мат, сдача или время.</div>
          <div>${App.icon('close', 15)} Ничья и поражение не открывают главу.</div>
          <div>${App.icon('info', 15)} Партия без рейтинга, но сохраняется для разбора.</div>
          <div>${App.icon('lock', 15)} Подсказки и отмена хода отключены.</div>
        </div>
        ${passed ? `<div class="es-passed">${App.icon('check', 15)} Этот экзамен уже сдан. Можно пересдать.</div>` : ''}
        <div class="modal-actions">
          <button class="btn btn-primary btn-sm" data-act="exam-start" data-chapter="${chapterId}">${App.icon('play', 16)} ${passed ? 'Пересдать' : 'Начать экзамен'}</button>
          <button class="btn btn-secondary btn-sm" data-act="exam-training" data-chapter="${chapterId}">${App.icon('refresh', 16)} Тренировочная партия</button>
        </div>
        <p class="es-foot">Экзамен проходит в формате ${esc(gate.timeId || '10+0')} · вы играете белыми.</p>
      </div>`;
    return App.showModal({
      body,
      panelClass: 'exam-start-modal',
      closable: true,
      ariaLabel: 'Экзамен главы ' + chapter.title
    });
  };

  App.startExam = function (chapterId) {
    const chapter = D.getChapter(chapterId);
    if (!chapter || !chapter.gate) return null;
    const progress = App.chapterProgress(chapterId);
    if (!progress.unlocked || !progress.allDone) {
      App.toast('Экзамен ещё недоступен', 'red');
      return null;
    }
    const gate = chapter.gate;
    const bot = D.getBot(gate.botId, gate.rating);
    return new GameScreen({
      mode: 'bot',
      botId: bot.id,
      botRating: bot.rating,
      playerColor: 'w',
      timeId: gate.timeId || '10+0',
      exam: true,
      examChapterId: chapterId
    });
  };

  App.startExamTraining = function (chapterId) {
    const chapter = D.getChapter(chapterId);
    if (!chapter || !chapter.gate) return null;
    const gate = chapter.gate;
    const bot = D.getBot(gate.botId, gate.rating);
    return new GameScreen({
      mode: 'bot',
      botId: bot.id,
      botRating: bot.rating,
      playerColor: 'w',
      timeId: gate.timeId || '10+0',
      unrated: true,
      training: true,
      examChapterId: chapterId
    });
  };

  App.openBonusExam = function (botId) {
    const bot = D.getBot(botId);
    if (!bot) return null;
    const body = `
      <div class="exam-start-card bonus">
        <div class="es-kicker">${App.icon('star', 15)} Бонусное испытание</div>
        <h2>${esc(bot.name)}</h2>
        <p class="es-sub">Финальный босс курса. Победа здесь не открывает главы — это проверка мастерства.</p>
        <div class="es-bot">
          <span class="es-avatar">${App.botAvatar(bot)}</span>
          <span class="es-bot-info"><b>${esc(bot.name)}</b><small>${bot.rating} рейтинг · ${esc(bot.tag || '')}</small></span>
          ${App.flag(bot.country, 18)}
        </div>
        <div class="es-rules">
          <div>${App.icon('info', 15)} Товарищеская партия без рейтинга.</div>
          <div>${App.icon('crown', 15)} Подсказки и отмена доступны.</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary btn-sm" data-act="exam-start-bonus" data-bot="${bot.id}">${App.icon('play', 16)} Играть</button>
        </div>
      </div>`;
    return App.showModal({ body, panelClass: 'exam-start-modal', closable: true, ariaLabel: 'Бонусное испытание' });
  };

  App.startBonusGame = function (botId) {
    const bot = D.getBot(botId);
    if (!bot) return null;
    return new GameScreen({
      mode: 'bot',
      botId: bot.id,
      botRating: bot.rating,
      playerColor: 'w',
      timeId: '10+0',
      unrated: true,
      training: true
    });
  };

  App.refreshOpenBoards = function () {
    try {
      if (App.ui.gameScreen && App.ui.gameScreen.renderAll) App.ui.gameScreen.renderAll(false);
      if (App.ui.activePuzzle && App.ui.activePuzzle.refreshBoard) App.ui.activePuzzle.refreshBoard(false);
      if (App._lesson && App._lesson.screen && App._lesson.refreshBoard) App._lesson.refreshBoard(false);
      if (App._analysis && App._analysis.refresh) App._analysis.refresh();
    } catch (e) { console.warn('refresh boards', e); }
  };

  // If app.js finished booting before this file was evaluated, start the clock loop now.
  if (App.ui && App.ui.booted) App.startClockLoop();
})(window);
