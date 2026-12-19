/* Gambit Chess — offline content: bots, lessons, puzzles, historic games. */
(function (global) {
  'use strict';

  const CPU_MIN = 600;
  const CPU_MAX = 2800;

  // The 16 human opponents use the exact same portrait set as the player's
  // profile avatars. Keeping one source list avoids copying files twice.
  const AVATARS = Array.from({ length: 16 }, (_, i) => ({
    src: 'img/avatars/human' + String(i + 1).padStart(2, '0') + '.png'
  }));

  const BOTS = [
    { id: 'tim', name: 'Тим', nameAcc: 'Тима', nameInstr: 'Тимом', rating: 600, country: 'US', avatar: 0, tier: 'beginner', tag: 'Весёлый новичок' },
    { id: 'mary', name: 'Мэри', nameAcc: 'Мэри', nameInstr: 'Мэри', rating: 750, country: 'CA', avatar: 1, tier: 'beginner', tag: 'Любит простые размены' },
    { id: 'mark', name: 'Марк', nameAcc: 'Марка', nameInstr: 'Марком', rating: 900, country: 'DE', avatar: 2, tier: 'beginner', tag: 'Знает дебютные ловушки' },
    { id: 'boris', name: 'Борис', nameAcc: 'Бориса', nameInstr: 'Борисом', rating: 1050, country: 'RU', avatar: 3, tier: 'beginner', tag: 'Крепкая защита' },
    { id: 'sofia', name: 'София', nameAcc: 'Софию', nameInstr: 'Софией', rating: 1200, country: 'BR', avatar: 4, tier: 'intermediate', tag: 'Играет быстро и смело' },
    { id: 'aisha', name: 'Аиша', nameAcc: 'Аишу', nameInstr: 'Аишей', rating: 1350, country: 'US', avatar: 5, tier: 'intermediate', tag: 'Опасна в атаке' },
    { id: 'elena', name: 'Елена', nameAcc: 'Елену', nameInstr: 'Еленой', rating: 1500, country: 'ES', avatar: 6, tier: 'intermediate', tag: 'Точный позиционный игрок' },
    { id: 'daniel', name: 'Дэниел', nameAcc: 'Дэниела', nameInstr: 'Дэниелом', rating: 1650, country: 'CA', avatar: 7, tier: 'intermediate', tag: 'Уверенно разыгрывает дебют' },
    { id: 'rafael', name: 'Рафаэль', nameAcc: 'Рафаэля', nameInstr: 'Рафаэлем', rating: 1800, country: 'AR', avatar: 8, tier: 'intermediate', tag: 'Считает варианты глубоко' },
    { id: 'anna', name: 'Анна', nameAcc: 'Анну', nameInstr: 'Анной', rating: 1950, country: 'FR', avatar: 9, tier: 'intermediate', tag: 'Находит скрытые ресурсы' },
    { id: 'zoya', name: 'Зоя', nameAcc: 'Зою', nameInstr: 'Зоей', rating: 2100, country: 'RU', avatar: 10, tier: 'advanced', tag: 'Любит нестандартные идеи' },
    { id: 'oscar', name: 'Оскар', nameAcc: 'Оскара', nameInstr: 'Оскаром', rating: 2250, country: 'NO', avatar: 11, tier: 'advanced', tag: 'Мастер тактики' },
    { id: 'mia', name: 'Мия', nameAcc: 'Мию', nameInstr: 'Мией', rating: 2400, country: 'US', avatar: 12, tier: 'advanced', tag: 'Холодная и точная' },
    { id: 'klara', name: 'Клара', nameAcc: 'Клару', nameInstr: 'Кларой', rating: 2550, country: 'DE', avatar: 13, tier: 'advanced', tag: 'Почти непобедима' },
    { id: 'jay', name: 'Джей', nameAcc: 'Джея', nameInstr: 'Джеем', rating: 2700, country: 'CA', avatar: 14, tier: 'advanced', tag: 'Гроссмейстер атаки' },
    { id: 'alexander', name: 'Александр', nameAcc: 'Александра', nameInstr: 'Александром', rating: 2800, country: 'RU', avatar: 15, tier: 'advanced', tag: 'Финальный босс' },
    { id: 'processor', name: 'Движок', nameAcc: 'Движок', nameInstr: 'Движком', rating: 1200, country: null, avatar: -1, tier: 'special', isProcessor: true, tag: 'Настраиваемая сложность' },
    { id: 'mittens', name: 'Миттенс', nameAcc: 'Миттенса', nameInstr: 'Миттенсом', rating: 300, country: null, avatar: 16, avatarSrc: 'img/avatars/mittens.png', avatarSrcRed: 'img/avatars/mittens-red.png', tier: 'special', isSpecial: true, tag: '20 ходов слабый → Патрисия' }
  ];

  const TIME_CONTROLS = [
    { id: '1+0', label: '1 мин', sub: 'Пуля', minutes: 1, inc: 0 },
    { id: '3+2', label: '3 | 2', sub: 'Блиц', minutes: 3, inc: 2 },
    { id: '5+0', label: '5 мин', sub: 'Блиц', minutes: 5, inc: 0 },
    { id: '10+0', label: '10 мин', sub: 'Рапид', minutes: 10, inc: 0 },
    { id: '15+10', label: '15 | 10', sub: 'Рапид', minutes: 15, inc: 10 },
    { id: '0', label: '∞', sub: 'Без часов', minutes: 0, inc: 0 }
  ];

  // 193 UN member states, the two UN observers (Vatican and Palestine),
  // plus Kosovo and Taiwan. The flag sprite is generated in this exact order.
  const COUNTRIES = [
    { code: 'AU', name: 'Австралия' },
    { code: 'AT', name: 'Австрия' },
    { code: 'AZ', name: 'Азербайджан' },
    { code: 'AL', name: 'Албания' },
    { code: 'DZ', name: 'Алжир' },
    { code: 'AO', name: 'Ангола' },
    { code: 'AD', name: 'Андорра' },
    { code: 'AG', name: 'Антигуа и Барбуда' },
    { code: 'AR', name: 'Аргентина' },
    { code: 'AM', name: 'Армения' },
    { code: 'AF', name: 'Афганистан' },
    { code: 'BS', name: 'Багамы' },
    { code: 'BD', name: 'Бангладеш' },
    { code: 'BB', name: 'Барбадос' },
    { code: 'BH', name: 'Бахрейн' },
    { code: 'BY', name: 'Беларусь' },
    { code: 'BZ', name: 'Белиз' },
    { code: 'BE', name: 'Бельгия' },
    { code: 'BJ', name: 'Бенин' },
    { code: 'BG', name: 'Болгария' },
    { code: 'BO', name: 'Боливия' },
    { code: 'BA', name: 'Босния и Герцеговина' },
    { code: 'BW', name: 'Ботсвана' },
    { code: 'BR', name: 'Бразилия' },
    { code: 'BN', name: 'Бруней' },
    { code: 'BF', name: 'Буркина-Фасо' },
    { code: 'BI', name: 'Бурунди' },
    { code: 'BT', name: 'Бутан' },
    { code: 'VU', name: 'Вануату' },
    { code: 'VA', name: 'Ватикан' },
    { code: 'GB', name: 'Великобритания' },
    { code: 'HU', name: 'Венгрия' },
    { code: 'VE', name: 'Венесуэла' },
    { code: 'TL', name: 'Восточный Тимор' },
    { code: 'VN', name: 'Вьетнам' },
    { code: 'GA', name: 'Габон' },
    { code: 'HT', name: 'Гаити' },
    { code: 'GY', name: 'Гайана' },
    { code: 'GM', name: 'Гамбия' },
    { code: 'GH', name: 'Гана' },
    { code: 'GT', name: 'Гватемала' },
    { code: 'GN', name: 'Гвинея' },
    { code: 'GW', name: 'Гвинея-Бисау' },
    { code: 'DE', name: 'Германия' },
    { code: 'HN', name: 'Гондурас' },
    { code: 'GD', name: 'Гренада' },
    { code: 'GR', name: 'Греция' },
    { code: 'GE', name: 'Грузия' },
    { code: 'DK', name: 'Дания' },
    { code: 'DJ', name: 'Джибути' },
    { code: 'DM', name: 'Доминика' },
    { code: 'DO', name: 'Доминиканская Республика' },
    { code: 'CD', name: 'ДР Конго' },
    { code: 'EG', name: 'Египет' },
    { code: 'ZM', name: 'Замбия' },
    { code: 'ZW', name: 'Зимбабве' },
    { code: 'IL', name: 'Израиль' },
    { code: 'IN', name: 'Индия' },
    { code: 'ID', name: 'Индонезия' },
    { code: 'JO', name: 'Иордания' },
    { code: 'IQ', name: 'Ирак' },
    { code: 'IR', name: 'Иран' },
    { code: 'IE', name: 'Ирландия' },
    { code: 'IS', name: 'Исландия' },
    { code: 'ES', name: 'Испания' },
    { code: 'IT', name: 'Италия' },
    { code: 'YE', name: 'Йемен' },
    { code: 'CV', name: 'Кабо-Верде' },
    { code: 'KZ', name: 'Казахстан' },
    { code: 'KH', name: 'Камбоджа' },
    { code: 'CM', name: 'Камерун' },
    { code: 'CA', name: 'Канада' },
    { code: 'QA', name: 'Катар' },
    { code: 'KE', name: 'Кения' },
    { code: 'CY', name: 'Кипр' },
    { code: 'KG', name: 'Киргизия' },
    { code: 'KI', name: 'Кирибати' },
    { code: 'CN', name: 'Китай' },
    { code: 'CO', name: 'Колумбия' },
    { code: 'KM', name: 'Коморы' },
    { code: 'XK', name: 'Косово' },
    { code: 'CR', name: 'Коста-Рика' },
    { code: 'CI', name: 'Кот-д’Ивуар' },
    { code: 'CU', name: 'Куба' },
    { code: 'KW', name: 'Кувейт' },
    { code: 'LA', name: 'Лаос' },
    { code: 'LV', name: 'Латвия' },
    { code: 'LS', name: 'Лесото' },
    { code: 'LR', name: 'Либерия' },
    { code: 'LB', name: 'Ливан' },
    { code: 'LY', name: 'Ливия' },
    { code: 'LT', name: 'Литва' },
    { code: 'LI', name: 'Лихтенштейн' },
    { code: 'LU', name: 'Люксембург' },
    { code: 'MU', name: 'Маврикий' },
    { code: 'MR', name: 'Мавритания' },
    { code: 'MG', name: 'Мадагаскар' },
    { code: 'MW', name: 'Малави' },
    { code: 'MY', name: 'Малайзия' },
    { code: 'ML', name: 'Мали' },
    { code: 'MV', name: 'Мальдивы' },
    { code: 'MT', name: 'Мальта' },
    { code: 'MA', name: 'Марокко' },
    { code: 'MH', name: 'Маршалловы Острова' },
    { code: 'MX', name: 'Мексика' },
    { code: 'FM', name: 'Микронезия' },
    { code: 'MZ', name: 'Мозамбик' },
    { code: 'MD', name: 'Молдова' },
    { code: 'MC', name: 'Монако' },
    { code: 'MN', name: 'Монголия' },
    { code: 'MM', name: 'Мьянма' },
    { code: 'NA', name: 'Намибия' },
    { code: 'NR', name: 'Науру' },
    { code: 'NP', name: 'Непал' },
    { code: 'NE', name: 'Нигер' },
    { code: 'NG', name: 'Нигерия' },
    { code: 'NL', name: 'Нидерланды' },
    { code: 'NI', name: 'Никарагуа' },
    { code: 'NZ', name: 'Новая Зеландия' },
    { code: 'NO', name: 'Норвегия' },
    { code: 'AE', name: 'ОАЭ' },
    { code: 'OM', name: 'Оман' },
    { code: 'PK', name: 'Пакистан' },
    { code: 'PW', name: 'Палау' },
    { code: 'PS', name: 'Палестина' },
    { code: 'PA', name: 'Панама' },
    { code: 'PG', name: 'Папуа — Новая Гвинея' },
    { code: 'PY', name: 'Парагвай' },
    { code: 'PE', name: 'Перу' },
    { code: 'PL', name: 'Польша' },
    { code: 'PT', name: 'Португалия' },
    { code: 'CG', name: 'Республика Конго' },
    { code: 'RU', name: 'Россия' },
    { code: 'RW', name: 'Руанда' },
    { code: 'RO', name: 'Румыния' },
    { code: 'SV', name: 'Сальвадор' },
    { code: 'WS', name: 'Самоа' },
    { code: 'SM', name: 'Сан-Марино' },
    { code: 'ST', name: 'Сан-Томе и Принсипи' },
    { code: 'SA', name: 'Саудовская Аравия' },
    { code: 'KP', name: 'Северная Корея' },
    { code: 'MK', name: 'Северная Македония' },
    { code: 'SC', name: 'Сейшелы' },
    { code: 'SN', name: 'Сенегал' },
    { code: 'VC', name: 'Сент-Винсент и Гренадины' },
    { code: 'KN', name: 'Сент-Китс и Невис' },
    { code: 'LC', name: 'Сент-Люсия' },
    { code: 'RS', name: 'Сербия' },
    { code: 'SG', name: 'Сингапур' },
    { code: 'SY', name: 'Сирия' },
    { code: 'SK', name: 'Словакия' },
    { code: 'SI', name: 'Словения' },
    { code: 'SB', name: 'Соломоновы Острова' },
    { code: 'SO', name: 'Сомали' },
    { code: 'SD', name: 'Судан' },
    { code: 'SR', name: 'Суринам' },
    { code: 'US', name: 'США' },
    { code: 'SL', name: 'Сьерра-Леоне' },
    { code: 'TJ', name: 'Таджикистан' },
    { code: 'TH', name: 'Таиланд' },
    { code: 'TW', name: 'Тайвань' },
    { code: 'TZ', name: 'Танзания' },
    { code: 'TG', name: 'Того' },
    { code: 'TO', name: 'Тонга' },
    { code: 'TT', name: 'Тринидад и Тобаго' },
    { code: 'TV', name: 'Тувалу' },
    { code: 'TN', name: 'Тунис' },
    { code: 'TM', name: 'Туркменистан' },
    { code: 'TR', name: 'Турция' },
    { code: 'UG', name: 'Уганда' },
    { code: 'UZ', name: 'Узбекистан' },
    { code: 'UA', name: 'Украина' },
    { code: 'UY', name: 'Уругвай' },
    { code: 'FJ', name: 'Фиджи' },
    { code: 'PH', name: 'Филиппины' },
    { code: 'FI', name: 'Финляндия' },
    { code: 'FR', name: 'Франция' },
    { code: 'HR', name: 'Хорватия' },
    { code: 'CF', name: 'ЦАР' },
    { code: 'TD', name: 'Чад' },
    { code: 'ME', name: 'Черногория' },
    { code: 'CZ', name: 'Чехия' },
    { code: 'CL', name: 'Чили' },
    { code: 'CH', name: 'Швейцария' },
    { code: 'SE', name: 'Швеция' },
    { code: 'LK', name: 'Шри-Ланка' },
    { code: 'EC', name: 'Эквадор' },
    { code: 'GQ', name: 'Экваториальная Гвинея' },
    { code: 'ER', name: 'Эритрея' },
    { code: 'SZ', name: 'Эсватини' },
    { code: 'EE', name: 'Эстония' },
    { code: 'ET', name: 'Эфиопия' },
    { code: 'ZA', name: 'ЮАР' },
    { code: 'KR', name: 'Южная Корея' },
    { code: 'SS', name: 'Южный Судан' },
    { code: 'JM', name: 'Ямайка' },
    { code: 'JP', name: 'Япония' }
  ];

  // Sprite layout: 20 columns, 10 rows. Keep in sync with img/flags.png.
  const FLAG_COLUMNS = 20;
  const FLAG_ROWS = Math.ceil(COUNTRIES.length / FLAG_COLUMNS);
  const FLAG_POS = {};
  COUNTRIES.forEach((c, i) => { FLAG_POS[c.code] = [i % FLAG_COLUMNS, Math.floor(i / FLAG_COLUMNS)]; });

  const PUZZLE_CATEGORIES = [
    { id: 'mate1', name: 'Мат в 1', icon: 'crown', cls: 'c1', desc: 'Один решающий ход' },
    { id: 'mate2', name: 'Мат в 2', icon: 'bolt', cls: 'c2', desc: 'Форсированный мат' },
    { id: 'tactics', name: 'Тактика', icon: 'target', cls: 'c3', desc: 'Вилки, связки, двойные удары' },
    { id: 'endgame', name: 'Эндшпиль', icon: 'flag', cls: 'c4', desc: 'Точные ходы в окончаниях' }
  ];

  // Curated offline puzzle set. Solutions are UCI; the first move belongs to the player.
  // The collection is based on the Lichess puzzle database (CC0) and original compositions.
  const PUZZLES = [
    {"id":"p01","lichessId":"yXkN7","category":"mate1","fen":"rn3bkr/ppp3pp/4b3/3QN1q1/4n3/2P5/PP1P1PPP/RNB1K2R w KQ - 1 9","moves":["d5e6"],"rating":660,"side":"w","themes":["hangingPiece","kingsideAttack","mate","mateIn1","oneMove","opening"],"tag":"Незащищённая фигура","san":"Qxe6#","title":"Qxe6#"},
    {"id":"p02","lichessId":"YHvlm","category":"mate1","fen":"5r1k/1p4pp/8/1P6/3p4/Q2P4/5PPq/R4K2 w - - 2 33","moves":["a3f8"],"rating":638,"side":"w","themes":["endgame","hangingPiece","mate","mateIn1","oneMove"],"tag":"Незащищённая фигура","san":"Qxf8#","title":"Qxf8#"},
    {"id":"p03","lichessId":"LmQTG","category":"mate1","fen":"r1b3k1/ppp2rpp/2p2b2/8/2Bq4/3P4/PPP1QPPP/R3K2R w KQ - 0 13","moves":["e2e8"],"rating":680,"side":"w","themes":["mate","mateIn1","middlegame","oneMove","pin"],"tag":"Мат в один ход","san":"Qe8#","title":"Qe8#"},
    {"id":"p04","lichessId":"PLBkO","category":"mate1","fen":"r3kb1r/1bqp1pp1/p1n1p2p/1pP5/1P1NP1n1/3BB3/P1PNQPPP/R4RK1 b kq - 2 11","moves":["c7h2"],"rating":608,"side":"b","themes":["kingsideAttack","mate","mateIn1","middlegame","oneMove"],"tag":"Атака на короля","san":"Qxh2#","title":"Qxh2#"},
    {"id":"p05","lichessId":"bX294","category":"mate1","fen":"8/3R1prp/2pn1p2/1p2kP2/1PB1p1P1/P3P2P/8/2K5 w - - 3 34","moves":["d7e7"],"rating":702,"side":"w","themes":["endgame","master","mate","mateIn1","oneMove","pillsburysMate"],"tag":"Мастерская точность","san":"Re7#","title":"Re7#"},
    {"id":"p06","lichessId":"ddLM5","category":"mate1","fen":"4q1k1/5p1p/p2p1PpQ/4b3/3p3B/2p5/P4KPP/8 w - - 2 35","moves":["h6g7"],"rating":723,"side":"w","themes":["endgame","mate","mateIn1","oneMove"],"tag":"Мат в один ход","san":"Qg7#","title":"Qg7#"},
    {"id":"p07","lichessId":"AFcho","category":"mate1","fen":"1r6/7p/2pp2p1/2p5/p4K1k/P1PP1P2/1P3P2/1R6 w - - 0 27","moves":["b1h1"],"rating":574,"side":"w","themes":["endgame","mate","mateIn1","oneMove","rookEndgame"],"tag":"Мат в один ход","san":"Rh1#","title":"Rh1#"},
    {"id":"p08","lichessId":"xarKS","category":"mate2","fen":"8/5pkp/R7/5P1K/8/7P/p7/7r w - - 2 37","moves":["f5f6","g7h8","a6a8"],"rating":1055,"side":"w","themes":["endgame","mate","mateIn2","rookEndgame","short"],"tag":"Мат в два хода","san":"f6+ Kh8 Ra8#","title":"f6+"},
    {"id":"p09","lichessId":"aWCic","category":"mate2","fen":"6k1/p6r/5QK1/6P1/P7/8/8/4r3 w - - 0 64","moves":["f6d8","e1e8","d8e8"],"rating":1032,"side":"w","themes":["endgame","mate","mateIn2","queenRookEndgame","short"],"tag":"Мат в два хода","san":"Qd8+ Re8 Qxe8#","title":"Qd8+"},
    {"id":"p10","lichessId":"sFC2w","category":"mate2","fen":"r7/pp6/4QN2/q1p5/3p1k2/1P1Pn3/P1P2KP1/R7 b - - 0 31","moves":["a5d2","f2g1","d2g2"],"rating":1072,"side":"b","themes":["endgame","mate","mateIn2","short"],"tag":"Мат в два хода","san":"Qd2+ Kg1 Qxg2#","title":"Qd2+"},
    {"id":"p11","lichessId":"foht7","category":"mate2","fen":"1q3N1k/p5p1/6pb/3Q4/PP6/2P2r1P/5P2/3R1R1K b - - 0 34","moves":["f3h3","h1g1","b8h2"],"rating":1089,"side":"b","themes":["mate","mateIn2","middlegame","short"],"tag":"Мат в два хода","san":"Rxh3+ Kg1 Qh2#","title":"Rxh3+"},
    {"id":"p12","lichessId":"ZmVL2","category":"mate2","fen":"2r5/2rk1p2/p1p1p3/3pP2q/5P2/1P2P1p1/P1R1Q1P1/2R3K1 b - - 0 28","moves":["h5h2","g1f1","h2h1"],"rating":1003,"side":"b","themes":["endgame","kingsideAttack","mate","mateIn2","short"],"tag":"Атака на короля","san":"Qh2+ Kf1 Qh1#","title":"Qh2+"},
    {"id":"p13","lichessId":"4ckEu","category":"mate2","fen":"3r2k1/1Rp3r1/p7/2P2p1p/4p3/7P/P3NP1Q/q1R2K2 b - - 2 43","moves":["d8d1","c1d1","a1d1"],"rating":1105,"side":"b","themes":["mate","mateIn2","middlegame","short","xRayAttack"],"tag":"Мат в два хода","san":"Rd1+ Rxd1 Qxd1#","title":"Rd1+"},
    {"id":"p14","lichessId":"m23nn","category":"mate2","fen":"2r3k1/pp4b1/3p3q/P2Pp3/1B2Pp2/2N2Pp1/1P1QB1K1/6R1 b - - 2 37","moves":["h6h2","g2f1","h2f2"],"rating":986,"side":"b","themes":["mate","mateIn2","middlegame","short"],"tag":"Мат в два хода","san":"Qh2+ Kf1 Qf2#","title":"Qh2+"},
    {"id":"p15","lichessId":"CYbtZ","category":"tactics","fen":"r1b1k1nr/p1p3pp/2pb1q2/8/B3p3/8/PPPP1PPP/R1BQK2R w KQkq - 2 10","moves":["a4c6","c8d7","c6a8"],"rating":1108,"side":"w","themes":["advantage","fork","opening","short"],"tag":"Вилка","san":"Bxc6+ Bd7 Bxa8","title":"Bxc6+"},
    {"id":"p16","lichessId":"WcxDq","category":"tactics","fen":"2kr3r/pppb1p1p/P4p2/2b5/5q2/5B2/1P4PP/R2Q1R1K w - - 0 22","moves":["f3b7","c8b8","f1f4"],"rating":1088,"side":"w","themes":["crushing","discoveredAttack","middlegame","short"],"tag":"Открытое нападение","san":"Bxb7+ Kb8 Rxf4","title":"Bxb7+"},
    {"id":"p17","lichessId":"o7Kwt","category":"tactics","fen":"8/3Q3p/2Rbpppk/1p1q4/1P6/P3P1PP/5P1K/8 b - - 7 48","moves":["d6g3","h2g3","d5d7"],"rating":1137,"side":"b","themes":["crushing","discoveredAttack","endgame","short"],"tag":"Открытое нападение","san":"Bxg3+ Kxg3 Qxd7","title":"Bxg3+"},
    {"id":"p18","lichessId":"b14Pz","category":"tactics","fen":"3r2k1/6pp/3P1p2/8/4r3/2R3P1/7P/2R3K1 w - - 1 44","moves":["c3c8","e4e8","d6d7","d8d7","c8e8"],"rating":1150,"side":"w","themes":["advancedPawn","crushing","deflection","endgame","long","master","pin","rookEndgame"],"tag":"Проходная пешка","san":"Rc8 Ree8 d7 Rxd7 Rxe8+","title":"Rc8"},
    {"id":"p19","lichessId":"aFzpU","category":"tactics","fen":"r1r5/1p2kpp1/pq2p1p1/2npPP2/6P1/P1N1Q2P/1PP5/2KR3R b - - 2 19","moves":["c5b3","c1b1","b6e3"],"rating":1041,"side":"b","themes":["crushing","discoveredAttack","master","middlegame","short"],"tag":"Открытое нападение","san":"Nb3+ Kb1 Qxe3","title":"Nb3+"},
    {"id":"p20","lichessId":"09aCO","category":"tactics","fen":"r7/p1RR4/1p5p/2p3p1/5k2/5P2/PP2rPKP/8 w - - 4 34","moves":["d7f7","f4e5","c7e7","e5d4","e7e2"],"rating":1163,"side":"w","themes":["crushing","endgame","long","rookEndgame","skewer"],"tag":"Ладейный эндшпиль","san":"Rf7+ Ke5 Rce7+ Kd4 Rxe2","title":"Rf7+"},
    {"id":"p21","lichessId":"GRifG","category":"tactics","fen":"1r6/2k4p/P1n2Bp1/3p4/K2P2P1/2bB3P/5P2/2R5 b - - 6 40","moves":["b8b4","a4a3","c3b2","a3a2","b2c1"],"rating":1175,"side":"b","themes":["crushing","endgame","fork","long"],"tag":"Вилка","san":"Rb4+ Ka3 Bb2+ Ka2 Bxc1","title":"Rb4+"},
    {"id":"p22","lichessId":"yQwFV","category":"endgame","fen":"3k1r2/2b5/p5pp/2P1N3/3Nb1P1/7P/P7/5RK1 b - - 2 34","moves":["f8f1","g1f1","c7e5"],"rating":1194,"side":"b","themes":["crushing","endgame","short"],"tag":"Эндшпиль","san":"Rxf1+ Kxf1 Bxe5","title":"Rxf1+"},
    {"id":"p23","lichessId":"HO7UB","category":"endgame","fen":"r3R1k1/1p1Q1p2/1Pb4p/p1P4q/3P2p1/6P1/3N1PP1/6K1 b - - 2 35","moves":["a8e8","d7e8","c6e8"],"rating":1103,"side":"b","themes":["crushing","endgame","short","xRayAttack"],"tag":"Рентген","san":"Rxe8 Qxe8+ Bxe8","title":"Rxe8"},
    {"id":"p24","lichessId":"rhzdp","category":"endgame","fen":"k6r/1p6/r5P1/2PpN3/8/8/5RK1/8 w - - 3 49","moves":["g6g7","h8g8","f2f8","a8a7","f8g8"],"rating":1215,"side":"w","themes":["advancedPawn","crushing","endgame","long","master"],"tag":"Проходная пешка","san":"g7 Rg8 Rf8+ Ka7 Rxg8","title":"g7"},
    {"id":"p25","lichessId":"ZUmdV","category":"endgame","fen":"4r1k1/p2b4/3q3p/3pNppQ/3P4/7P/PP3PP1/6K1 w - - 2 29","moves":["h5f7","g8h8","e5g6","d6g6","f7g6"],"rating":1237,"side":"w","themes":["crushing","endgame","exposedKing","long"],"tag":"Открытый король","san":"Qf7+ Kh8 Ng6+ Qxg6 Qxg6","title":"Qf7+"},
    {"id":"p26","lichessId":"WTyPM","category":"endgame","fen":"3Q4/5ppk/1pp3q1/1b1p4/3P4/1rP5/3B2PP/4R1K1 w - - 0 32","moves":["d8h4","g6h6","d2h6"],"rating":1258,"side":"w","themes":["crushing","endgame","short"],"tag":"Эндшпиль","san":"Qh4+ Qh6 Bxh6","title":"Qh4+"},
    {"id":"p27","lichessId":"jLlbB","category":"endgame","fen":"8/3k4/1p5p/pP6/P1p1pK1P/6P1/8/8 w - - 0 46","moves":["f4e4","c4c3","e4d3","h6h5","d3c3"],"rating":1028,"side":"w","themes":["crushing","endgame","long","pawnEndgame"],"tag":"Пешечный эндшпиль","san":"Kxe4 c3 Kd3 h5 Kxc3","title":"Kxe4"},
    {"id":"p28","lichessId":"JQ5F3","category":"endgame","fen":"2k5/1pp2p2/p7/PbR3Bp/4B1p1/2pr2P1/4p2P/4R2K b - - 5 34","moves":["d3d1","e4f5","c8b8","h1g2","d1e1"],"rating":1296,"side":"b","themes":["crushing","defensiveMove","endgame","long"],"tag":"Эндшпиль","san":"Rd1 Bf5+ Kb8 Kg2 Rxe1","title":"Rd1"}  ];

  const course = global.GambitLessons || { CHAPTERS: [], LESSONS: [] };
  const LESSON_CHAPTERS = course.CHAPTERS || [];
  const LEGACY_LESSON_MAP = {
    board: ['board'],
    pawn: ['pawn'],
    knight: ['knight'],
    sliders: ['bishop', 'rook'],
    royals: ['royals'],
    castling: ['castling'],
    enpassant: ['enpassant'],
    promotion: ['promotion'],
    checkmate: ['checkmate'],
    fork: ['fork'],
    opening: ['opening']
  };
  const LEGACY_LESSON_IDS = Object.keys(LEGACY_LESSON_MAP);

  const LESSONS = (course.LESSONS || []).map((lesson, index) => {
    const chapter = LESSON_CHAPTERS.find((c) => c.id === lesson.chapterId) || null;
    return Object.assign({}, lesson, {
      unit: chapter ? chapter.short : 'Уроки',
      chapterTitle: chapter ? chapter.title : '',
      order: lesson.order || index + 1
    });
  });

  const LESSON_BY_ID = new Map(LESSONS.map((lesson) => [lesson.id, lesson]));
  const CHAPTER_BY_ID = new Map(LESSON_CHAPTERS.map((chapter) => [chapter.id, chapter]));

  function getChapter(id) {
    return CHAPTER_BY_ID.get(id) || null;
  }

  function getLesson(id) {
    return LESSON_BY_ID.get(id) || null;
  }

  function getChapterLessons(chapterId) {
    return LESSONS.filter((lesson) => lesson.chapterId === chapterId)
      .sort((a, b) => a.order - b.order);
  }

  function getNextLesson(id) {
    const lesson = getLesson(id);
    if (!lesson) return null;
    const chapterLessons = getChapterLessons(lesson.chapterId);
    const index = chapterLessons.findIndex((item) => item.id === id);
    return index >= 0 ? (chapterLessons[index + 1] || null) : null;
  }

  function getChapterGate(chapterId) {
    const chapter = getChapter(chapterId);
    return chapter && chapter.gate ? chapter.gate : null;
  }

  function ratingRank(r) {
    if (r < 800) return 'Новичок';
    if (r < 1200) return 'Любитель';
    if (r < 1600) return 'Клубный игрок';
    if (r < 2000) return 'Опытный игрок';
    if (r < 2400) return 'Эксперт';
    return 'Мастер';
  }

  function normalizeCpuRating(rating) {
    const n = Number(rating);
    const safe = Number.isFinite(n) ? n : 1200;
    const step = Math.round(safe / 100) * 100;
    return Math.max(CPU_MIN, Math.min(CPU_MAX, step));
  }

  function cpuRating() {
    try {
      return normalizeCpuRating(global.App && global.App.state && global.App.state.prefs
        ? global.App.state.prefs.processorRating
        : 1200);
    } catch (e) {
      return 1200;
    }
  }

  function findHumanByRating(rating) {
    const n = Number(rating);
    let best = null;
    let bestDist = Infinity;
    for (const b of BOTS) {
      if (b.isProcessor || b.isSpecial) continue;
      const d = Math.abs(b.rating - n);
      if (d < bestDist) { best = b; bestDist = d; }
    }
    return best || BOTS[0];
  }

  function getBot(key, ratingOverride) {
    let bot = null;
    if (typeof key === 'string' && key) {
      bot = BOTS.find((b) => b.id === key) || null;
      if (!bot && /^\d+$/.test(key)) bot = findHumanByRating(parseInt(key, 10));
    } else if (typeof key === 'number' && Number.isFinite(key)) {
      bot = findHumanByRating(key);
    }
    if (!bot) bot = BOTS[0];
    if (bot.isProcessor) {
      const rating = normalizeCpuRating(ratingOverride != null ? ratingOverride : cpuRating());
      return Object.assign({}, bot, {
        rating,
        tag: 'Сложность ' + rating + ' · настраивается'
      });
    }
    return bot;
  }

  global.GambitData = {
    BOTS, TIME_CONTROLS, COUNTRIES, FLAG_POS, FLAG_COLUMNS, FLAG_ROWS, PUZZLE_CATEGORIES, PUZZLES, LESSONS,
    LESSON_CHAPTERS, LEGACY_LESSON_MAP, LEGACY_LESSON_IDS,
    AVATARS, CPU_MIN, CPU_MAX, normalizeCpuRating, cpuRating,
    ratingRank,
    getBot, getChapter, getLesson, getChapterLessons, getNextLesson, getChapterGate,
    getTimeControl(id) { return TIME_CONTROLS.find((t) => t.id === id) || TIME_CONTROLS[2]; }
  };
})(window);
