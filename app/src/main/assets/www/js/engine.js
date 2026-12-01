/* Gambit Chess — complete offline chess rules + engine.
   Original implementation, no external dependencies. */
(function (global) {
  'use strict';

  const EMPTY = 0, PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  const BLACK = 8;
  const WHITE = 0;
  const MATE = 100000;
  const FLAG_DOUBLE = 1, FLAG_EP = 2, FLAG_CASTLE_K = 4, FLAG_CASTLE_Q = 8;
  const FILES = 'abcdefgh';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33];
  const KING_OFFSETS = [-17, -16, -15, -1, 1, 15, 16, 17];
  const BISHOP_DIRS = [-17, -15, 15, 17];
  const ROOK_DIRS = [-16, -1, 1, 16];
  const QUEEN_DIRS = BISHOP_DIRS.concat(ROOK_DIRS);

  function colorOf(piece) { return piece >= BLACK ? BLACK : WHITE; }
  function typeOf(piece) { return piece & 7; }
  function isWhite(piece) { return piece > 0 && piece < BLACK; }
  function isBlack(piece) { return piece >= BLACK; }
  function isPiece(piece) { return piece !== EMPTY; }
  function sq(file, row) { return file + row * 16; }
  function rowOf(square) { return square >> 4; }
  function fileOf(square) { return square & 7; }
  function onBoard(square) { return (square & 0x88) === 0; }
  function squareName(square) { return FILES[fileOf(square)] + (8 - rowOf(square)); }
  function parseSquare(name) {
    if (typeof name !== 'string' || name.length !== 2) return -1;
    const f = FILES.indexOf(name[0]);
    // Validate the rank character directly: parseInt('x') is NaN, and NaN
    // passes every < / > check, so a non-digit rank used to leak NaN.
    const digit = name.charCodeAt(1) - 48; // '1' -> 1 ... '8' -> 8
    if (f < 0 || digit < 1 || digit > 8) return -1;
    return sq(f, 8 - digit);
  }
  function mirror(square) { return sq(fileOf(square), 7 - rowOf(square)); }

  function pieceToChar(p) {
    const chars = ' pnbrqk';
    const c = chars[typeOf(p)];
    return p >= BLACK ? c : c.toUpperCase();
  }
  function charToPiece(ch) {
    const lower = ch.toLowerCase();
    const idx = ' pnbrqk'.indexOf(lower);
    if (idx <= 0) return EMPTY;
    return ch === lower ? idx | BLACK : idx;
  }

  class Chess {
    constructor(fen) {
      this.board = new Int8Array(128);
      this.history = [];
      this.undoStack = [];
      this.kingSq = [-1, -1];
      this.load(fen || START_FEN);
    }

    load(fen) {
      this.board.fill(0);
      this.kingSq = [-1, -1];
      const parts = String(fen).trim().split(/\s+/);
      const rows = parts[0].split('/');
      if (rows.length !== 8) throw new Error('Invalid FEN');
      for (let r = 0; r < 8; r++) {
        let f = 0;
        for (const ch of rows[r]) {
          if (/\d/.test(ch)) { f += parseInt(ch, 10); }
          else {
            const piece = charToPiece(ch);
            if (!piece) throw new Error('Invalid FEN piece: ' + ch);
            const s = sq(f, r);
            this.board[s] = piece;
            if (typeOf(piece) === KING) this.kingSq[colorOf(piece) === WHITE ? 0 : 1] = s;
            f++;
          }
        }
        if (f !== 8) throw new Error('Invalid FEN row');
      }
      this.side = parts[1] === 'b' ? BLACK : WHITE;
      this.castling = { K: false, Q: false, k: false, q: false };
      const rights = parts[2] || '-';
      if (rights !== '-') {
        for (const c of rights) if (c in this.castling) this.castling[c] = true;
      }
      this.ep = parts[3] && parts[3] !== '-' ? parseSquare(parts[3]) : -1;
      this.halfmove = parts[4] ? parseInt(parts[4], 10) : 0;
      this.fullmove = parts[5] ? parseInt(parts[5], 10) : 1;
      this.history = [];
      this.undoStack = [];
      this.positionKeys = [this.positionKey()];
      return this;
    }

    clone() {
      const c = new Chess(this.fen());
      c.history = this.history.map((m) => Object.assign({}, m));
      c.positionKeys = this.positionKeys.slice();
      return c;
    }

    fen() {
      let out = '';
      for (let r = 0; r < 8; r++) {
        let empty = 0;
        for (let f = 0; f < 8; f++) {
          const p = this.board[sq(f, r)];
          if (!p) empty++;
          else {
            if (empty) { out += empty; empty = 0; }
            out += pieceToChar(p);
          }
        }
        if (empty) out += empty;
        if (r < 7) out += '/';
      }
      let rights = '';
      if (this.castling.K) rights += 'K';
      if (this.castling.Q) rights += 'Q';
      if (this.castling.k) rights += 'k';
      if (this.castling.q) rights += 'q';
      return out + ' ' + (this.side === WHITE ? 'w' : 'b') + ' ' + (rights || '-') + ' ' +
        (this.ep >= 0 ? squareName(this.ep) : '-') + ' ' + this.halfmove + ' ' + this.fullmove;
    }

    positionKey() {
      return this.fen().split(' ').slice(0, 4).join(' ');
    }

    turn() { return this.side === WHITE ? 'w' : 'b'; }

    get(square) {
      const s = typeof square === 'string' ? parseSquare(square) : square;
      if (!onBoard(s)) return null;
      const p = this.board[s];
      if (!p) return null;
      return { type: 'pnbrqk'[typeOf(p) - 1], color: p >= BLACK ? 'b' : 'w', square: squareName(s) };
    }

    kingSquare(color) { return this.kingSq[color === 'b' ? 1 : 0]; }

    isSquareAttacked(square, byColor) {
      if (!onBoard(square)) return false;
      const b = this.board;
      // Pawns
      const pawn = PAWN | (byColor === BLACK ? BLACK : WHITE);
      if (byColor === WHITE) {
        for (const d of [15, 17]) {
          const s = square + d;
          if (onBoard(s) && b[s] === pawn) return true;
        }
      } else {
        for (const d of [-15, -17]) {
          const s = square + d;
          if (onBoard(s) && b[s] === pawn) return true;
        }
      }
      // Knights
      const knight = KNIGHT | (byColor === BLACK ? BLACK : WHITE);
      for (const d of KNIGHT_OFFSETS) {
        const s = square + d;
        if (onBoard(s) && b[s] === knight) return true;
      }
      // King
      const king = KING | (byColor === BLACK ? BLACK : WHITE);
      for (const d of KING_OFFSETS) {
        const s = square + d;
        if (onBoard(s) && b[s] === king) return true;
      }
      // Sliders
      for (const d of BISHOP_DIRS) {
        let s = square + d;
        while (onBoard(s)) {
          const p = b[s];
          if (p) {
            if (colorOf(p) === byColor) {
              const t = typeOf(p);
              if (t === BISHOP || t === QUEEN) return true;
            }
            break;
          }
          s += d;
        }
      }
      for (const d of ROOK_DIRS) {
        let s = square + d;
        while (onBoard(s)) {
          const p = b[s];
          if (p) {
            if (colorOf(p) === byColor) {
              const t = typeOf(p);
              if (t === ROOK || t === QUEEN) return true;
            }
            break;
          }
          s += d;
        }
      }
      return false;
    }

    inCheck(color) {
      const col = color === undefined ? this.side : (color === 'b' ? BLACK : color === 'w' ? WHITE : color);
      const k = this.kingSq[col === BLACK ? 1 : 0];
      return k >= 0 && this.isSquareAttacked(k, col === BLACK ? WHITE : BLACK);
    }

    generateMoves(options) {
      const opts = options || {};
      const legalOnly = opts.legal !== false;
      const moves = [];
      const me = this.side;
      const enemy = me === WHITE ? BLACK : WHITE;
      const b = this.board;

      const add = (from, to, flags, promo) => {
        const captured = b[to];
        const piece = b[from];
        const m = {
          from, to, piece,
          color: me === WHITE ? 'w' : 'b',
          captured: captured || 0,
          promotion: promo || 0,
          flags: flags || 0
        };
        moves.push(m);
      };

      for (let s = 0; s < 128; s++) {
        if (s & 0x88) { s += 7; continue; }
        const p = b[s];
        if (!p || colorOf(p) !== me) continue;
        const t = typeOf(p);

        if (t === PAWN) {
          const dir = me === WHITE ? -16 : 16;
          const startRow = me === WHITE ? 6 : 1;
          const promoRow = me === WHITE ? 0 : 7;
          const one = s + dir;
          if (onBoard(one) && !b[one]) {
            if (rowOf(one) === promoRow) {
              for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) add(s, one, 0, pr | (me === WHITE ? 0 : BLACK));
            } else {
              add(s, one, 0);
              const two = s + dir * 2;
              if (rowOf(s) === startRow && !b[two]) add(s, two, FLAG_DOUBLE);
            }
          }
          for (const dc of [-1, 1]) {
            const to = s + dir + dc;
            if (!onBoard(to)) continue;
            if (b[to] && colorOf(b[to]) === enemy) {
              if (rowOf(to) === promoRow) {
                for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) add(s, to, 0, pr | (me === WHITE ? 0 : BLACK));
              } else add(s, to, 0);
            } else if (to === this.ep && !b[to]) {
              add(s, to, FLAG_EP); // en passant
            }
          }
        } else if (t === KNIGHT) {
          for (const d of KNIGHT_OFFSETS) {
            const to = s + d;
            if (!onBoard(to)) continue;
            if (!b[to] || colorOf(b[to]) === enemy) add(s, to, 0);
          }
        } else if (t === BISHOP || t === ROOK || t === QUEEN) {
          const dirs = t === BISHOP ? BISHOP_DIRS : t === ROOK ? ROOK_DIRS : QUEEN_DIRS;
          for (const d of dirs) {
            let to = s + d;
            while (onBoard(to)) {
              if (!b[to]) add(s, to, 0);
              else {
                if (colorOf(b[to]) === enemy) add(s, to, 0);
                break;
              }
              to += d;
            }
          }
        } else if (t === KING) {
          for (const d of KING_OFFSETS) {
            const to = s + d;
            if (!onBoard(to)) continue;
            if (!b[to] || colorOf(b[to]) === enemy) add(s, to, 0);
          }
          // Castling
          if (me === WHITE && s === parseSquare('e1')) {
            if (this.castling.K && !b[sq(5, 7)] && !b[sq(6, 7)] && b[sq(7, 7)] === (ROOK | WHITE) &&
              !this.isSquareAttacked(s, BLACK) && !this.isSquareAttacked(sq(5, 7), BLACK)) add(s, sq(6, 7), FLAG_CASTLE_K);
            if (this.castling.Q && !b[sq(1, 7)] && !b[sq(2, 7)] && !b[sq(3, 7)] && b[sq(0, 7)] === (ROOK | WHITE) &&
              !this.isSquareAttacked(s, BLACK) && !this.isSquareAttacked(sq(3, 7), BLACK)) add(s, sq(2, 7), FLAG_CASTLE_Q);
          } else if (me === BLACK && s === parseSquare('e8')) {
            if (this.castling.k && !b[sq(5, 0)] && !b[sq(6, 0)] && b[sq(7, 0)] === (ROOK | BLACK) &&
              !this.isSquareAttacked(s, WHITE) && !this.isSquareAttacked(sq(5, 0), WHITE)) add(s, sq(6, 0), FLAG_CASTLE_K);
            if (this.castling.q && !b[sq(1, 0)] && !b[sq(2, 0)] && !b[sq(3, 0)] && b[sq(0, 0)] === (ROOK | BLACK) &&
              !this.isSquareAttacked(s, WHITE) && !this.isSquareAttacked(sq(3, 0), WHITE)) add(s, sq(2, 0), FLAG_CASTLE_Q);
          }
        }
      }

      if (!legalOnly) return moves;

      const legal = [];
      const kingIdx = me === WHITE ? 0 : 1;
      for (const m of moves) {
        this.makeMoveInternal(m);
        const k = this.kingSq[kingIdx];
        if (k >= 0 && !this.isSquareAttacked(k, enemy)) legal.push(m);
        this.undoMoveInternal();
      }
      return legal;
    }

    legalMoves() { return this.generateMoves({ legal: true }); }

    moves(options) {
      const opts = options || {};
      let list = this.legalMoves();
      if (opts.square) {
        const s = typeof opts.square === 'string' ? parseSquare(opts.square) : opts.square;
        list = list.filter((m) => m.from === s);
      }
      if (opts.verbose) {
        return list.map((m) => ({
          from: squareName(m.from),
          to: squareName(m.to),
          color: m.color,
          piece: 'pnbrqk'[typeOf(m.piece) - 1],
          captured: m.captured ? 'pnbrqk'[typeOf(m.captured) - 1] : ((m.flags & FLAG_EP) ? 'p' : undefined),
          promotion: m.promotion ? 'pnbrqk'[typeOf(m.promotion) - 1] : undefined,
          flags: this.moveFlags(m)
        }));
      }
      return list.map((m) => this.uci(m));
    }

    moveFlags(m) {
      if (m.flags & FLAG_CASTLE_K) return 'k';
      if (m.flags & FLAG_CASTLE_Q) return 'q';
      if (m.flags & FLAG_EP) return 'e';
      if (m.flags & FLAG_DOUBLE) return 'b';
      if (m.promotion) return 'p';
      if (m.captured) return 'c';
      return 'n';
    }

    uci(m) {
      return squareName(m.from) + squareName(m.to) + (m.promotion ? 'pnbrqk'[typeOf(m.promotion) - 1] : '');
    }

    move(input) {
      let m;
      const legal = this.legalMoves();
      if (typeof input === 'string') {
        const clean = input.replace(/[+#?!]/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O');
        if (clean === 'O-O' || clean === 'O-O-O') {
          m = legal.find((x) => (clean === 'O-O' ? (x.flags & FLAG_CASTLE_K) : (x.flags & FLAG_CASTLE_Q)));
        } else if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(clean)) {
          const from = parseSquare(clean.slice(0, 2));
          const to = parseSquare(clean.slice(2, 4));
          const pr = clean[4] ? 'pnbrqk'.indexOf(clean[4]) + 1 : 0;
          m = legal.find((x) => x.from === from && x.to === to && (!pr || typeOf(x.promotion) === pr));
        } else {
          m = legal.find((x) => this.san(x, false) === input || this.san(x, false) === clean);
        }
      } else if (input && input.from !== undefined) {
        const from = typeof input.from === 'string' ? parseSquare(input.from) : input.from;
        const to = typeof input.to === 'string' ? parseSquare(input.to) : input.to;
        const candidates = legal.filter((x) => x.from === from && x.to === to);
        if (candidates.length) {
          if (candidates[0].promotion) {
            let pr = QUEEN;
            if (typeof input.promotion === 'number') pr = typeOf(input.promotion);
            else if (input.promotion) pr = 'pnbrqk'.indexOf(String(input.promotion).toLowerCase()) + 1;
            m = candidates.find((x) => typeOf(x.promotion) === pr) || candidates.find((x) => typeOf(x.promotion) === QUEEN) || candidates[0];
          } else {
            m = candidates[0];
          }
        }
      }
      if (!m) return null;
      const notation = this.san(m, true);
      const verbose = {
        from: squareName(m.from), to: squareName(m.to),
        color: m.color, piece: 'pnbrqk'[typeOf(m.piece) - 1],
        captured: m.captured ? 'pnbrqk'[typeOf(m.captured) - 1] : ((m.flags & FLAG_EP) ? 'p' : undefined),
        promotion: m.promotion ? 'pnbrqk'[typeOf(m.promotion) - 1] : undefined,
        flags: this.moveFlags(m), san: notation, uci: this.uci(m)
      };
      this.makeMoveInternal(m);
      verbose.after = this.fen();
      verbose.check = this.inCheck();
      verbose.checkmate = this.isCheckmate();
      verbose.stalemate = this.isStalemate();
      this.history.push(verbose);
      this.positionKeys.push(this.positionKey());
      return verbose;
    }

    makeMoveInternal(m) {
      const b = this.board;
      const us = colorOf(m.piece);
      const captured = b[m.to];
      const undo = {
        from: m.from, to: m.to, piece: m.piece, captured, flags: m.flags,
        castling: Object.assign({}, this.castling),
        ep: this.ep, halfmove: this.halfmove, fullmove: this.fullmove, side: this.side
      };
      b[m.to] = m.piece;
      b[m.from] = EMPTY;
      if (m.flags & FLAG_EP) {
        b[m.to + (us === WHITE ? 16 : -16)] = EMPTY;
      }
      if (m.promotion) b[m.to] = m.promotion;
      if (m.flags & FLAG_CASTLE_K) {
        const rookFrom = m.to + 1;
        const rookTo = m.to - 1;
        b[rookTo] = b[rookFrom];
        b[rookFrom] = EMPTY;
      } else if (m.flags & FLAG_CASTLE_Q) {
        const rookFrom = m.to - 2;
        const rookTo = m.to + 1;
        b[rookTo] = b[rookFrom];
        b[rookFrom] = EMPTY;
      }
      if (typeOf(m.piece) === KING) this.kingSq[us === WHITE ? 0 : 1] = m.to;
      this.castling = Object.assign({}, this.castling);
      if (typeOf(m.piece) === KING) {
        if (us === WHITE) { this.castling.K = false; this.castling.Q = false; }
        else { this.castling.k = false; this.castling.q = false; }
      }
      const fromName = squareName(m.from);
      const toName = squareName(m.to);
      if (fromName === 'a1' || toName === 'a1') this.castling.Q = false;
      if (fromName === 'h1' || toName === 'h1') this.castling.K = false;
      if (fromName === 'a8' || toName === 'a8') this.castling.q = false;
      if (fromName === 'h8' || toName === 'h8') this.castling.k = false;
      this.ep = (m.flags & FLAG_DOUBLE) ? (m.from + m.to) / 2 : -1;
      if (typeOf(m.piece) === PAWN || captured) this.halfmove = 0;
      else this.halfmove++;
      if (us === BLACK) this.fullmove++;
      this.side = us === WHITE ? BLACK : WHITE;
      this.undoStack.push(undo);
    }

    undoMoveInternal() {
      const undo = this.undoStack.pop();
      if (!undo) return null;
      const b = this.board;
      this.side = undo.side;
      this.castling = undo.castling;
      this.ep = undo.ep;
      this.halfmove = undo.halfmove;
      this.fullmove = undo.fullmove;
      const m = undo; // has from,to,piece,captured,flags
      b[m.from] = m.piece;
      b[m.to] = EMPTY;
      if (m.captured) b[m.to] = m.captured;
      const us = colorOf(m.piece);
      if (typeOf(m.piece) === KING) this.kingSq[us === WHITE ? 0 : 1] = m.from;
      if (m.flags & FLAG_CASTLE_K) {
        if (us === WHITE) { b[sq(7, 7)] = ROOK; b[sq(5, 7)] = EMPTY; }
        else { b[sq(7, 0)] = ROOK | BLACK; b[sq(5, 0)] = EMPTY; }
      } else if (m.flags & FLAG_CASTLE_Q) {
        if (us === WHITE) { b[sq(0, 7)] = ROOK; b[sq(3, 7)] = EMPTY; }
        else { b[sq(0, 0)] = ROOK | BLACK; b[sq(3, 0)] = EMPTY; }
      }
      if (m.flags & FLAG_EP) {
        b[m.to + (us === WHITE ? 16 : -16)] = PAWN | (us === WHITE ? BLACK : WHITE);
      }
      return undo;
    }

    undo() {
      if (!this.history.length) return null;
      const last = this.history.pop();
      const undo = this.undoMoveInternal();
      this.positionKeys.pop();
      // restore full move number etc already handled; adjust castling rook bug carefully
      return last || undo;
    }

    san(m, withCheck) {
      let out = '';
      if (m.flags & FLAG_CASTLE_K) {
        out = 'O-O';
      } else if (m.flags & FLAG_CASTLE_Q) {
        out = 'O-O-O';
      } else {
        const t = typeOf(m.piece);
        if (t === PAWN) {
          if (m.captured || (m.flags & FLAG_EP)) out += FILES[fileOf(m.from)] + 'x';
          out += squareName(m.to);
          if (m.promotion) out += '=' + 'pnbrqk'[typeOf(m.promotion) - 1].toUpperCase();
        } else {
          out += 'pnbrqk'[t - 1].toUpperCase();
          const others = this.legalMoves().filter((x) =>
            x.from !== m.from && x.to === m.to && typeOf(x.piece) === t && colorOf(x.piece) === colorOf(m.piece));
          if (others.length) {
            const sameFile = others.some((x) => fileOf(x.from) === fileOf(m.from));
            const sameRank = others.some((x) => rowOf(x.from) === rowOf(m.from));
            if (!sameFile) out += FILES[fileOf(m.from)];
            else if (!sameRank) out += (8 - rowOf(m.from));
            else out += squareName(m.from);
          }
          if (m.captured) out += 'x';
          out += squareName(m.to);
        }
      }
      if (withCheck) out += this.moveSuffix(m);
      return out;
    }

    moveSuffix(m) {
      this.makeMoveInternal(m);
      const check = this.inCheck();
      const suffix = check ? (this.legalMoves().length ? '+' : '#') : '';
      this.undoMoveInternal();
      return suffix;
    }

    wouldBeCheck(m) {
      this.makeMoveInternal(m);
      const check = this.inCheck();
      this.undoMoveInternal();
      return check;
    }

    isCheckmate() { return this.inCheck() && this.legalMoves().length === 0; }
    isStalemate() { return !this.inCheck() && this.legalMoves().length === 0; }

    hasInsufficientMaterial() {
      let bishops = [], knights = 0, others = 0;
      for (let s = 0; s < 128; s++) {
        if (s & 0x88) { s += 7; continue; }
        const p = this.board[s];
        if (!p) continue;
        const t = typeOf(p);
        if (t === KING) continue;
        if (t === BISHOP) bishops.push((fileOf(s) + rowOf(s)) % 2);
        else if (t === KNIGHT) knights++;
        else others++;
      }
      if (others) return false;
      if (bishops.length === 0) return knights <= 1;
      if (knights) return false;
      if (bishops.length === 1) return true;
      return bishops.every((c) => c === bishops[0]);
    }

    isThreefold() {
      const key = this.positionKey();
      return this.positionKeys.filter((k) => k === key).length >= 3;
    }

    isFiftyMove() { return this.halfmove >= 100; }

    isDraw() {
      return this.isStalemate() || this.isFiftyMove() || this.isThreefold() || this.hasInsufficientMaterial();
    }

    isGameOver() {
      return this.isCheckmate() || this.isDraw();
    }

    result() {
      if (this.isCheckmate()) return this.side === WHITE ? '0-1' : '1-0';
      if (this.isDraw()) return '1/2-1/2';
      return null;
    }

    status() {
      if (this.isCheckmate()) return 'checkmate';
      if (this.isStalemate()) return 'stalemate';
      if (this.isFiftyMove()) return 'fifty';
      if (this.isThreefold()) return 'threefold';
      if (this.hasInsufficientMaterial()) return 'material';
      return null;
    }

    pgn(headers) {
      const h = headers || {};
      const order = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];
      let out = '';
      for (const k of order) {
        if (h[k] !== undefined) out += '[' + k + ' "' + String(h[k]).replace(/"/g, '\\"') + '"]\n';
      }
      out += '\n';
      let line = '';
      this.history.forEach((m, i) => {
        if (i % 2 === 0) line += (i / 2 + 1) + '. ';
        line += m.san + ' ';
      });
      const res = h.Result || (this.result() || '*');
      line += res;
      return out + line.trim();
    }

    ascii() {
      let out = '';
      for (let r = 0; r < 8; r++) {
        out += (8 - r) + ' ';
        for (let f = 0; f < 8; f++) out += (pieceToChar(this.board[sq(f, r)]).replace(' ', '.') || '.') + ' ';
        out += '\n';
      }
      return out + '  a b c d e f g h\n';
    }
  }

  // ---------- AI ----------
  const VALUES = [0, 100, 320, 330, 500, 900, 20000];

  function isCaptureMove(m) {
    return !!(m.captured || (m.flags & FLAG_EP));
  }

  function capturedType(m) {
    return m.captured ? typeOf(m.captured) : ((m.flags & FLAG_EP) ? PAWN : 0);
  }

  const PST = {
    [PAWN]: [
      0,0,0,0,0,0,0,0,
      50,50,50,50,50,50,50,50,
      10,10,20,30,30,20,10,10,
      5,5,10,25,25,10,5,5,
      0,0,0,20,20,0,0,0,
      5,-5,-10,0,0,-10,-5,5,
      5,10,10,-20,-20,10,10,5,
      0,0,0,0,0,0,0,0
    ],
    [KNIGHT]: [
      -50,-40,-30,-30,-30,-30,-40,-50,
      -40,-20,0,0,0,0,-20,-40,
      -30,0,10,15,15,10,0,-30,
      -30,5,15,20,20,15,5,-30,
      -30,0,15,20,20,15,0,-30,
      -30,5,10,15,15,10,5,-30,
      -40,-20,0,5,5,0,-20,-40,
      -50,-40,-30,-30,-30,-30,-40,-50
    ],
    [BISHOP]: [
      -20,-10,-10,-10,-10,-10,-10,-20,
      -10,0,0,0,0,0,0,-10,
      -10,0,5,10,10,5,0,-10,
      -10,5,5,10,10,5,5,-10,
      -10,0,10,10,10,10,0,-10,
      -10,10,10,10,10,10,10,-10,
      -10,5,0,0,0,0,5,-10,
      -20,-10,-10,-10,-10,-10,-10,-20
    ],
    [ROOK]: [
      0,0,0,0,0,0,0,0,
      5,10,10,10,10,10,10,5,
      -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5,
      -5,0,0,0,0,0,0,-5,
      0,0,0,5,5,0,0,0
    ],
    [QUEEN]: [
      -20,-10,-10,-5,-5,-10,-10,-20,
      -10,0,0,0,0,0,0,-10,
      -10,0,5,5,5,5,0,-10,
      -5,0,5,5,5,5,0,-5,
      0,0,5,5,5,5,0,-5,
      -10,5,5,5,5,5,0,-10,
      -10,0,5,0,0,0,0,-10,
      -20,-10,-10,-5,-5,-10,-10,-20
    ],
    [KING]: [
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -20,-30,-30,-40,-40,-30,-30,-20,
      -10,-20,-20,-20,-20,-20,-20,-10,
      20,20,0,0,0,0,20,20,
      20,30,10,0,0,10,30,20
    ]
  };
  const KING_END = [
    -50,-40,-30,-20,-20,-30,-40,-50,
    -30,-20,-10,0,0,-10,-20,-30,
    -30,-10,20,30,30,20,-10,-30,
    -30,-10,30,40,40,30,-10,-30,
    -30,-10,30,40,40,30,-10,-30,
    -30,-10,20,30,30,20,-10,-30,
    -30,-30,0,0,0,0,-30,-30,
    -50,-30,-30,-30,-30,-30,-30,-50
  ];

  const LEVELS = {
    600: { depth: 1, blunder: 0.55, random: 0.5, time: 250, quiesce: false, name: 'Джимми' },
    800: { depth: 1, blunder: 0.38, random: 0.32, time: 300, quiesce: false, name: 'Мэри' },
    1000: { depth: 2, blunder: 0.24, random: 0.18, time: 400, quiesce: false, name: 'София' },
    1200: { depth: 2, blunder: 0.12, random: 0.1, time: 500, quiesce: true, name: 'Марк' },
    1500: { depth: 3, blunder: 0.06, random: 0.05, time: 650, quiesce: true, name: 'Ли' },
    1800: { depth: 3, blunder: 0.025, random: 0.02, time: 850, quiesce: true, name: 'Изабелла' },
    2000: { depth: 4, blunder: 0.012, random: 0.01, time: 1100, quiesce: true, name: 'Рафаэль' },
    2400: { depth: 4, blunder: 0.004, random: 0, time: 1500, quiesce: true, name: 'Александр' },
    2800: { depth: 5, blunder: 0, random: 0, time: 2200, quiesce: true, name: 'Магнус' }
  };

  // Human opponents and the special processor can use any rating between the
  // available presets. Interpolate the neighbouring presets so 750, 1050,
  // 2250, etc. never silently fall back to a much stronger bot.
  function levelForRating(rating) {
    const target = Number(rating);
    if (!Number.isFinite(target)) return LEVELS[1200];
    if (LEVELS[target]) return LEVELS[target];
    const keys = Object.keys(LEVELS).map(Number).sort((a, b) => a - b);
    if (target <= keys[0]) return LEVELS[keys[0]];
    if (target >= keys[keys.length - 1]) return LEVELS[keys[keys.length - 1]];
    let lo = keys[0], hi = keys[keys.length - 1];
    for (let i = 1; i < keys.length; i++) {
      if (target < keys[i]) { lo = keys[i - 1]; hi = keys[i]; break; }
    }
    const a = LEVELS[lo], b = LEVELS[hi];
    const t = (target - lo) / (hi - lo);
    return {
      depth: Math.max(1, Math.round(a.depth + (b.depth - a.depth) * t)),
      blunder: a.blunder + (b.blunder - a.blunder) * t,
      random: a.random + (b.random - a.random) * t,
      time: Math.round(a.time + (b.time - a.time) * t),
      quiesce: target >= 1200,
      name: ''
    };
  }

  class Engine {
    constructor() {
      this.nodes = 0;
      this.stopTime = 0;
      this.killers = [];
    }

    evaluate(game) {
      let score = 0;
      let phase = 0;
      let whiteBishops = 0, blackBishops = 0;
      let whitePawns = 0, blackPawns = 0;
      // Phase must be known before PST scoring. The board is scanned from
      // rank 8 down, so calculating it in the same pass would judge the black
      // king before most material has been counted.
      for (let s = 0; s < 128; s++) {
        if (s & 0x88) { s += 7; continue; }
        const p = game.board[s];
        if (!p) continue;
        const t = typeOf(p);
        if (t !== KING && t !== PAWN) phase += t === QUEEN ? 4 : t === ROOK ? 2 : 1;
      }
      for (let s = 0; s < 128; s++) {
        if (s & 0x88) { s += 7; continue; }
        const p = game.board[s];
        if (!p) continue;
        const t = typeOf(p);
        const black = p >= BLACK;
        const row = rowOf(s), file = fileOf(s);
        if (t === PAWN) { black ? blackPawns++ : whitePawns++; }
        let v = VALUES[t];
        const idx = black ? (7 - row) * 8 + file : row * 8 + file;
        if (t === KING) {
          v += phase > 10 ? PST[KING][idx] : KING_END[idx];
        } else {
          v += PST[t][idx];
        }
        if (t === BISHOP) black ? blackBishops++ : whiteBishops++;
        score += black ? -v : v;
      }
      if (whiteBishops >= 2) score += 28;
      if (blackBishops >= 2) score -= 28;
      // pawn structure: doubled and isolated
      for (let f = 0; f < 8; f++) {
        let wp = 0, bp = 0;
        for (let r = 0; r < 8; r++) {
          const w = game.board[sq(f, r)];
          if (w === PAWN) wp++;
          if (w === (PAWN | BLACK)) bp++;
        }
        if (wp > 1) score -= (wp - 1) * 12;
        if (bp > 1) score += (bp - 1) * 12;
        const leftW = f > 0, rightW = f < 7;
        if (wp) {
          let neigh = 0;
          for (let r = 0; r < 8; r++) {
            if (leftW && game.board[sq(f - 1, r)] === PAWN) neigh++;
            if (rightW && game.board[sq(f + 1, r)] === PAWN) neigh++;
          }
          if (!neigh) score -= 10 * wp;
        }
        if (bp) {
          let neigh = 0;
          for (let r = 0; r < 8; r++) {
            if (leftW && game.board[sq(f - 1, r)] === (PAWN | BLACK)) neigh++;
            if (rightW && game.board[sq(f + 1, r)] === (PAWN | BLACK)) neigh++;
          }
          if (!neigh) score += 10 * bp;
        }
      }
      // king shield
      const kSide = game.kingSq[0];
      if (kSide >= 0) {
        const row = rowOf(kSide), file = fileOf(kSide);
        for (let df = -1; df <= 1; df++) {
          const s = sq(file + df, row - 1);
          if (onBoard(s) && game.board[s] === PAWN) score += 8;
        }
      }
      const kBlack = game.kingSq[1];
      if (kBlack >= 0) {
        const row = rowOf(kBlack), file = fileOf(kBlack);
        for (let df = -1; df <= 1; df++) {
          const s = sq(file + df, row + 1);
          if (onBoard(s) && game.board[s] === (PAWN | BLACK)) score -= 8;
        }
      }
      if (game.isThreefold() || game.halfmove >= 100) return 0;
      return game.side === WHITE ? score : -score;
    }

    orderMoves(game, moves) {
      const scores = [];
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        let s = 0;
        if (isCaptureMove(m)) s += 1000 + VALUES[capturedType(m)] * 10 - VALUES[typeOf(m.piece)];
        if (m.promotion) s += 900;
        if (m.flags & FLAG_CASTLE_K) s += 50;
        if (m.flags & FLAG_CASTLE_Q) s += 45;
        const k = this.killers[0];
        if (k && k.from === m.from && k.to === m.to) s += 300;
        scores.push([s, m]);
      }
      scores.sort((a, b) => b[0] - a[0]);
      return scores.map((x) => x[1]);
    }

    makeSearchMove(game, m) {
      game.makeMoveInternal(m);
      game.positionKeys.push(game.positionKey());
    }

    undoSearchMove(game) {
      game.positionKeys.pop();
      game.undoMoveInternal();
    }

    quiesce(game, alpha, beta, depth, deadline) {
      this.nodes++;
      if ((this.nodes & 1023) === 0 && performance.now() > deadline) { this.timeout = true; return alpha; }
      let stand = this.evaluate(game);
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
      if (depth <= 0 || this.timeout) return alpha;
      const moves = game.legalMoves().filter((m) => isCaptureMove(m) || m.promotion);
      const ordered = this.orderMoves(game, moves);
      for (const m of ordered) {
        this.makeSearchMove(game, m);
        const score = -this.quiesce(game, -beta, -alpha, depth - 1, deadline);
        this.undoSearchMove(game);
        if (this.timeout) return alpha;
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      }
      return alpha;
    }

    negamax(game, depth, alpha, beta, ply, deadline, canNull, useQuiesce) {
      this.nodes++;
      if ((this.nodes & 1023) === 0 && performance.now() > deadline) { this.timeout = true; return alpha; }
      if (game.halfmove >= 100 || game.isThreefold()) return 0;

      // Extend check before cutting off at the horizon. If the side to move is
      // in check at depth 0, one more ply is needed to see that it is mate.
      const inCheck = game.inCheck();
      if (inCheck) depth++;
      if (depth <= 0) {
        if (useQuiesce) return this.quiesce(game, alpha, beta, 3, deadline);
        return this.evaluate(game);
      }

      const moves = game.legalMoves();
      if (!moves.length) return inCheck ? -MATE + ply : 0;

      const ordered = this.orderMoves(game, moves);
      let best = -MATE - 1;
      for (const m of ordered) {
        this.makeSearchMove(game, m);
        const score = -this.negamax(game, depth - 1, -beta, -alpha, ply + 1, deadline, true, useQuiesce);
        this.undoSearchMove(game);
        if (this.timeout) return alpha;
        if (score > best) best = score;
        if (score > alpha) {
          alpha = score;
          if (ply === 0) this.bestMoveThisRoot = m;
        }
        if (alpha >= beta) {
          if (!isCaptureMove(m)) {
            this.killers[1] = this.killers[0];
            this.killers[0] = m;
          }
          break;
        }
      }
      return alpha;
    }

    pickBlunder(game, moves, best) {
      const scored = [];
      for (const m of moves) {
        if (m === best) continue;
        this.makeSearchMove(game, m);
        const score = -this.evaluate(game);
        this.undoSearchMove(game);
        scored.push({ move: m, score });
      }
      if (!scored.length) return null;
      // Pick from the weakest third by static evaluation. This keeps the
      // blunder tied to the position instead of accidentally preferring
      // captures, which often makes the bot stronger.
      scored.sort((a, b) => a.score - b.score);
      const pool = scored.slice(0, Math.max(1, Math.ceil(scored.length / 3)));
      return pool[Math.floor(Math.random() * pool.length)].move;
    }

    findBestMove(fen, rating, options) {
      const opts = options || {};
      const deterministic = !!opts.deterministic;
      const level = levelForRating(rating);
      const game = new Chess(fen);
      const moves = game.legalMoves();
      if (!moves.length) return null;
      const start = performance.now();
      const deadline = start + (opts.time || level.time);
      this.nodes = 0;
      this.timeout = false;
      this.killers = [];
      this.bestMoveThisRoot = null;

      // Beginner noise: sometimes deliberately play a weaker move. Captures
      // are preferred in this pool so the random move still looks plausible.
      if (!deterministic && Math.random() < level.random) {
        const captureMoves = moves.filter(isCaptureMove);
        const pool = captureMoves.length && Math.random() < 0.55 ? captureMoves : moves;
        return { move: pool[Math.floor(Math.random() * pool.length)], score: 0, depth: 0, nodes: 0 };
      }

      let best = null, bestScore = 0, reached = 0;
      let prevBest = null;
      const maxDepth = level.depth;
      for (let d = 1; d <= maxDepth; d++) {
        this.bestMoveThisRoot = null;
        let alpha = -MATE, beta = MATE;
        // Search root explicitly so we can capture a stable best move.
        const ordered = this.orderMoves(game, moves);
        let localBest = null, localScore = -MATE;
        for (const m of ordered) {
          if (performance.now() > deadline) break;
          this.makeSearchMove(game, m);
          const score = -this.negamax(game, d - 1, -beta, -alpha, 1, deadline, true, level.quiesce);
          this.undoSearchMove(game);
          if (this.timeout) break;
          if (score > localScore) {
            localScore = score;
            localBest = m;
          }
          if (score > alpha) alpha = score;
        }
        if (localBest && !this.timeout) {
          best = localBest;
          bestScore = localScore;
          reached = d;
          // Put previous best first next iteration.
          const idx = moves.indexOf(best);
          if (idx > 0) { moves.splice(idx, 1); moves.unshift(best); }
        }
        if (this.timeout || Math.abs(localScore) > MATE - 100) break;
        if (performance.now() - start > (opts.time || level.time) * 0.8) break;
      }

      if (!best) {
        // fall back to a capture or random legal move
        const caps = moves.filter(isCaptureMove);
        const pool = caps.length ? caps : moves;
        best = deterministic ? pool[0] : pool[Math.floor(Math.random() * pool.length)];
      }

      // Controlled blunder: choose a move with a weak static evaluation.
      // Never throw away a forced mate, even at the lower levels.
      if (!deterministic && moves.length > 1 && Math.abs(bestScore) <= MATE - 100 && Math.random() < level.blunder) {
        const alt = this.pickBlunder(game, moves, best);
        if (alt) best = alt;
      }

      return {
        move: best,
        score: bestScore,
        depth: reached,
        nodes: this.nodes,
        time: Math.round(performance.now() - start)
      };
    }
  }

  const api = { Chess, Engine, LEVELS, levelForRating, START_FEN, MATE, VALUES,
    util: { squareName, parseSquare, typeOf, colorOf, mirror } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ChessEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
