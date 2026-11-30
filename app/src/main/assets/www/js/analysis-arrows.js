/* Gambit Chess — analysis arrow helpers.
   Threat arrows are pure board analysis, so they can be recalculated for every
   reviewed position without asking the engine or keeping stale state. */
(function (global) {
  'use strict';

  const C = global.ChessEngine;
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const BEST_COLOR = '#81b64c';
  const THREAT_COLOR = '#e85a51';

  // Arrow colours follow the board theme (see App.arrowColor).
  function arrowColor(kind, fallback) {
    const app = global.App;
    return (app && typeof app.arrowColor === 'function') ? app.arrowColor(kind) : fallback;
  }
  const MAX_THREATS = 4;

  function opposite(color) {
    return color === 'w' ? 'b' : 'w';
  }

  // Return red arrows for pieces of the side to move that the side which just
  // moved can win. The probe is a clone with the side flipped, so pinned
  // attackers and illegal captures are filtered out by the normal move rules.
  function threats(game, options) {
    if (!C || !game || game.status()) return [];
    const side = game.turn();
    const enemy = opposite(side);
    const probe = game.clone();
    const oldSide = probe.side;
    const oldEp = probe.ep;
    probe.side = enemy === 'w' ? 0 : 8;
    probe.ep = -1;
    let moves = [];
    try {
      moves = probe.generateMoves({ legal: true });
    } catch (e) {
      moves = [];
    } finally {
      probe.side = oldSide;
      probe.ep = oldEp;
    }

    const byVictim = new Map();
    for (const move of moves) {
      if (!move.captured) continue;
      if (move.flags & 2) continue; // en passant is not a useful arrow target
      const victim = game.get(move.to);
      const attacker = game.get(move.from);
      if (!victim || !attacker) continue;
      if (victim.color !== side || victim.type === 'k') continue;
      if (attacker.color !== enemy) continue;
      const victimValue = VALUE[victim.type] || 0;
      const attackerValue = VALUE[attacker.type] || 0;
      if (victimValue < 3) continue; // pawn pokes are too noisy
      const defended = game.isSquareAttacked(move.to, side === 'w' ? 0 : 8);
      const gain = victimValue - attackerValue;
      if (defended && gain <= 0) continue;
      const score = victimValue * 10 - attackerValue + (defended ? 0 : 8);
      const entry = { from: attacker.square, to: victim.square, color: arrowColor('threat', THREAT_COLOR), score };
      const previous = byVictim.get(victim.square);
      if (!previous || score > previous.score) byVictim.set(victim.square, entry);
    }

    return Array.from(byVictim.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Number(options && options.limit) || MAX_THREATS))
      .map(({ from, to, color }) => ({ from, to, color }));
  }

  function bestFromReview(review, ply) {
    const pos = review && review.positions && review.positions[ply];
    if (!pos || !pos.bestMove) return null;
    return { from: pos.bestMove.slice(0, 2), to: pos.bestMove.slice(2, 4), color: arrowColor('best', BEST_COLOR) };
  }

  // A green best-move arrow and a red threat arrow can point along the same
  // edge. If the best move captures the threatening piece, the edges are
  // reversed; keeping only the green arrow avoids a muddy double line.
  function merge(best, threatArrows) {
    const out = [];
    const seen = new Set();
    for (const arrow of [best].concat(threatArrows || [])) {
      if (!arrow || !arrow.from || !arrow.to) continue;
      const key = arrow.from + arrow.to;
      const reverse = arrow.to + arrow.from;
      if (seen.has(key) || seen.has(reverse)) continue;
      seen.add(key);
      out.push(arrow);
    }
    return out;
  }

  global.ChessyAnalysisArrows = {
    threats,
    bestFromReview,
    merge,
    colors: { best: BEST_COLOR, threat: THREAT_COLOR },
    maxThreats: MAX_THREATS
  };
})(window);
