/* Gambit Chess — reusable board view with drag & drop and animations. */
(function (global) {
  'use strict';
  const U = global.GambitUI;
  const C = global.ChessEngine;
  const FILES = 'abcdefgh';
  // The artwork has a few transparent pixels below the visible base. Anchoring
  // the drag at this point keeps the base under the finger while the piece
  // grows upwards and the top is free to lean.
  const PIECE_BASE_Y = 0.93;
  const MAX_DRAG_TILT = 26;

  class BoardView {
    constructor(host, options) {
      this.host = host;
      this.options = Object.assign({
        orientation: 'w', theme: 'green', coords: true, interactive: false, showLegal: true,
        selected: null, legal: [], lastMove: null, check: null, arrows: [], marks: [], badge: null,
        onSelect: null, onMove: null, onSquare: null, tapOnly: false, hint: null, preservePieces: false
      }, options || {});
      // The browser build uses a mouse cursor, so the grabbed piece stays
      // where it was picked up instead of rising under the finger.
      this.webMode = !global.GambitNative;
      this.game = null;
      this.pointer = null;
      this.drag = null;
      this._returningEl = null;
      this._returnTimer = 0;
      this._dropAnim = null;
      this._squareMap = new Map();
      this._renderedLegal = new Set();
      this._selectedSquare = null;
      this._dropTarget = null;
      this._coordsRendered = false;
      this._rect = null;
      this._build();
    }

    _build() {
      this.host.classList.add('board');
      if (this.webMode) this.host.classList.add('board-web');
      this.host.innerHTML = `
        <div class="board-squares"></div>
        <div class="board-pieces"></div>
        <div class="board-badges"></div>
        <svg class="board-arrows" viewBox="0 0 8 8" preserveAspectRatio="none"></svg>
        <div class="board-flash"></div>`;
      this.squaresEl = this.host.querySelector('.board-squares');
      this.piecesEl = this.host.querySelector('.board-pieces');
      this.badgesEl = this.host.querySelector('.board-badges');
      this.arrowsEl = this.host.querySelector('.board-arrows');
      this.flashEl = this.host.querySelector('.board-flash');
      const frag = document.createDocumentFragment();
      for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
          const d = document.createElement('div');
          d.className = 'sq ' + ((vr + vc) % 2 === 0 ? 'light' : 'dark');
          frag.appendChild(d);
        }
      }
      this.squaresEl.appendChild(frag);
      this.squareEls = Array.from(this.squaresEl.children);
      this.host.addEventListener('pointerdown', this._down.bind(this));
      this.host.addEventListener('pointermove', this._move.bind(this));
      this.host.addEventListener('pointerup', this._up.bind(this));
      this.host.addEventListener('pointercancel', this._cancel.bind(this));
      this.host.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    setGame(game, opts) {
      this.game = game;
      if (opts) Object.assign(this.options, opts);
      this.render(opts || {});
    }

    setInteractive(on) {
      this.options.interactive = !!on;
      this.host.classList.toggle('board-locked', !on);
    }

    // Refresh only the selection highlight / legal-move markers. Pieces stay
    // in the DOM, so a piece being dragged under the finger is never replaced.
    // This used to walk and rebuild all 64 squares on every pick-up, which is
    // noticeably slow on low-end phones.
    setSelection(square, legal) {
      const prevSelected = this._selectedSquare;
      const prevLegal = this._renderedLegal || new Set();
      const legalList = legal || [];
      this.options.selected = square || null;
      this.options.legal = legalList;
      const legalSet = new Set(legalList.map((m) => m.to));
      const captureSet = new Set(legalList.filter((m) => m.captured || (m.flags & 2)).map((m) => m.to));

      if (prevSelected && prevSelected !== square) {
        const el = this._squareMap.get(prevSelected);
        if (el) el.classList.remove('selected');
      }
      if (square) {
        const el = this._squareMap.get(square);
        if (el) el.classList.add('selected');
      }

      for (const name of prevLegal) this._removeLegalMarker(name);
      if (this.options.showLegal !== false) {
        for (const name of legalSet) this._addLegalMarker(name, captureSet.has(name));
      }

      this._selectedSquare = square || null;
      this._renderedLegal = legalSet;
    }

    _removeLegalMarker(name) {
      const el = this._squareMap.get(name);
      if (!el) return;
      el.querySelectorAll('.dot, .capture-ring').forEach((n) => n.remove());
    }

    _addLegalMarker(name, capture) {
      const el = this._squareMap.get(name);
      if (!el) return;
      const dot = document.createElement('i');
      dot.className = capture ? 'capture-ring' : 'dot';
      el.appendChild(dot);
    }

    _setDropTarget(name) {
      if (this._dropTarget === name) return;
      if (this._dropTarget) {
        const prev = this._squareMap.get(this._dropTarget);
        if (prev) prev.classList.remove('drop-target');
      }
      this._dropTarget = name || null;
      if (name) {
        const el = this._squareMap.get(name);
        if (el) el.classList.add('drop-target');
      }
    }

    orientation() { return this.options.orientation === 'b' ? 'b' : 'w'; }

    _visual(file, row) {
      return this.orientation() === 'w' ? [file, row] : [7 - file, 7 - row];
    }

    _boardCoords(vc, vr) {
      return this.orientation() === 'w' ? [vc, vr] : [7 - vc, 7 - vr];
    }

    _squareAt(clientX, clientY, rect) {
      const r = rect || this._rect || (this._rect = this.host.getBoundingClientRect());
      const vc = Math.floor((clientX - r.left) / (r.width / 8));
      const vr = Math.floor((clientY - r.top) / (r.height / 8));
      if (vc < 0 || vc > 7 || vr < 0 || vr > 7) return null;
      const [f, row] = this._boardCoords(vc, vr);
      return { file: f, row, name: FILES[f] + (8 - row), vc, vr };
    }

    render(opts) {
      if (opts) Object.assign(this.options, opts);
      const o = this.options;
      const game = this.game;
      if (!game) return;
      this._finishReturn();
      this.host.dataset.theme = o.theme || 'green';
      this.host.classList.toggle('board-locked', !o.interactive);
      const oldPieces = {};
      this.piecesEl.querySelectorAll('.board-piece:not(.board-ghost)').forEach((el) => {
        oldPieces[el.dataset.square] = el;
      });
      const oldOrientation = this._renderedOrientation;
      const orientationChanged = oldOrientation !== this.orientation();
      this._renderedOrientation = this.orientation();
      // The board geometry only changes on resize/orientation. Forget the
      // cached rect here; the next pointer-down reads it once.
      this._rect = null;

      // squares
      const selected = o.selected;
      const legalSet = new Set((o.legal || []).map((m) => m.to));
      const captureSet = new Set((o.legal || []).filter((m) => m.captured || (m.flags & 2)).map((m) => m.to));
      const checkSq = o.check;
      const last = o.lastMove;
      const marks = (o.marks || []).map((mark) => typeof mark === 'string' ? { square: mark } : mark);
      const oldLegal = this._renderedLegal || new Set();
      for (const name of oldLegal) this._removeLegalMarker(name);
      const coordsChanged = orientationChanged || this._coordsRendered !== !!o.coords;
      const squareMap = new Map();
      this.squareEls.forEach((el, i) => {
        const vr = Math.floor(i / 8), vc = i % 8;
        const [file, row] = this._boardCoords(vc, vr);
        const name = FILES[file] + (8 - row);
        // Build the complete class string once and write it only when this
        // square actually changed. Reassigning className on all 64 squares
        // after every move forced a style recalculation even on squares that
        // were untouched.
        let cls = 'sq ' + ((vr + vc) % 2 === 0 ? 'light' : 'dark');
        if (last && (last.from === name || last.to === name)) cls += ' last';
        if (selected === name) cls += ' selected';
        if (o.hint && o.hint.from === name) cls += ' hint-from';
        if (checkSq === name) cls += ' check';
        for (const mark of marks) {
          if (mark && mark.square === name) cls += ' mark mark-' + (mark.tone || 'focus');
        }
        if (el.dataset.state !== cls) {
          el.className = cls;
          el.dataset.state = cls;
        }
        el.dataset.square = name;
        squareMap.set(name, el);
        if (legalSet.has(name) && o.showLegal !== false) {
          const dot = document.createElement('i');
          dot.className = captureSet.has(name) ? 'capture-ring' : 'dot';
          el.appendChild(dot);
        }
        if (coordsChanged) {
          el.querySelectorAll('.coord').forEach((n) => n.remove());
          if (o.coords) {
            if (vr === 7) {
              const cf = document.createElement('span');
              cf.className = 'coord coord-file';
              cf.textContent = FILES[file];
              el.appendChild(cf);
            }
            if (vc === 0) {
              const cr = document.createElement('span');
              cr.className = 'coord coord-rank';
              cr.textContent = String(8 - row);
              el.appendChild(cr);
            }
          }
        }
      });
      this._squareMap = squareMap;
      this._renderedLegal = legalSet;
      this._selectedSquare = selected || null;
      this._coordsRendered = !!o.coords;

      // Navigation/review updates reuse piece elements so the board can animate
      // between positions without a full repaint.
      const preserve = !!o.preservePieces && oldOrientation === this._renderedOrientation
        && this.pieces && this.pieces.length;
      if (preserve) {
        this._renderPreservedPieces(game, oldPieces, last, o);
        this._applyDropHidden(last);
        this._drawBadge(o.badge);
        this._drawArrows(o.arrows || []);
        if (o.hint && o.hint.to) {
          const el = this._squareMap.get(o.hint.to);
          if (el) el.classList.add('last');
        }
        return;
      }

      // pieces
      const frag = document.createDocumentFragment();
      const piecePositions = [];
      for (let row = 0; row < 8; row++) {
        for (let file = 0; file < 8; file++) {
          const p = game.board[file + row * 16];
          if (!p) continue;
          const color = p >= 8 ? 'b' : 'w';
          const type = 'pnbrqk'[(p & 7) - 1];
          const name = FILES[file] + (8 - row);
          const [vc, vr] = this._visual(file, row);
          const el = document.createElement('div');
          el.className = 'board-piece';
          el.dataset.square = name;
          el.dataset.type = type;
          el.dataset.color = color;
          el.style.left = (vc * 12.5) + '%';
          el.style.top = (vr * 12.5) + '%';
          el.innerHTML = U.pieceSVG(type, color, this.options.theme);
          frag.appendChild(el);
          piecePositions.push({ name, file, row, type, color, el });
        }
      }
      this.piecesEl.innerHTML = '';
      this.piecesEl.appendChild(frag);
      this.pieces = piecePositions;
      this._applyDropHidden(last);

      // move animation: animate the piece from its previous square to the new one
      const anim = o.animate && last && !this._skipNextAnimation && oldOrientation === this._renderedOrientation;
      this._skipNextAnimation = false;
      if (anim) {
        const moved = piecePositions.find((p) => p.name === last.to);
        if (moved && last.from) {
          const [of, orow] = this._parse(last.from);
          const [tf, trow] = this._parse(last.to);
          const [ovc, ovr] = this._visual(of, orow);
          const [tvc, tvr] = this._visual(tf, trow);
          const dx = (ovc - tvc) * 12.5;
          const dy = (ovr - tvr) * 12.5;
          moved.el.style.zIndex = '6';
          moved.el.style.willChange = 'transform';
          const moveAnim = moved.el.animate([
            { transform: `translate(${dx}%, ${dy}%) scale(.97)`, offset: 0 },
            { transform: `translate(${dx * .28}%, ${dy * .28}%) scale(1.035)`, offset: .55 },
            { transform: 'translate(0,0) scale(1)', offset: 1 }
          ], { duration: 270, easing: 'cubic-bezier(.2,.75,.25,1)' });
          moveAnim.onfinish = () => {
            if (!moved.el.isConnected) return;
            moved.el.style.zIndex = '';
            moved.el.style.willChange = '';
          };
        }
        // capture: fade out the piece that just left the board
        if (last.captured) {
          const capturedSquare = last.flags && last.flags.indexOf('e') >= 0
            ? last.to[0] + last.from[1]
            : last.to;
          const capturedEl = oldPieces[capturedSquare];
          if (capturedEl) {
            const ghost = document.createElement('div');
            ghost.className = 'board-piece board-ghost';
            ghost.style.left = capturedEl.style.left;
            ghost.style.top = capturedEl.style.top;
            ghost.innerHTML = capturedEl.innerHTML;
            this.piecesEl.appendChild(ghost);
            const fade = ghost.animate([
              { opacity: 1, transform: 'scale(1)' },
              { opacity: 0, transform: 'scale(.72)' }
            ], { duration: 190, easing: 'ease-out', fill: 'both' });
            fade.onfinish = () => ghost.remove();
            setTimeout(() => ghost.remove(), 260);
          }
        }
        // castle rook
        if (last.flags === 'k' || last.flags === 'q') {
          const rookFromFile = last.flags === 'k' ? 7 : 0;
          const rookToFile = last.flags === 'k' ? 5 : 3;
          const row = this._parse(last.to)[1];
          const rook = piecePositions.find((p) => p.type === 'r' && p.row === row && p.file === rookToFile);
          if (rook) {
            const [ovc, ovr] = this._visual(rookFromFile, row);
            const [tvc, tvr] = this._visual(rookToFile, row);
            const dx = (ovc - tvc) * 12.5;
            const dy = (ovr - tvr) * 12.5;
            rook.el.style.zIndex = '6';
            rook.el.style.willChange = 'transform';
            const rookAnim = rook.el.animate([
              { transform: `translate(${dx}%, ${dy}%)` },
              { transform: 'translate(0,0)' }
            ], { duration: 270, easing: 'cubic-bezier(.2,.75,.25,1)' });
            rookAnim.onfinish = () => {
              if (!rook.el.isConnected) return;
              rook.el.style.zIndex = '';
              rook.el.style.willChange = '';
            };
          }
        }
      }

      // review classification badge near the destination square
      this._drawBadge(o.badge);
      // arrows
      this._drawArrows(o.arrows || []);
      // hint destination
      if (o.hint && o.hint.to) {
        const el = this.squareEls.find((s) => s.dataset.square === o.hint.to);
        if (el) el.classList.add('last');
      }
    }

    _renderPreservedPieces(game, oldPieces, last, o) {
      const shouldAnimate = !!o.animate && !this._skipNextAnimation;
      const duration = Number(o.animationDuration) || 270;
      this._skipNextAnimation = false;
      const data = [];
      for (let row = 0; row < 8; row++) {
        for (let file = 0; file < 8; file++) {
          const p = game.board[file + row * 16];
          if (!p) continue;
          const color = p >= 8 ? 'b' : 'w';
          const type = 'pnbrqk'[(p & 7) - 1];
          const name = FILES[file] + (8 - row);
          const [vc, vr] = this._visual(file, row);
          data.push({ name, file, row, type, color, vc, vr });
        }
      }

      let hasChange = data.length !== Object.keys(oldPieces).length;
      if (!hasChange) {
        for (const p of data) {
          const old = oldPieces[p.name];
          if (!old || old.dataset.type !== p.type || old.dataset.color !== p.color) {
            hasChange = true;
            break;
          }
        }
      }
      if (!hasChange) return;

      this.piecesEl.querySelectorAll('.board-ghost').forEach((el) => el.remove());
      this.piecesEl.querySelectorAll('.board-piece').forEach((el) => {
        if (el.getAnimations) el.getAnimations().forEach((a) => a.cancel());
      });

      const reuse = new Map();
      const used = new Set();
      for (const p of data) {
        const old = oldPieces[p.name];
        if (old && old.dataset.type === p.type && old.dataset.color === p.color) {
          reuse.set(p.name, old);
          used.add(old);
        }
      }

      const remainingOld = [];
      for (const name of Object.keys(oldPieces)) {
        const el = oldPieces[name];
        if (used.has(el)) continue;
        const [file, row] = this._parse(name);
        const [vc, vr] = this._visual(file, row);
        remainingOld.push({ name, el, vc, vr });
      }
      for (const p of data) {
        if (reuse.has(p.name)) continue;
        let best = null;
        let bestScore = Infinity;
        for (const o of remainingOld) {
          if (used.has(o.el) || o.el.dataset.color !== p.color) continue;
          const sameType = o.el.dataset.type === p.type;
          const score = (sameType ? 0 : 100) + Math.abs(o.vc - p.vc) + Math.abs(o.vr - p.vr);
          if (score < bestScore) { bestScore = score; best = o; }
        }
        if (best) {
          reuse.set(p.name, best.el);
          used.add(best.el);
          p.fromVc = best.vc;
          p.fromVr = best.vr;
        }
      }

      let ghost = null;
      if (shouldAnimate && last && last.captured) {
        const capturedSquare = last.flags && last.flags.indexOf('e') >= 0
          ? last.to[0] + last.from[1]
          : last.to;
        const capturedEl = oldPieces[capturedSquare];
        if (capturedEl && !used.has(capturedEl)) {
          ghost = capturedEl.cloneNode(true);
          ghost.className = 'board-piece board-ghost';
          ghost.style.left = capturedEl.style.left;
          ghost.style.top = capturedEl.style.top;
        }
      }

      const piecePositions = [];
      const keep = new Set();
      for (const p of data) {
        let el = reuse.get(p.name);
        if (!el) {
          el = document.createElement('div');
          el.className = 'board-piece';
          el.innerHTML = U.pieceSVG(p.type, p.color, this.options.theme);
          this.piecesEl.appendChild(el);
        } else if (el.dataset.type !== p.type || el.dataset.color !== p.color) {
          el.innerHTML = U.pieceSVG(p.type, p.color, this.options.theme);
        }
        keep.add(el);
        el.dataset.square = p.name;
        el.dataset.type = p.type;
        el.dataset.color = p.color;
        el.style.left = (p.vc * 12.5) + '%';
        el.style.top = (p.vr * 12.5) + '%';
        p.el = el;
        piecePositions.push(p);
      }

      // Reused pieces stay attached. Detaching and re-inserting all 32 pieces
      // on every move made the browser recalculate layout and repaint the
      // whole board on weak phones.
      for (const old of Object.values(oldPieces)) {
        if (!keep.has(old) && old.parentNode === this.piecesEl) old.remove();
      }
      this.pieces = piecePositions;

      if (ghost) {
        this.piecesEl.appendChild(ghost);
        const fade = ghost.animate([
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(.72)' }
        ], { duration: 190, easing: 'ease-out', fill: 'both' });
        fade.onfinish = () => ghost.remove();
        setTimeout(() => ghost.remove(), 260);
      }

      if (shouldAnimate) {
        for (const p of piecePositions) {
          if (p.fromVc == null) continue;
          const dx = (p.fromVc - p.vc) * 12.5;
          const dy = (p.fromVr - p.vr) * 12.5;
          if (!dx && !dy) continue;
          p.el.style.zIndex = '6';
          p.el.style.willChange = 'transform';
          const moveAnim = p.el.animate([
            { transform: `translate(${dx}%, ${dy}%) scale(.97)`, offset: 0 },
            { transform: `translate(${dx * .28}%, ${dy * .28}%) scale(1.035)`, offset: .55 },
            { transform: 'translate(0,0) scale(1)', offset: 1 }
          ], { duration, easing: 'cubic-bezier(.2,.75,.25,1)' });
          moveAnim.onfinish = () => {
            if (!p.el.isConnected) return;
            p.el.style.zIndex = '';
            p.el.style.willChange = '';
          };
        }
      }
    }

    _parse(name) {
      const f = FILES.indexOf(name[0]);
      return [f, 8 - parseInt(name[1], 10)];
    }

    _drawBadge(badge) {
      if (!this.badgesEl) return;
      this.badgesEl.innerHTML = '';
      if (!badge || !badge.square) return;
      const [file, row] = this._parse(badge.square);
      if (!Number.isFinite(file) || !Number.isFinite(row)) return;
      const [vc, vr] = this._visual(file, row);
      const wrap = document.createElement('div');
      wrap.className = 'board-review-badge';
      wrap.style.left = (vc * 12.5) + '%';
      wrap.style.top = (vr * 12.5) + '%';
      const dot = document.createElement('span');
      dot.className = 'brb-dot ' + (badge.category || '');
      dot.innerHTML = U.reviewIcon(badge.category, badge.short, 18, 'review-glyph');
      if (badge.label) {
        dot.title = badge.label;
        dot.setAttribute('aria-label', badge.label);
      }
      wrap.appendChild(dot);
      this.badgesEl.appendChild(wrap);
    }

    _drawArrows(arrows) {
      // Arrows are painted under the pieces (see .board-arrows): the shaft comes
      // out from behind the piece it starts on instead of being drawn across its
      // artwork. The tip is pulled back to the edge of a piece standing on the
      // target square, so the whole head stays visible instead of disappearing
      // behind that piece.
      this.arrowsEl.innerHTML = '';
      // Half-size of a piece silhouette, used to stop the tip at its edge.
      const pieceRX = 0.34, pieceRY = 0.44;
      for (const a of arrows) {
        if (!a || !a.from || !a.to) continue;
        const [ff, fr] = this._parse(a.from);
        const [tf, tr] = this._parse(a.to);
        const [fvc, fvr] = this._visual(ff, fr);
        const [tvc, tvr] = this._visual(tf, tr);
        const x1 = fvc + .5, y1 = fvr + .5, x2 = tvc + .5, y2 = tvr + .5;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const color = a.color || (global.App && global.App.arrowColor ? App.arrowColor('hint') : '#f0b93b');
        let tip = 0;
        try {
          const occupied = this.game && typeof this.game.get === 'function' && this.game.get(a.to);
          if (occupied) {
            const cos = Math.cos(angle), sin = Math.sin(angle);
            tip = (1 / Math.sqrt((cos / pieceRX) ** 2 + (sin / pieceRY) ** 2)) + 0.02;
          }
        } catch (err) { tip = 0; }
        const ex = x2 - Math.cos(angle) * tip, ey = y2 - Math.sin(angle) * tip;
        const head = 0.28;
        const hx = ex - Math.cos(angle) * head, hy = ey - Math.sin(angle) * head;
        const left = [hx + Math.cos(angle + Math.PI / 2) * head * .65, hy + Math.sin(angle + Math.PI / 2) * head * .65];
        const right = [hx + Math.cos(angle - Math.PI / 2) * head * .65, hy + Math.sin(angle - Math.PI / 2) * head * .65];
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', x1); line.setAttribute('y1', y1);
        line.setAttribute('x2', hx); line.setAttribute('y2', hy);
        line.setAttribute('stroke', color); line.setAttribute('stroke-width', '.12');
        line.setAttribute('stroke-linecap', 'round'); line.setAttribute('opacity', '.9');
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        poly.setAttribute('points', `${ex},${ey} ${left[0]},${left[1]} ${right[0]},${right[1]}`);
        poly.setAttribute('fill', color); poly.setAttribute('opacity', '.9');
        this.arrowsEl.appendChild(line); this.arrowsEl.appendChild(poly);
      }
    }

    flash(type) {
      this.flashEl.className = 'board-flash ' + type;
      setTimeout(() => { this.flashEl.className = 'board-flash'; }, 420);
    }

    _down(e) {
      if (!this.options.interactive || !this.game) return;
      if (e.button !== undefined && e.button !== 0) return;
      this._finishReturn();
      this._finishDropAnim();
      this._setDropTarget(null);
      const sq = this._squareAt(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      if (this.options.tapOnly) {
        if (this.options.onSquare) this.options.onSquare(sq.name, sq);
        return;
      }
      this.host.setPointerCapture(e.pointerId);
      const piece = this.game.get(sq.name);
      const turn = this.game.turn();
      this.pointer = { id: e.pointerId, start: sq, moved: false, x: e.clientX, y: e.clientY };
      if (piece && piece.color === turn) {
        const el = this._pieceEl(sq.name);
        const already = this.options.selected === sq.name;
        const r = this._rect;
        this.drag = {
          square: sq.name, el, active: false, toggleOnTap: already,
          vc: sq.vc, vr: sq.vr,
          rect: r,
          cellW: r ? r.width / 8 : 0, cellH: r ? r.height / 8 : 0,
          startX: e.clientX, startY: e.clientY,
          tx: 0, ty: 0,
          tilt: 0, tiltVel: 0, vx: 0,
          lastX: e.clientX, lastMoveAt: performance.now(),
          motionFrame: 0, lastFrame: 0
        };
        if (el) el.classList.add('held');
        if (!already) {
          this.options.selected = sq.name;
          if (this.options.onSelect) this.options.onSelect(sq.name);
        }
        // Let the freshly created legal-move markers paint at their base size,
        // then grow them smoothly while the piece is held.
        this._scheduleHold();
        if (already) return;
      } else if (this.options.selected) {
        const target = (this.options.legal || []).find((m) => m.to === sq.name);
        if (target) {
          this.options.onMove && this.options.onMove(target.from, target.to, target);
          this.options.selected = null;
        } else if (piece && piece.color === turn) {
          this.options.selected = sq.name;
          this.options.onSelect && this.options.onSelect(sq.name);
        } else {
          this.options.selected = null;
          this.options.onSelect && this.options.onSelect(null);
        }
      }
    }

    _pieceEl(name) {
      return this.piecesEl.querySelector(`.board-piece[data-square="${name}"]`);
    }

    _move(e) {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      const dx = e.clientX - this.pointer.x, dy = e.clientY - this.pointer.y;
      if (!this.pointer.moved && Math.hypot(dx, dy) > 5) this.pointer.moved = true;
      if (this.drag && this.drag.el && this.pointer.moved) {
        const d = this.drag;
        d.active = true;
        d.el.classList.add('dragging');
        this._positionDrag(d, e.clientX, e.clientY);
        const hover = this._squareAt(e.clientX, e.clientY, d.rect);
        this._setDropTarget(hover && this._renderedLegal.has(hover.name) ? hover.name : null);
        d.el.style.zIndex = 12;
        // Horizontal pointer velocity drives the lean. The base is positioned
        // exactly under the finger; the spring below lets the top trail it.
        const now = performance.now();
        const dt = Math.max(8, now - d.lastMoveAt);
        const instVx = (e.clientX - d.lastX) / dt;
        d.vx = d.vx * .5 + instVx * .5;
        d.lastX = e.clientX;
        d.lastMoveAt = now;
        this._startDragMotion(d);
      }
    }

    // Put the visual base of the piece (not its centre) under the finger.
    _positionDrag(d, clientX, clientY) {
      if (!d || !d.el) return;
      // Measure the board once per gesture. Reading getBoundingClientRect on
      // every pointermove forced a layout on each frame on weaker devices.
      if (!d.rect) d.rect = this.host.getBoundingClientRect();
      if (!d.cellW) d.cellW = d.rect.width / 8;
      if (!d.cellH) d.cellH = d.rect.height / 8;
      d.tx = clientX - (d.rect.left + d.vc * d.cellW + d.cellW / 2);
      d.ty = clientY - (d.rect.top + d.vr * d.cellH + d.cellH * PIECE_BASE_Y);
      if (this.webMode) {
        // Follow the cursor from the exact grab point: the piece keeps its
        // place under the mouse instead of jumping up to sit on its base.
        d.tx = clientX - d.startX;
        d.ty = clientY - d.startY;
      }
      d.el.style.transform = `translate3d(${d.tx.toFixed(2)}px, ${d.ty.toFixed(2)}px, 0)`;
    }

    _startDragMotion(d) {
      if (!d || !d.el || d.motionFrame) return;
      d.lastFrame = performance.now();
      const step = (now) => {
        if (this.drag !== d || !d.el) { d.motionFrame = 0; return; }
        const dt = Math.min(40, Math.max(8, now - d.lastFrame));
        d.lastFrame = now;
        // Let a flick keep leaning briefly, then settle back to vertical.
        // The idle branch is deliberately softer than the live drag spring:
        // the top keeps its inertia for a moment instead of snapping upright.
        const idle = now - d.lastMoveAt > 50;
        if (idle) d.vx *= Math.pow(.90, dt / 16.7);
        const target = Math.max(-MAX_DRAG_TILT, Math.min(MAX_DRAG_TILT, -d.vx * 18));
        const k = 1 - Math.pow(idle ? .92 : .82, dt / 16.7);
        const damp = Math.pow(idle ? .78 : .65, dt / 16.7);
        d.tiltVel += (target - d.tilt) * k;
        d.tiltVel *= damp;
        d.tilt += d.tiltVel * Math.min(2, dt / 16.7);
        // A small overshoot makes the top feel like it has inertia, but keep
        // it within a readable range.
        const limit = MAX_DRAG_TILT + 3;
        if (Math.abs(d.tilt) > limit) d.tilt = Math.sign(d.tilt) * limit;
        d.el.style.setProperty('--drag-tilt', d.tilt.toFixed(2) + 'deg');
        const settled = Math.abs(d.tilt) < .05 && Math.abs(d.tiltVel) < .05;
        if (settled && now - d.lastMoveAt > 120 && Math.abs(d.vx) < .02) {
          d.tilt = 0;
          d.tiltVel = 0;
          d.vx = 0;
          d.el.style.setProperty('--drag-tilt', '0deg');
          d.motionFrame = 0;
          return;
        }
        d.motionFrame = requestAnimationFrame(step);
      };
      d.motionFrame = requestAnimationFrame(step);
    }

    _stopDragMotion(d) {
      if (d && d.motionFrame) {
        cancelAnimationFrame(d.motionFrame);
        d.motionFrame = 0;
      }
    }

    _up(e) {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      const p = this.pointer;
      const sq = this._squareAt(e.clientX, e.clientY, this.drag && this.drag.rect);
      this._rect = null;
      this.pointer = null;
      this._endHold();
      if (this.drag) {
        const d = this.drag;
        if (d.active) {
          this._positionDrag(d, e.clientX, e.clientY);
          this._stopDragMotion(d);
        }
        this.drag = null;
        if (d.active && sq && sq.name !== d.square) {
          const target = (this.options.legal || []).find((m) => m.to === sq.name);
          if (target) {
            this.options.selected = null;
            this._skipNextAnimation = true;
            if (!target.promotion) this._dropGhost(d, target.to);
            this._cleanupDrag(d);
            this.options.onMove && this.options.onMove(target.from, target.to, target);
            return;
          }
          // dropped on illegal square: try selecting another own piece
          this._cleanupDrag(d, true);
          const piece = this.game.get(sq.name);
          if (piece && piece.color === this.game.turn()) {
            this.options.selected = sq.name;
            this.options.onSelect && this.options.onSelect(sq.name);
            return;
          }
          this.options.selected = null;
          this.options.onSelect && this.options.onSelect(null);
          return;
        }
        this._cleanupDrag(d, d.active);
        if (!d.active && sq && sq.name === d.square && d.toggleOnTap) {
          this.options.selected = null;
          this.options.onSelect && this.options.onSelect(null);
        }
        return;
      }
      if (p && p.start && sq && sq.name !== p.start.name && !p.moved) {
        const target = (this.options.legal || []).find((m) => m.to === sq.name);
        if (target) {
          this.options.selected = null;
          this.options.onMove && this.options.onMove(target.from, target.to, target);
        }
      }
    }

    _scheduleHold() {
      if (this._holdFrame) cancelAnimationFrame(this._holdFrame);
      this._holdFrame = requestAnimationFrame(() => {
        this._holdFrame = 0;
        if (this.pointer && this.drag) this.host.classList.add('holding');
      });
    }

    _endHold() {
      if (this._holdFrame) {
        cancelAnimationFrame(this._holdFrame);
        this._holdFrame = 0;
      }
      this.host.classList.remove('holding');
      this._setDropTarget(null);
    }

    _animationsEnabled() {
      if (global.App && global.App.state && global.App.state.settings && !global.App.state.settings.animate) return false;
      if (global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      return true;
    }

    _finishReturn() {
      if (this._returnTimer) {
        clearTimeout(this._returnTimer);
        this._returnTimer = 0;
      }
      const el = this._returningEl;
      this._returningEl = null;
      if (!el) return;
      el.classList.remove('returning');
      el.style.transform = '';
      el.style.zIndex = '';
      el.style.removeProperty('--drag-tilt');
    }

    _cleanupDrag(d, animate) {
      if (!d) return;
      this._stopDragMotion(d);
      if (!d.el) return;
      const el = d.el;
      this._finishReturn();
      if (animate && d.active && this._animationsEnabled()) {
        el.classList.add('returning');
        // Commit the current translated/rotated state, then release the drag
        // classes and let the piece travel back to its square a little slower.
        el.getBoundingClientRect();
        el.classList.remove('held', 'dragging');
        el.style.removeProperty('--drag-tilt');
        el.style.zIndex = '12';
        el.getBoundingClientRect();
        el.style.transform = 'translate3d(0px, 0px, 0)';
        this._returningEl = el;
        this._returnTimer = setTimeout(() => {
          this._returnTimer = 0;
          if (this._returningEl !== el) return;
          this._returningEl = null;
          el.classList.remove('returning');
          el.style.transform = '';
          el.style.zIndex = '';
          el.style.removeProperty('--drag-tilt');
        }, 310);
        return;
      }
      el.classList.remove('held', 'dragging');
      el.style.transform = '';
      el.style.zIndex = '';
      el.style.removeProperty('--drag-tilt');
    }

    // Keep a copy of the piece under the finger while the real board updates,
    // then glide it into the middle of the destination square. The real piece
    // at the destination stays hidden until the copy lands, otherwise both are
    // visible at once and the release looks like a duplicated piece.
    _dropGhost(d, to) {
      if (!d || !d.el || !d.el.isConnected) return;
      if (!this._animationsEnabled()) return;
      this._finishDropAnim();
      const startX = Number.isFinite(d.tx) ? d.tx : 0;
      const startY = Number.isFinite(d.ty) ? d.ty : 0;
      const ghost = d.el.cloneNode(true);
      ghost.classList.remove('held');
      ghost.classList.add('drop-ghost');
      ghost.style.transform = `translate3d(${startX}px, ${startY}px, 0)`;
      ghost.style.zIndex = '16';
      this.host.appendChild(ghost);
      // Flush layout so the enlarged drag state is the transition start.
      ghost.getBoundingClientRect();
      ghost.classList.remove('dragging');
      const [sf, sr] = this._parse(d.square);
      const [tf, tr] = this._parse(to);
      const [svc, svr] = this._visual(sf, sr);
      const [tvc, tvr] = this._visual(tf, tr);
      const cellW = d.cellW || this.host.clientWidth / 8;
      const cellH = d.cellH || this.host.clientHeight / 8;
      const tx = (tvc - svc) * cellW;
      const ty = (tvr - svr) * cellH;
      const drop = { to, ghost, el: null, timer: 0, orientation: this.orientation() };
      this._dropAnim = drop;
      const finish = () => {
        if (this._dropAnim !== drop) return;
        this._finishDropAnim();
      };
      const anim = ghost.animate([
        { transform: `translate3d(${startX}px, ${startY}px, 0)` },
        { transform: `translate3d(${tx}px, ${ty}px, 0)` }
      ], { duration: 120, easing: 'cubic-bezier(.2,.8,.3,1)' });
      anim.onfinish = finish;
      drop.timer = setTimeout(finish, 200);
    }

    // The board re-renders before the drop copy finishes. Hide the real piece
    // on the destination square for those ~120 ms so only the flying copy is
    // visible; it is revealed exactly when the copy is removed.
    _applyDropHidden(last) {
      const drop = this._dropAnim;
      if (!drop) return;
      if (!last || last.to !== drop.to || this.orientation() !== drop.orientation || !drop.ghost.isConnected) {
        this._finishDropAnim();
        return;
      }
      const el = this._pieceEl(drop.to);
      if (!el) return;
      if (drop.el && drop.el !== el) drop.el.classList.remove('drop-hidden');
      drop.el = el;
      el.classList.add('drop-hidden');
    }

    _finishDropAnim() {
      const drop = this._dropAnim;
      if (!drop) return;
      this._dropAnim = null;
      if (drop.timer) {
        clearTimeout(drop.timer);
        drop.timer = 0;
      }
      if (drop.ghost && drop.ghost.isConnected) drop.ghost.remove();
      if (drop.el && drop.el.isConnected) drop.el.classList.remove('drop-hidden');
      const current = this._pieceEl(drop.to);
      if (current) current.classList.remove('drop-hidden');
    }

    _cancel() {
      this._rect = null;
      this.pointer = null;
      this._endHold();
      const d = this.drag;
      this.drag = null;
      this._cleanupDrag(d, !!(d && d.active));
    }
  }

  // A tiny static board preview (top-left 4x4 crop of a FEN) for cards.
  function miniBoard(fen, size) {
    const g = new C.Chess(fen);
    let html = '<div class="mini-board" aria-hidden="true">';
    for (let row = 0; row < 4; row++) {
      for (let file = 0; file < 4; file++) {
        const p = g.board[file + row * 16];
        const light = (row + file) % 2 === 0;
        html += `<i class="${light ? 'l' : 'd'}">${p ? U.pieceSVG('pnbrqk'[(p & 7) - 1], p >= 8 ? 'b' : 'w') : ''}</i>`;
      }
    }
    return html + '</div>';
  }

  global.GambitBoard = { BoardView, miniBoard };
})(window);
