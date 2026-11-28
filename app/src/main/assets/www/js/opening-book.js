/* Chessy — small curated opening book.
   UCI move sequences. A move is marked Book when the whole prefix from the
   initial position belongs to one of these common opening lines. */
(function (global) {
  'use strict';
  global.ChessyOpeningBook = {
    version: 1,
    source: 'Chessy curated opening lines',
    lines: [
      ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5'],                       // Italian
      ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'],                       // Spanish
      ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'd2d4', 'e5d4'],                       // Scotch
      ['e2e4', 'e7e5', 'g1f3', 'g8f6'],                                       // Petrov
      ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6'], // Najdorf
      ['e2e4', 'c7c5', 'g1f3', 'b8c6', 'd2d4', 'c5d4', 'f3d4'],               // Open Sicilian
      ['e2e4', 'c7c5', 'b1c3', 'b8c6', 'g2g3'],                               // Closed Sicilian
      ['e2e4', 'e7e6', 'd2d4', 'd7d5'],                                       // French
      ['e2e4', 'c7c6', 'd2d4', 'd7d5'],                                       // Caro-Kann
      ['e2e4', 'd7d5'],                                                       // Scandinavian
      ['e2e4', 'g8f6'],                                                       // Alekhine
      ['e2e4', 'd7d6'],                                                       // Pirc
      ['d2d4', 'd7d5', 'c2c4', 'e7e6'],                                       // Queen's Gambit Declined
      ['d2d4', 'd7d5', 'c2c4', 'c7c6'],                                       // Slav
      ['d2d4', 'd7d5', 'c2c4', 'd5c4'],                                       // Queen's Gambit Accepted
      ['d2d4', 'g8f6', 'c2c4', 'g7g6', 'b1c3', 'f8g7', 'e2e4', 'd7d6'],       // King's Indian
      ['d2d4', 'g8f6', 'c2c4', 'e7e6', 'b1c3', 'f8b4'],                       // Nimzo-Indian
      ['d2d4', 'g8f6', 'c2c4', 'e7e6', 'g1f3', 'b7b6'],                       // Queen's Indian
      ['d2d4', 'g8f6', 'c2c4', 'e7e6', 'g2g3'],                               // Catalan
      ['d2d4', 'g8f6', 'c1f4', 'd7d5', 'e2e3'],                               // London
      ['d2d4', 'g8f6', 'g1f3', 'g7g6', 'c2c4', 'f8g7'],                       // King's Indian setup
      ['c2c4', 'e7e5', 'b1c3', 'g8f6'],                                       // English
      ['c2c4', 'c7c5', 'b1c3', 'b8c6'],                                       // Symmetrical English
      ['g1f3', 'd7d5', 'c2c4', 'e7e6'],                                       // Reti
      ['g1f3', 'g8f6', 'c2c4', 'g7g6'],                                       // Reti / KID
      ['e2e4', 'e7e5', 'f2f4'],                                               // King's Gambit
      ['e2e4', 'e7e5', 'b1c3'],                                               // Vienna
      ['e2e4', 'e7e5', 'f1c4'],                                               // Bishop's Opening
      ['d2d4', 'd7d5', 'c1f4'],                                               // London early
      ['d2d4', 'd7d5', 'g1f3', 'g8f6', 'c2c4']                                // QGD
    ]
  };
})(window);
