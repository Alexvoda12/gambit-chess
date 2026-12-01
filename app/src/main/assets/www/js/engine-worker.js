/* Gambit Chess — background engine worker.

   Runs the pure-JS search off the main thread for bot replies, the analysis
   suggestion arrow and the browser game review. Messages are answered with the
   same id they were sent with, so several workers can be used at once.

   Request:  { type: 'search' | 'hint', id, fen, rating, time, deterministic }
   Response: { id, ok, uci, from, to, promotion, score, depth, nodes, time } */
'use strict';

importScripts('engine.js');

self.onmessage = function (event) {
  const data = event.data || {};
  if (data.type !== 'hint' && data.type !== 'search') return;
  const id = data.id;
  try {
    const engine = new self.ChessEngine.Engine();
    const result = engine.findBestMove(data.fen, data.rating || 2800, {
      time: data.time || 500,
      deterministic: !!data.deterministic
    });
    if (!result || !result.move) {
      self.postMessage({ id, ok: false });
      return;
    }
    const move = result.move;
    const from = self.ChessEngine.util.squareName(move.from);
    const to = self.ChessEngine.util.squareName(move.to);
    const promotion = move.promotion ? 'pnbrqk'[(move.promotion & 7) - 1] : '';
    self.postMessage({
      id,
      ok: true,
      fen: data.fen,
      uci: from + to + promotion,
      from,
      to,
      promotion,
      score: result.score,
      depth: result.depth,
      nodes: result.nodes,
      time: result.time
    });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
