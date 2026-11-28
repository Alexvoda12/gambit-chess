/* Gambit Chess — background engine worker for hints. */
'use strict';

importScripts('engine.js');

self.onmessage = function (event) {
  const data = event.data || {};
  if (data.type !== 'hint') return;
  const id = data.id;
  try {
    const engine = new self.ChessEngine.Engine();
    const result = engine.findBestMove(data.fen, data.rating || 2800, { time: data.time || 500 });
    if (!result || !result.move) {
      self.postMessage({ id, ok: false });
      return;
    }
    const move = result.move;
    self.postMessage({
      id,
      ok: true,
      fen: data.fen,
      from: self.ChessEngine.util.squareName(move.from),
      to: self.ChessEngine.util.squareName(move.to),
      promotion: move.promotion ? 'pnbrqk'[(move.promotion & 7) - 1] : '',
      score: result.score,
      depth: result.depth
    });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
