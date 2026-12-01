/* Chessy — local game-review core: positions, Expected Points, classification,
   accuracy and Russian coach templates.  Pure functions only; the UI and the
   native Stockfish bridge live in review.js. */
(function (global) {
  'use strict';

  const C = global.ChessEngine;
  const MATE_CP = 10000;

  const CATEGORIES = {
    brilliant: { id: 'brilliant', label: 'Блестящий', short: '!!', tone: 'brilliant' },
    great: { id: 'great', label: 'Сильный', short: '!', tone: 'great' },
    best: { id: 'best', label: 'Лучший', short: '★', tone: 'best' },
    excellent: { id: 'excellent', label: 'Превосходный', short: '👍', tone: 'excellent' },
    good: { id: 'good', label: 'Хороший', short: '✓', tone: 'good' },
    book: { id: 'book', label: 'Дебют', short: '📖', tone: 'book' },
    inaccuracy: { id: 'inaccuracy', label: 'Неточность', short: '?!', tone: 'inaccuracy' },
    mistake: { id: 'mistake', label: 'Ошибка', short: '?', tone: 'mistake' },
    miss: { id: 'miss', label: 'Промах', short: '✕', tone: 'miss' },
    blunder: { id: 'blunder', label: 'Зевок', short: '??', tone: 'blunder' }
  };
  const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  const PRESETS = {
    weak: { id: 'weak', label: 'Экономичный', depth: 12, multipv: 2, movetime: 0 },
    medium: { id: 'medium', label: 'Сбалансированный', depth: 16, multipv: 3, movetime: 0 },
    powerful: { id: 'powerful', label: 'Производительный', depth: 20, multipv: 3, movetime: 0 },
    fast: { id: 'fast', label: 'Быстрый', depth: 14, multipv: 2, movetime: 0 },
    balanced: { id: 'medium', label: 'Сбалансированный', depth: 16, multipv: 3, movetime: 0 }
  };

  const PIECE_RU = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
  const PIECE_RU_ACC = { p: 'пешку', n: 'коня', b: 'слона', r: 'ладью', q: 'ферзя', k: 'короля' };
  let commentTemplates = null;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function buildPositions(moves) {
    const game = new C.Chess();
    const positions = [{
      ply: 0,
      fen: game.fen(),
      side: game.turn(),
      san: null,
      uci: null,
      last: null,
      terminal: game.status()
    }];
    const uciMoves = [];
    const list = moves || [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const m = typeof item === 'string' ? game.move(item) : game.move(item.uci || item);
      if (!m) break;
      const uci = m.uci || (m.from + m.to + (m.promotion || ''));
      uciMoves.push(uci);
      positions.push({
        ply: i + 1,
        fen: game.fen(),
        side: game.turn(),
        san: m.san,
        uci,
        last: m,
        terminal: game.status()
      });
    }
    return { positions, uciMoves };
  }

  function reviewMatchesMoves(review, moves) {
    if (!review || review.version !== 3 || review.incomplete) return false;
    const built = buildPositions(moves || []);
    const signature = built.uciMoves.join(' ');
    return review.moveSignature ? review.moveSignature === signature
      : review.moveCount === built.uciMoves.length && review.lastUci === (built.uciMoves[built.uciMoves.length - 1] || '');
  }

  let bookPrefixes = null;
  function getBookPrefixes() {
    if (bookPrefixes) return bookPrefixes;
    bookPrefixes = new Set();
    const book = global.ChessyOpeningBook;
    const lines = book && Array.isArray(book.lines) ? book.lines : [];
    for (const line of lines) {
      if (!Array.isArray(line)) continue;
      for (let i = 1; i <= line.length; i++) {
        bookPrefixes.add(line.slice(0, i).join(' '));
      }
    }
    return bookPrefixes;
  }

  function isBookMove(uciMoves, ply) {
    if (!uciMoves || ply < 1 || ply > uciMoves.length) return false;
    return getBookPrefixes().has(uciMoves.slice(0, ply).join(' '));
  }

  function requiredPositionPlys(positions, uciMoves, record) {
    const required = new Set();
    const mode = record && record.mode === 'local' ? 'local' : 'bot';
    const playerColor = (record && record.playerColor) || 'w';
    for (let ply = 1; ply < positions.length; ply++) {
      const pos = positions[ply];
      const mover = pos.last && pos.last.color ? pos.last.color : (ply % 2 ? 'w' : 'b');
      if ((mode !== 'local' && mover !== playerColor) || isBookMove(uciMoves, ply)) continue;
      required.add(ply - 1);
      required.add(ply);
    }
    return required;
  }

  function scoreToWhite(entry, sideToMove) {
    if (!entry) return { cp: 0, mate: null, type: 'cp' };
    const sign = sideToMove === 'w' ? 1 : -1;
    if (entry.scoreType === 'mate') {
      const mate = Number(entry.score) * sign;
      let cp;
      if (mate > 0) cp = MATE_CP - Math.min(999, mate * 10);
      else if (mate < 0) cp = -MATE_CP + Math.min(999, -mate * 10);
      else cp = 0;
      return { cp, mate, type: 'mate' };
    }
    return { cp: Number(entry.score || 0) * sign, mate: null, type: 'cp' };
  }

  function cpToEp(cp) {
    if (cp >= MATE_CP - 1000) return 1;
    if (cp <= -MATE_CP + 1000) return 0;
    return 1 / (1 + Math.pow(10, -cp / 400));
  }

  function epForColor(epWhite, color) {
    return color === 'w' ? epWhite : 1 - epWhite;
  }

  function moveAccuracy(loss) {
    return clamp(103.16 * Math.exp(-4 * clamp(loss, 0, 1)) - 3.17, 0, 100);
  }

  function classify(loss) {
    if (loss === 0) return CATEGORIES.best;
    if (loss <= 0.02) return CATEGORIES.excellent;
    if (loss <= 0.05) return CATEGORIES.good;
    if (loss <= 0.10) return CATEGORIES.inaccuracy;
    if (loss <= 0.20) return CATEGORIES.mistake;
    return CATEGORIES.blunder;
  }

  // Chess.com-style special moves. These need more than the EP loss, so they
  // stay out of classify() and are only used by computeReview().
  function isSacrifice(ctx) {
    const last = ctx && ctx.last;
    const reply = ctx && ctx.replyMove;
    if (!last || !reply || !last.piece || !last.to) return false;
    if (last.piece === 'p' || last.piece === 'k') return false;
    if (reply.to !== last.to || reply.captured !== last.piece) return false;
    const movedValue = PIECE_VALUE[last.piece] || 0;
    const capturedValue = PIECE_VALUE[last.captured] || 0;
    return movedValue > capturedValue;
  }

  function isMissedChance(ctx) {
    if (!ctx || ctx.rawLoss < 0.12 || ctx.beforeEp < 0.68) return false;
    const before = ctx.before;
    if (!before || !Array.isArray(before.multipv) || !before.multipv.length) return false;
    const best = before.multipv[0];
    const sc = scoreToWhite(best, before.side || 'w');
    const winningMate = sc.type === 'mate' && (ctx.mover === 'w' ? sc.mate > 0 : sc.mate < 0);
    const bestMove = ctx.bestMove;
    const missedCapture = !!(bestMove && bestMove.captured);
    if (!winningMate && !missedCapture) return false;
    // The chance was there before the move and the advantage actually slipped.
    return ctx.afterEp < 0.80 && (ctx.beforeEp - ctx.afterEp) >= 0.12;
  }

  function classifyMove(ctx) {
    if (!ctx) return null;
    if (ctx.book) return CATEGORIES.book;
    const loss = ctx.loss;
    if (loss == null) return null;
    const swing = Math.abs((ctx.afterEp || 0) - (ctx.beforeEp || 0));
    if (loss <= 0.02 && ctx.afterEp >= 0.55 && isSacrifice(ctx)) return CATEGORIES.brilliant;
    if (loss <= 0.02 && (ctx.weight >= 2 || (ctx.weight >= 1.5 && swing >= 0.18))) return CATEGORIES.great;
    if (isMissedChance(ctx)) return CATEGORIES.miss;
    return classify(loss);
  }

  function formatEvalWhite(pos) {
    if (!pos) return '0.0';
    if (pos.terminal === 'checkmate') return '#';
    if (pos.scoreType === 'mate') {
      const n = Math.abs(pos.mateWhite == null ? 0 : pos.mateWhite);
      return (pos.mateWhite > 0 ? '+#' : '−#') + (n || 1);
    }
    const cp = Number(pos.cpWhite || 0);
    const p = Math.abs(cp) / 100;
    return (cp > 0 ? '+' : cp < 0 ? '−' : '') + p.toFixed(1);
  }

  function evalCpWhite(pos) {
    if (!pos) return 0;
    if (pos.terminal === 'checkmate') return pos.cpWhite;
    if (pos.scoreType === 'mate') return pos.cpWhite;
    return Number(pos.cpWhite || 0);
  }

  function terminalEval(pos) {
    if (!pos.terminal) return null;
    const side = pos.side || 'w';
    if (pos.terminal === 'checkmate') {
      return {
        epWhite: side === 'w' ? 0 : 1,
        cpWhite: side === 'w' ? -MATE_CP : MATE_CP,
        mateWhite: side === 'w' ? -1 : 1,
        scoreType: 'mate',
        score: 0,
        bestMove: '',
        depth: 0,
        terminal: 'checkmate'
      };
    }
    return {
      epWhite: 0.5,
      cpWhite: 0,
      mateWhite: null,
      scoreType: 'cp',
      score: 0,
      bestMove: '',
      depth: 0,
      terminal: pos.terminal
    };
  }

  function resultEval(pos, result) {
    const term = terminalEval(pos);
    if (term) return term;
    if (!result || !Array.isArray(result.multipv) || !result.multipv.length) {
      return {
        epWhite: 0.5,
        cpWhite: 0,
        mateWhite: null,
        scoreType: 'cp',
        score: 0,
        bestMove: '',
        depth: 0,
        missing: true
      };
    }
    const best = result.multipv[0];
    const sc = scoreToWhite(best, pos.side);
    return {
      epWhite: cpToEp(sc.cp),
      cpWhite: sc.cp,
      mateWhite: sc.mate,
      scoreType: sc.type,
      score: Number(best.score || 0),
      bestMove: result.bestMove || '',
      depth: Number(result.depth || 0),
      multipv: result.multipv,
      missing: false
    };
  }

  function uciToSan(fen, uci) {
    if (!fen || !uci || uci === '(none)' || uci === '0000') return '';
    try {
      const g = new C.Chess(fen);
      const m = g.move(uci);
      return m ? m.san : '';
    } catch (e) {
      return '';
    }
  }

  function uciToMove(fen, uci) {
    if (!fen || !uci || uci === '(none)' || uci === '0000') return null;
    try {
      const g = new C.Chess(fen);
      return g.move(uci);
    } catch (e) {
      return null;
    }
  }

  function criticalWeight(before, mover) {
    if (!before || !Array.isArray(before.multipv) || before.multipv.length < 2) return 1;
    const best = before.multipv[0];
    const second = before.multipv[1];
    const bestEp = epForColor(cpToEp(scoreToWhite(best, before.side || 'w').cp), mover);
    const secondEp = epForColor(cpToEp(scoreToWhite(second, before.side || 'w').cp), mover);
    const spread = Math.max(0, bestEp - secondEp);
    if (spread > 0.30) return 2;
    if (spread > 0.15) return 1.5;
    return 1;
  }

  function moveNumber(ply) {
    return Math.ceil(ply / 2) + (ply % 2 ? '.' : '…');
  }

  function subjectFor(mover, mode, playerColor) {
    if (mode === 'bot') return mover === playerColor ? 'Вы' : 'Соперник';
    return mover === 'w' ? 'Белые' : 'Чёрные';
  }

  function moveSubjectFor(mover, mode, playerColor) {
    if (mode === 'bot') return mover === playerColor ? 'Ваш ход' : 'Ход соперника';
    return mover === 'w' ? 'Ход белых' : 'Ход чёрных';
  }

  function opponentFor(mover, mode, playerColor) {
    if (mode === 'bot') return mover === playerColor ? 'Соперник' : 'Вы';
    return mover === 'w' ? 'Чёрные' : 'Белые';
  }

  function categoryWord(category) {
    switch (category) {
      case 'book': return 'Дебютный ход';
      case 'brilliant': return 'Блестящий ход';
      case 'great': return 'Сильный ход';
      case 'best': return 'Лучший ход';
      case 'excellent': return 'Превосходный ход';
      case 'good': return 'Хороший ход';
      case 'inaccuracy': return 'Неточность';
      case 'mistake': return 'Ошибка';
      case 'miss': return 'Упущенная возможность';
      case 'blunder': return 'Зевок';
      default: return 'Ход';
    }
  }

  function buildComment(move, ctx) {
    if (!move) return '';
    if (!commentTemplates) return '';
    if (move.category === 'book') return commentTemplates.book || '';
    const subject = subjectFor(move.color, ctx.mode, ctx.playerColor);
    const moveSubject = moveSubjectFor(move.color, ctx.mode, ctx.playerColor);
    const opponent = opponentFor(move.color, ctx.mode, ctx.playerColor);
    const categoryLower = String(move.categoryLabel || '').charAt(0).toLowerCase()
      + String(move.categoryLabel || '').slice(1);
    const fill = (template, values) => String(template || '').replace(/\{(\w+)\}/g,
      (_, key) => values[key] == null ? '' : String(values[key]));

    function moveIdea(san, capture, givesCheck) {
      if (capture) return fill(commentTemplates.captureIdea, { capture: PIECE_RU_ACC[capture] });
      if (givesCheck) return commentTemplates.checkIdea || '';
      return commentTemplates.positionIdea || '';
    }

    if (move.category === 'inaccuracy' || move.category === 'mistake' || move.category === 'miss' || move.category === 'blunder') {
      let text = fill(commentTemplates.error, { moveSubject, san: move.san, category: categoryLower });
      if (move.replyCapture) {
        text += fill(commentTemplates.replyCapture, { opponent, replySan: move.replySan,
          capture: PIECE_RU_ACC[move.replyCapture] });
      } else if (move.replyGivesCheck) {
        text += fill(commentTemplates.replyCheck, { opponent, replySan: move.replySan });
      } else if (move.replySan) {
        text += fill(commentTemplates.reply, { opponent, replySan: move.replySan });
      }
      if (move.bestSan && move.bestSan !== move.san) {
        const bestReason = moveIdea(move.bestSan, move.bestCapture, move.bestGivesCheck);
        text += fill(commentTemplates.better, { bestSan: move.bestSan, bestReason: bestReason || '' });
      }
      return text;
    }

    if (move.category === 'brilliant' || move.category === 'great') {
      const idea = moveIdea(move.san, move.captured, move.givesCheck);
      return fill(commentTemplates[move.category] || commentTemplates.best,
        { moveSubject, san: move.san, idea });
    }
    if (move.category === 'good' && move.bestSan && move.bestSan !== move.san) {
      const bestReason = moveIdea(move.bestSan, move.bestCapture, move.bestGivesCheck);
      return fill(commentTemplates.goodWithAlternative, { moveSubject, san: move.san, bestSan: move.bestSan,
        bestReason: bestReason || '' });
    }
    if (move.category === 'best' || move.category === 'excellent') {
      const idea = moveIdea(move.san, move.captured, move.givesCheck);
      return fill(commentTemplates.best, { moveSubject, san: move.san, idea });
    }
    return '';
  }

  function setCommentTemplates(value) {
    commentTemplates = value || null;
  }

  function computeReview(opts) {
    const o = opts || {};
    const positions = o.positions || [];
    const uciMoves = o.uciMoves || [];
    const results = o.results || {};
    const record = o.record || null;
    const preset = PRESETS[o.preset] || PRESETS.medium;
    const mode = record && record.mode === 'local' ? 'local' : 'bot';
    const playerColor = (record && record.playerColor) || o.playerColor || 'w';
    const resultToken = (record && record.result) || o.result || '*';
    const requiredPlys = requiredPositionPlys(positions, uciMoves, record || { mode, playerColor });

    const positionEvals = [];
    let incomplete = false;
    for (const pos of positions) {
      const result = results[pos.ply] || (o.resultsByPly && o.resultsByPly.get ? o.resultsByPly.get(pos.ply) : null);
      const ev = resultEval(pos, result);
      if (ev.missing && requiredPlys.has(pos.ply)) incomplete = true;
      ev.ply = pos.ply;
      ev.side = pos.side;
      ev.fen = pos.fen;
      ev.terminal = pos.terminal || null;
      ev.display = formatEvalWhite(ev);
      positionEvals.push(ev);
    }

    const moves = [];
    const counts = { w: {}, b: {} };
    for (let i = 1; i < positions.length; i++) {
      const pos = positions[i];
      const last = pos.last;
      if (!last) continue;
      const mover = last.color || (i % 2 === 1 ? 'w' : 'b');
      const before = positionEvals[i - 1];
      const after = positionEvals[i];
      const epBefore = epForColor(before.epWhite, mover);
      const epAfter = epForColor(after.epWhite, mover);
      const rawLoss = Math.max(0, epBefore - epAfter);
      const book = isBookMove(uciMoves, i);
      const reviewed = mode === 'local' || mover === playerColor;
      const evaluated = !before.missing && !after.missing;
      const loss = book ? 0 : (reviewed && evaluated ? rawLoss : null);
      const accuracy = book || !reviewed || !evaluated ? null : moveAccuracy(loss);
      const weight = book || !reviewed || !evaluated ? 0 : criticalWeight(before, mover);

      const bestMove = uciToMove(before.fen, before.bestMove);
      const bestSan = uciToSan(before.fen, before.bestMove);
      const bestCapture = bestMove && bestMove.captured ? bestMove.captured : null;
      const replyMove = uciToMove(after.fen, after.bestMove);
      const replySan = replyMove ? replyMove.san : '';
      const category = reviewed
        ? (evaluated || book
          ? classifyMove({ book, loss, rawLoss, before, after, beforeEp: epBefore, afterEp: epAfter,
            weight, mover, last, bestMove, replyMove })
          : null)
        : null;
      const move = {
        ply: i,
        san: pos.san,
        uci: last.uci,
        color: mover,
        reviewed,
        category: category ? category.id : null,
        categoryLabel: category ? category.label : '',
        categoryShort: category ? category.short : '',
        tone: category ? category.tone : '',
        loss,
        rawLoss,
        accuracy,
        weight,
        epBefore,
        epAfter,
        bestMove: before.bestMove || '',
        bestSan,
        bestCapture,
        bestGivesCheck: !!(bestMove && /[+#]$/.test(bestMove.san)),
        replySan,
        replyCapture: replyMove && replyMove.captured ? replyMove.captured : null,
        replyGivesCheck: !!(replyMove && /[+#]$/.test(replyMove.san)),
        captured: last.captured || null,
        givesCheck: /[+#]$/.test(last.san),
        promotion: last.promotion || null,
        evalBefore: formatEvalWhite(before),
        evalAfter: formatEvalWhite(after),
        comment: ''
      };
      move.comment = category ? buildComment(move, { mode, playerColor }) : '';
      moves.push(move);
      if (category && (reviewed || book)) counts[mover][category.id] = (counts[mover][category.id] || 0) + 1;
    }

    function accuracyFor(color) {
      const list = moves.filter((m) => m.color === color && m.reviewed && m.category !== 'book');
      if (!list.length) return null;
      let sum = 0, wsum = 0;
      for (const m of list) {
        sum += m.accuracy * m.weight;
        wsum += m.weight;
      }
      return wsum ? Math.round(sum / wsum) : null;
    }

    let winnerColor = null;
    let loserColor = null;
    if (resultToken === '1-0') { winnerColor = 'w'; loserColor = 'b'; }
    else if (resultToken === '0-1') { winnerColor = 'b'; loserColor = 'w'; }

    const errorRank = (m) => m.loss;
    const bestRank = (m) => (m.weight * 10) - m.loss;
    const allErrors = moves
      .filter((m) => m.category === 'inaccuracy' || m.category === 'mistake'
        || m.category === 'miss' || m.category === 'blunder')
      .sort((a, b) => errorRank(b) - errorRank(a));
    const allBest = moves
      .filter((m) => m.category === 'brilliant' || m.category === 'great'
        || m.category === 'best' || m.category === 'excellent')
      .sort((a, b) => bestRank(b) - bestRank(a));

    const errors = (loserColor ? allErrors.filter((m) => m.color === loserColor) : allErrors).slice(0, 3);
    const best = (winnerColor ? allBest.filter((m) => m.color === winnerColor) : allBest).slice(0, 2);

    return {
      version: 3,
      gameId: o.gameId || (record && record.id) || '',
      createdAt: o.createdAt || Date.now(),
      updatedAt: Date.now(),
      engine: o.engine || 'Stockfish 19 Light · NNUE',
      preset: preset.id,
      depth: o.depth || preset.depth,
      multipv: Number(o.multipv) || preset.multipv,
      movetime: o.movetime || preset.movetime,
      powerNps: Number(o.powerNps || 0),
      moveCount: uciMoves.length,
      lastUci: uciMoves[uciMoves.length - 1] || '',
      moveSignature: uciMoves.join(' '),
      result: resultToken,
      mode,
      playerColor,
      positions: positionEvals,
      moves,
      accuracy: { w: accuracyFor('w'), b: accuracyFor('b') },
      counts,
      keyMoments: { errors, best, allErrors, allBest },
      incomplete
    };
  }

  function effectivePreset(requested, positionCount) {
    const selected = PRESETS[requested] || PRESETS.medium;
    const preset = Object.assign({}, selected);
    if (requested === 'balanced') preset.id = 'medium';
    if (positionCount > 160 && preset.depth > 14) preset.depth = 14;
    return preset;
  }

  // The evaluation graph is drawn inside a 320-unit-wide viewBox, with the
  // plot between GRAPH_X0 and GRAPH_X1. The SVG stretches to the element
  // (preserveAspectRatio="none"), so a raw pixel ratio is not the ply: map the
  // click into viewBox units first, then into the plot range. Taps on the
  // padding at either edge clamp to ply 0 / total instead of drifting a move.
  const GRAPH_W = 320;
  const GRAPH_X0 = 8;
  const GRAPH_X1 = 312;

  function graphPlyAt(clientX, left, width, total) {
    if (!(width > 0) || !(total > 0)) return 0;
    const vx = (clientX - left) / width * GRAPH_W;
    const ply = Math.round((vx - GRAPH_X0) / (GRAPH_X1 - GRAPH_X0) * total);
    return Math.max(0, Math.min(total, ply));
  }

  function profileForNps(nps) {
    const id = nps < 200000 ? 'weak' : (nps <= 800000 ? 'medium' : 'powerful');
    return Object.assign({ nps }, PRESETS[id]);
  }

  // Text for the review card. A profile with nps = 0 (no native bridge, or a
  // benchmark that failed/timed out) means "not measured" and must never be
  // rendered as "0 тыс. узл/с".
  function powerProfileText(profile) {
    if (!profile) return 'Профиль мощности будет определён автоматически';
    const label = (PRESETS[profile.id] || PRESETS.medium).label;
    const nps = Number(profile.nps);
    if (profile.benchmarkFailed || !Number.isFinite(nps) || nps <= 0) {
      return `Профиль: ${label} · скорость не определена`;
    }
    return `Профиль: ${label} · ${Math.round(nps / 1000)} тыс. узл/с`;
  }

  global.ChessyReviewCore = {
    CATEGORIES,
    PRESETS,
    MATE_CP,
    PIECE_RU,
    PIECE_RU_ACC,
    buildPositions,
    reviewMatchesMoves,
    isBookMove,
    requiredPositionPlys,
    scoreToWhite,
    cpToEp,
    epForColor,
    moveAccuracy,
    classify,
    classifyMove,
    formatEvalWhite,
    evalCpWhite,
    terminalEval,
    resultEval,
    uciToSan,
    uciToMove,
    criticalWeight,
    moveNumber,
    buildComment,
    setCommentTemplates,
    computeReview,
    effectivePreset,
    profileForNps,
    powerProfileText,
    GRAPH_W,
    GRAPH_X0,
    GRAPH_X1,
    graphPlyAt
  };
})(window);
