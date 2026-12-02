/* Gambit Chess — original vector assets: pieces, avatars, flags, icons. */
(function (global) {
  'use strict';

  const base = `
    <path d="M27 80H73C75.7 80 77.8 81.8 78.6 84.4L79.7 88.2C80.7 91.8 78.1 94.5 74.5 94.5H25.5C21.9 94.5 19.3 91.8 20.3 88.2L21.4 84.4C22.2 81.8 24.3 80 27 80Z"
      fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.7" stroke-linejoin="round"/>
    <path d="M30 87c12.5 1.4 27.5 1.4 40 0" fill="none" stroke="var(--pc-shade)" stroke-width="1.7" stroke-linecap="round" opacity=".7"/>
  `;

  const PIECES = {
    p: `
      <circle cx="50" cy="27" r="13" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8"/>
      <path d="M38.5 37.5C34.2 46 30.7 58.5 28.7 85.5H71.3C69.3 58.5 65.8 46 61.5 37.5Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <rect x="35.5" y="37.5" width="29" height="7" rx="3.5" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.6"/>
      <circle cx="44.5" cy="23" r="3.2" fill="#fff" opacity=".38"/>
      <path d="M36 63.5c9.3-3 18.7-3 28 0" stroke="var(--pc-accent)" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".45"/>
      ${base}
    `,
    n: `
      <path d="M31 86C30 77 30.5 69 33 61C35 54 38 49 42 45C39.5 38 40.5 31 44 24.5L46 16C48 19 50.5 20.5 53.5 21L59 14C61 18.5 64 21.5 68 24.5C73.5 28.5 77.5 34 79.5 40.5C80.5 44 78.8 47 75 47C71.8 47 69.2 45 67.8 41.8C67.8 47 67.3 53 65.5 59C63.5 66 63 74 64.5 80L66.5 86Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M37.5 74c-1-9 .5-17 4-24 2.2-4.5 3.1-8 3.2-12.5 3.5 3.2 5 7.2 4.5 11.6-.6 5.2-3.3 9-6 12.7-2.5 3.5-4.3 7.5-4.7 12.2Z"
        fill="var(--pc-shade)" opacity=".38"/>
      <path d="M40 61c1.6-5 3.8-9 6.2-12.2M40.5 69c1.5-4 3.4-7.2 5.7-9.8" stroke="var(--pc-shade)" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"/>
      <circle cx="61.5" cy="29" r="2.1" fill="var(--pc-line)"/>
      <circle cx="62.2" cy="28.2" r=".75" fill="#fff" opacity=".7"/>
      <ellipse cx="75.4" cy="36.3" rx="2.2" ry="1.4" fill="var(--pc-line)" opacity=".8" transform="rotate(-18 75.4 36.3)"/>
      <path d="M73.5 43.2c1.5-.1 2.7-.7 3.6-1.7" stroke="var(--pc-shade)" stroke-width="1.8" fill="none" stroke-linecap="round" opacity=".8"/>
      <path d="M39 51c2.5-1.6 5.2-2.2 8-1.8" stroke="var(--pc-accent)" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".4"/>
      ${base}
    `,
    b: `
      <circle cx="50" cy="12.5" r="4.3" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.6"/>
      <path d="M50 15.5C42.5 20 35 29 34 37.5C33 45.5 39.5 51.5 50 51.5C60.5 51.5 67 45.5 66 37.5C65 29 57.5 20 50 15.5Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M50 25 57 35" stroke="var(--pc-line)" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M39.8 37.5c3.2-6 6.8-10 10.8-12.5" stroke="var(--pc-accent)" stroke-width="2.3" fill="none" stroke-linecap="round" opacity=".45"/>
      <rect x="36" y="50.5" width="28" height="7" rx="3.5" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.6"/>
      <path d="M40 57C36 64 32 72 29.5 85.5H70.5C68 72 64 64 60 57Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M36 70c9.5-2.8 18.5-2.8 28 0" stroke="var(--pc-accent)" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".4"/>
      ${base}
    `,
    r: `
      <path d="M24 13H32V21H38V13H46V21H54V13H62V21H68V13H76V28L71 33V76C71 80 68 83 64 84.5V86H36V84.5C32 83 29 80 29 76V33L24 28Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M29 33.5C43 36.5 57 36.5 71 33.5" stroke="var(--pc-shade)" stroke-width="2" fill="none" opacity=".45"/>
      <path d="M43.5 80V68C43.5 62.4 46.2 58.5 50 58.5C53.8 58.5 56.5 62.4 56.5 68V80Z" fill="var(--pc-shade)" opacity=".55"/>
      <path d="M31 48c12 2.5 26 2.5 38 0" stroke="var(--pc-accent)" stroke-width="2.1" fill="none" stroke-linecap="round" opacity=".35"/>
      ${base}
    `,
    q: `
      <path d="M27 40L20 23L32 31L38 15L44 29L50 10L56 29L62 15L68 31L80 23L73 40C58 44 42 44 27 40Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <rect x="30" y="38" width="40" height="8" rx="4" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.6"/>
      <circle cx="50" cy="42" r="2.4" fill="var(--pc-shade)"/>
      <path d="M38 45C34 55 30 68 28 85.5H72C70 68 66 55 62 45Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M36 69c9.5-3 18.5-3 28 0" stroke="var(--pc-accent)" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".45"/>
      ${base}
    `,
    k: `
      <path d="M31 43L27.5 30C26.5 27 30 25 32.5 27.5L41 35L50 21L59 35L67.5 27.5C70 25 73.5 27 72.5 30L69 43C56.5 47 43.5 47 31 43Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M46.5 5H53.5V11H59.5V18H53.5V24H46.5V18H40.5V11H46.5Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.5" stroke-linejoin="round"/>
      <rect x="33" y="43" width="34" height="8" rx="4" fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.6"/>
      <path d="M39.5 50.5C35 60 31 70 29 85.5H71C69 70 65 60 60.5 50.5Z"
        fill="var(--pc-main)" stroke="var(--pc-line)" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M35.5 70c9.5-2.8 19.5-2.8 29 0" stroke="var(--pc-accent)" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".45"/>
      ${base}
    `
  };

  // Piece art depends on the piece theme (settings.pieceSet) and, for the
  // minimal set, on the board theme:
  //   classic — one universal set with an outline on both colours;
  //   minimal — two sets: night/ (outlined black pieces, built for dark boards)
  //             and day/ (outlined white pieces, built for light boards).
  // Dark and light boards use one set for both colours; every other board mixes
  // them (white from night, black from day) so neither colour carries a heavy
  // outline on a mid-tone board.
  // Image URLs are versioned so a corrected piece file cannot be masked by a
  // stale browser cache. The version follows the app release.
  function assetUrl(path) {
    // Local WebView/file assets are packaged with the APK and must keep a clean
    // path; only the web build needs a query to defeat a stale browser cache.
    if (global.GambitNative || (typeof location !== 'undefined' && location.protocol === 'file:')) return path;
    const version = (global.App && global.App.version) || '1.3.21';
    return path + (path.indexOf('?') === -1 ? '?' : '&') + 'v=' + encodeURIComponent(version);
  }

  function pieceSVG(type, color, theme, pieceSet) {
    const t = 'pnbrqk'.includes((type || 'p').toLowerCase()) ? (type || 'p').toLowerCase() : 'p';
    const c = color === 'b' ? 'b' : 'w';
    let th = theme;
    let ps = pieceSet;
    if (!th || !ps) {
      try {
        const st = global.App && global.App.state && global.App.state.settings;
        if (st) { if (!th) th = st.theme; if (!ps) ps = st.pieceSet; }
      } catch (e) { /* before app boot */ }
    }
    let set;
    if (ps === 'classic') set = 'classic';
    else if (th === 'obsidian') set = 'night';
    else if (th === 'paper') set = 'day';
    else set = c === 'w' ? 'night' : 'day';
    return `<img class="piece-svg pc-${c}" src="${assetUrl(`img/pieces/${set}/${c}${t}.png`)}" alt="" aria-hidden="true" draggable="false">`;
  }

  function avatarSVG(cfg) {
    cfg = cfg || {};
    if (cfg.src) {
      return `<img class="avatar-img" src="${assetUrl(cfg.src)}" alt="" aria-hidden="true" draggable="false">`;
    }
    const skin = cfg.skin || '#eab68e';
    const shade = cfg.shade || '#d99f76';
    const hair = cfg.hair || '#5b3a29';
    const shirt = cfg.shirt || '#5079b7';
    const bg = cfg.bg || '#eadfce';
    const style = cfg.style || 'short';
    const beard = cfg.beard || '';
    const glasses = cfg.glasses || false;
    const feminine = cfg.feminine || false;
    const lip = cfg.lip || '#b65b55';
    let hairBack = '', hairFront = '';
    if (style === 'long' || style === 'wavy') {
      hairBack = `<path d="M23 47c-3-20 7-36 27-36s30 16 27 36l-3 27c-2 10-10 13-24 13s-22-3-24-13z" fill="${hair}"/>`;
    }
    if (style === 'bun') {
      hairBack = `<circle cx="71" cy="17" r="9" fill="${hair}"/><path d="M25 46c-2-18 8-33 25-33s27 15 25 33l-3 12H28z" fill="${hair}"/>`;
    }
    if (style === 'curly') {
      hairBack = `<g fill="${hair}"><circle cx="30" cy="28" r="9"/><circle cx="38" cy="18" r="9"/><circle cx="50" cy="14" r="10"/><circle cx="62" cy="18" r="9"/><circle cx="70" cy="28" r="9"/><circle cx="26" cy="40" r="7"/><circle cx="74" cy="40" r="7"/></g>`;
    }
    if (style === 'buzz') {
      hairFront = `<path d="M28 38c0-17 9-26 22-26s22 9 22 26c-5-7-12-10-22-10s-17 3-22 10z" fill="${hair}" opacity=".92"/>`;
    } else if (style === 'short' || style === 'side') {
      hairFront = `<path d="M26 40c-2-19 9-31 24-31 16 0 27 11 25 31-3-8-7-14-13-16-3 5-9 7-16 6-6-1-9 1-11 4-2 2-5 4-9 6z" fill="${hair}"/>`;
      if (style === 'side') hairFront += `<path d="M55 9c9 3 14 12 14 24-3-9-9-15-18-17z" fill="${hair}" opacity=".55"/>`;
    } else if (style === 'long') {
      hairFront = `<path d="M27 40c-2-19 8-31 23-31s26 12 23 31c-3-9-8-15-14-17-4 5-12 6-19 4-5-1-8 2-9 5-1 3-2 5-4 8z" fill="${hair}"/>`;
    } else if (style === 'bun') {
      hairFront = `<path d="M27 39c-2-18 8-29 23-29s25 11 23 29c-6-8-14-12-23-12s-18 4-23 12z" fill="${hair}"/>`;
    } else if (style === 'wavy') {
      hairFront = `<path d="M26 42c-2-20 9-32 25-32 15 0 26 12 24 32-4-6-7-13-16-15-2 5-7 7-13 6-8-1-12 4-20 9z" fill="${hair}"/>`;
    }
    let beardSVG = '';
    if (beard === 'full') beardSVG = `<path d="M30 48c1 20 8 30 20 30s19-10 20-30c-4 10-9 14-20 14s-16-4-20-14z" fill="${hair}"/>`;
    if (beard === 'stubble') beardSVG = `<path d="M31 52c2 16 9 24 19 24s17-8 19-24c-5 9-10 12-19 12s-14-3-19-12z" fill="${hair}" opacity=".33"/>`;
    if (beard === 'mustache') beardSVG = `<path d="M40 59c4-4 7-4 10 0 3-4 6-4 10 0-3 4-7 6-10 4-3 2-7 0-10-4z" fill="${hair}"/>`;
    const earrings = feminine ? `<circle cx="27" cy="54" r="2.3" fill="#e8b23a"/><circle cx="73" cy="54" r="2.3" fill="#e8b23a"/>` : '';
    const lashes = feminine ? `<path d="M35 41.5 31.6 40M65 41.5 68.4 40" stroke="#3b2a24" stroke-width="1.3" stroke-linecap="round"/>` : '';
    const glassesSVG = glasses ? `
      <g fill="none" stroke="#33302b" stroke-width="1.7">
        <circle cx="39" cy="45" r="7.3"/><circle cx="61" cy="45" r="7.3"/><path d="M46.3 44.5h7.4M31.7 43.4l-4-1.7M68.3 43.4l4-1.7"/>
      </g>` : '';
    return `
    <svg class="avatar-svg" viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" fill="${bg}"/>
      <circle cx="50" cy="44" r="40" fill="#fff" opacity=".18"/>
      ${hairBack}
      <path d="M7 101c1-18 15-29 32-32l11 4 11-4c17 3 31 14 32 32z" fill="${shirt}"/>
      <path d="M43 63h14v16c0 5-3 8-7 8s-7-3-7-8z" fill="${shade}"/>
      <path d="M37 66c4 8 8 11 13 11s9-3 13-11l-4-4-9 7-9-7z" fill="#fff" opacity=".85"/>
      <path d="M44 72c2 3 4 4 6 4s4-1 6-4l-6 9z" fill="${shirt}" opacity=".35"/>
      <ellipse cx="51" cy="44" rx="22.5" ry="25.5" fill="${skin}"/>
      <circle cx="27" cy="48" r="5.6" fill="${skin}"/><circle cx="73" cy="48" r="5.6" fill="${skin}"/>
      <circle cx="27.5" cy="48" r="2.6" fill="${shade}" opacity=".55"/><circle cx="72.5" cy="48" r="2.6" fill="${shade}" opacity=".55"/>
      ${earrings}
      ${hairFront}
      <path d="M34.5 39.8c2.2-1.8 5-1.8 7 0M58.5 39.8c2-1.8 4.8-1.8 7 0" stroke="${hair}" stroke-width="2.3" fill="none" stroke-linecap="round"/>
      <ellipse cx="38.5" cy="46" rx="3.5" ry="4.1" fill="#fff"/>
      <ellipse cx="61.5" cy="46" rx="3.5" ry="4.1" fill="#fff"/>
      <circle cx="39" cy="46.5" r="2.25" fill="#3d2b24"/><circle cx="62" cy="46.5" r="2.25" fill="#3d2b24"/>
      <circle cx="39.8" cy="45.5" r=".8" fill="#fff"/><circle cx="62.8" cy="45.5" r=".8" fill="#fff"/>
      ${lashes}
      <path d="M49 47c-1 4-1.5 7 1 8.2" stroke="${shade}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
      ${beardSVG}
      <path d="M42 58.2c2.8 3.1 5.4 4.4 8 4.4s5.2-1.3 8-4.4c-2.4 5-5 7-8 7s-5.6-2-8-7z" fill="${lip}"/>
      <path d="M45.5 62.5c2.8 1.1 5.8 1.1 8.6 0" stroke="#fff" stroke-width="1.1" opacity=".55" fill="none" stroke-linecap="round"/>
      ${glassesSVG}
    </svg>`;
  }

  function processorAvatar() {
    return `<svg class="avatar-img cpu-avatar" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Движок">
      <defs>
        <linearGradient id="cpuBg" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="#23342a"/><stop offset="1" stop-color="#121814"/>
        </linearGradient>
        <linearGradient id="cpuCore" x1="0" y1="0" x2="1" y2="1">
          <stop stop-color="#9bcf60"/><stop offset="1" stop-color="#5c9138"/>
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill="url(#cpuBg)"/>
      <circle cx="50" cy="49" r="34" fill="#81b64c" opacity=".12"/>
      <g stroke="#6b9c45" stroke-width="2.4" stroke-linecap="round">
        <path d="M31 17v9M42 17v9M58 17v9M69 17v9M31 74v9M42 74v9M58 74v9M69 74v9"/>
        <path d="M17 31h9M17 42h9M17 58h9M17 69h9M74 31h9M74 42h9M74 58h9M74 69h9"/>
      </g>
      <rect x="27" y="27" width="46" height="46" rx="11" fill="#24362a" stroke="#81b64c" stroke-width="2.5"/>
      <rect x="36" y="36" width="28" height="28" rx="6" fill="#121a14" stroke="#476934" stroke-width="1.8"/>
      <path d="M50 41v18M41 50h18" stroke="#f0b93b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="50" cy="50" r="4.2" fill="#f0b93b"/>
      <circle cx="50" cy="50" r="1.5" fill="#7a5a16"/>
      <circle cx="27" cy="27" r="2.1" fill="#9bcf60"/><circle cx="73" cy="27" r="2.1" fill="#9bcf60"/>
      <circle cx="27" cy="73" r="2.1" fill="#9bcf60"/><circle cx="73" cy="73" r="2.1" fill="#9bcf60"/>
      <rect x="32" y="32" width="36" height="36" rx="8" fill="none" stroke="url(#cpuCore)" stroke-opacity=".45" stroke-width="1"/>
    </svg>`;
  }

  const AVATARS = [
    { skin: '#eab68e', shade: '#d99f76', hair: '#6a3f28', style: 'short', shirt: '#7fa6d8', bg: '#dbe8e4', eyes: 'brown' },
    { skin: '#8d5a3b', shade: '#75462c', hair: '#26201d', style: 'curly', shirt: '#d68a3a', bg: '#f4dfc8', feminine: true, lip: '#8f3f3f' },
    { skin: '#f0c9a0', shade: '#dcaa7c', hair: '#a9662c', style: 'bun', shirt: '#5d9a78', bg: '#e7ddc6', feminine: true },
    { skin: '#c98e63', shade: '#ae744a', hair: '#2e2521', style: 'buzz', shirt: '#7286aa', bg: '#d8dde8', beard: 'full' },
    { skin: '#e5b083', shade: '#cf9466', hair: '#181818', style: 'long', shirt: '#b45f59', bg: '#ecd9cd', feminine: true },
    { skin: '#f2d2b1', shade: '#ddb690', hair: '#c18a3e', style: 'side', shirt: '#4f8d8a', bg: '#d5e7e2' },
    { skin: '#a76f49', shade: '#8d5936', hair: '#3b2b22', style: 'short', shirt: '#9a7bb0', bg: '#e5dcf0', beard: 'stubble' },
    { skin: '#f4d6b5', shade: '#dfb994', hair: '#8f8f8f', style: 'short', shirt: '#8aa36a', bg: '#e7ead6', glasses: true, beard: 'mustache' },
    { skin: '#d8a178', shade: '#c1875d', hair: '#4b2e23', style: 'wavy', shirt: '#596f9d', bg: '#d9e2ef', feminine: true, lip: '#a9534e' },
    { skin: '#e7b489', shade: '#d29a6d', hair: '#2a2320', style: 'short', shirt: '#c58b4c', bg: '#efe4cf', beard: 'full' },
    { skin: '#8a5b40', shade: '#714630', hair: '#171514', style: 'short', shirt: '#4d7f72', bg: '#d3e4dc' },
    { skin: '#f0c39a', shade: '#d9a473', hair: '#8c3f2a', style: 'long', shirt: '#7b6cb0', bg: '#e3ddf1', feminine: true }
  ];

  // Country flags come from one local sprite generated from the MIT-licensed
  // flag-icons set. The order matches COUNTRIES in data.js.
  function flagSVG(code, width) {
    const w = width || 19, h = Math.round(w * 0.68);
    const data = global.GambitData;
    const key = code ? String(code).toUpperCase() : '';
    const pos = data && data.FLAG_POS ? data.FLAG_POS[key] : null;
    if (!pos) {
      return `<svg class="flag" viewBox="0 0 60 42" width="${w}" height="${h}" aria-hidden="true"><rect width="60" height="42" fill="#777"/><rect width="60" height="42" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="2"/></svg>`;
    }
    const cols = data.FLAG_COLUMNS || 20;
    const rows = data.FLAG_ROWS || Math.ceil(Object.keys(data.FLAG_POS).length / cols);
    return `<span class="flag flag-sprite" style="width:${w}px;height:${h}px;background-size:${cols * w}px ${rows * h}px;background-position:-${pos[0] * w}px -${pos[1] * h}px" aria-hidden="true"></span>`;
  }

  const ICONS = {
    play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
    pawn: '<path d="M12 2.6c-2.1 0-3.8 1.7-3.8 3.8 0 1.3.6 2.4 1.5 3.1-2.3 1.2-4.1 3.5-4.8 6.6L4.1 20c-.3 1.4.8 2.6 2.2 2.6h11.4c1.4 0 2.5-1.2 2.2-2.6l-.8-3.9c-.7-3.1-2.5-5.4-4.8-6.6.9-.7 1.5-1.8 1.5-3.1 0-2.1-1.7-3.8-3.8-3.8Z" fill="currentColor"/>',
    puzzle: '<path d="M4 7C4 5.9 4.9 5 6 5H8.4C8.4 2.1 9.7 .8 11.6 .8C13.5 .8 14.8 2.1 14.8 5H16C17.1 5 18 5.9 18 7V9.8C20.9 9.8 22.2 11.1 22.2 13C22.2 14.9 20.9 16.2 18 16.2V18C18 19.1 17.1 20 16 20H13.4A2.8 2.8 0 0 0 7.8 20H6C4.9 20 4 19.1 4 18Z" fill="currentColor"/>',
    cap: '<path d="M12 3 1 8.2l11 5.2 8-3.8v6.2h2V8.2L12 3Zm-6 9.3v4.1c0 2 2.7 3.6 6 3.6s6-1.6 6-3.6v-4.1l-6 2.8-6-2.8Z" fill="currentColor"/>',
    binocular: '<defs><mask id="binocLens"><rect width="24" height="24" fill="#fff"/><circle cx="6.5" cy="18" r="2.4" fill="#000"/><circle cx="17.5" cy="18" r="2.4" fill="#000"/></mask></defs><g fill="currentColor" mask="url(#binocLens)"><rect x="3.4" y="2.2" width="6.2" height="3.2" rx="1.6"/><rect x="14.4" y="2.2" width="6.2" height="3.2" rx="1.6"/><rect x="4.2" y="4.4" width="4.6" height="14" rx="2.3"/><rect x="15.2" y="4.4" width="4.6" height="14" rx="2.3"/><circle cx="6.5" cy="18" r="4.6"/><circle cx="17.5" cy="18" r="4.6"/><rect x="8.8" y="7.2" width="6.4" height="3.2" rx="1.6"/></g>',
    grid: '<path d="M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7Z" fill="currentColor"/>',
    flame: '<path d="M12 12.9l-2.13 2.09c-.56.56-.87 1.29-.87 2.07C9 18.68 10.35 20 12 20s3-1.32 3-2.94c0-.78-.31-1.52-.87-2.07L12 12.9Z" fill="currentColor"/><path d="M16 6l-.44.55C14.38 8.02 12 7.19 12 5.3V2S4 6 4 13c0 2.92 1.56 5.47 3.89 6.86-.56-.79-.89-1.76-.89-2.8 0-1.32.52-2.56 1.47-3.5L12 10.1l3.53 3.47c.95.93 1.47 2.17 1.47 3.5 0 1.02-.31 1.96-.85 2.75 1.89-1.15 3.29-3.06 3.71-5.3.66-3.55-1.07-6.9-3.86-8.52Z" fill="currentColor"/>',
    bell: '<path d="M12 3a5 5 0 0 0-5 5v3.1L5.4 14c-.4.6 0 1.4.8 1.4h11.6c.8 0 1.2-.8.8-1.4L17 11.1V8a5 5 0 0 0-5-5Zm-1.7 14a1.8 1.8 0 0 0 3.4 0h-3.4Z" fill="currentColor"/>',
    trophy: '<path d="M7 3h10v2h3v4a5 5 0 0 1-4 4.9A6 6 0 0 1 13 16.8V19h4v2H7v-2h4v-2.2a6 6 0 0 1-3-2.9A5 5 0 0 1 4 9V5h3V3Zm0 4H6v2c0 1.3.7 2.4 1.8 3L8 9V7h-1Zm10 0v2c0 1.3-.7 2.4-1.8 3L15 9V7h2Z" fill="currentColor"/>',
    chart: '<path d="M4 20V9h4v11H4Zm6 0V4h4v16h-4Zm6 0v-6h4v6h-4Z" fill="currentColor"/>',
    gear: '<path d="m13 2 .5 2.1a8 8 0 0 1 2 1.2l2-.8 2 3.5-1.6 1.5a8 8 0 0 1 0 2.4l1.6 1.5-2 3.5-2-.8a8 8 0 0 1-2 1.2L13 20h-4l-.5-2.1a8 8 0 0 1-2-1.2l-2 .8-2-3.5 1.6-1.5a8 8 0 0 1 0-2.4L2.5 8.6l2-3.5 2 .8a8 8 0 0 1 2-1.2L9 2h4Zm-2 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" fill="currentColor"/>',
    back: '<path d="M14.5 4 6.5 11l8 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="m5 5 12 12M17 5 5 17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    more: '<path d="M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" fill="currentColor"/>',
    undo: '<path d="M8 6H4v4M4.5 9.5A7.5 7.5 0 1 1 6 16.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    bulb: '<path d="M12 2a7 7 0 0 0-4 12.7c.7.5 1 1.3 1 2.1V18h6v-1.2c0-.8.3-1.6 1-2.1A7 7 0 0 0 12 2Zm-3 18h6v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-1Z" fill="currentColor"/>',
    handshake: '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M8 21h8M5 7h14M7 7l-3 6h6L7 7ZM17 7l-3 6h6l-3-6Z"/></g>',
    users: '<circle cx="9" cy="8" r="3.4" fill="currentColor"/><path d="M2.5 20c0-3.8 2.9-6.8 6.5-6.8s6.5 3 6.5 6.8Z" fill="currentColor"/><path d="M15.7 5.2a3.2 3.2 0 0 1 0 5.6M17 14.1c2.4.7 4 2.8 4 5.9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    flag: '<path d="M5 21V3h2v18H5Zm3-17h10l-2 4 2 4H8V4Z" fill="currentColor"/>',
    clock: '<circle cx="12" cy="12" r="8.7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5.4l3.5 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    star: '<path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9 2.9-6Z" fill="currentColor"/>',
    bolt: '<path d="M13.5 2 4 13.3h6L9.5 22 20 10.3h-6.3L13.5 2Z" fill="currentColor"/>',
    check: '<path d="m4 12.5 5 5L20 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    chevron: '<path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
    chevronDown: '<path d="m5 9 7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
    share: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9H4Zm12-2a7 7 0 0 1 0 10M18 4a11 11 0 0 1 0 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/>',
    palette: '<path d="M12 2a10 10 0 0 0 0 20c1.4 0 2-1 2-2 0-.6-.2-1-.5-1.4-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A4.7 4.7 0 0 0 22 10.6C22 5.8 17.5 2 12 2Zm-5 9a1.6 1.6 0 1 1 0-3.2A1.6 1.6 0 0 1 7 11Zm4-4a1.6 1.6 0 1 1 0-3.2A1.6 1.6 0 0 1 11 7Zm5 0a1.6 1.6 0 1 1 0-3.2A1.6 1.6 0 0 1 16 7Zm3 4a1.6 1.6 0 1 1 0-3.2A1.6 1.6 0 0 1 19 11Z" fill="currentColor"/>',
    board: '<rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18" stroke="currentColor" stroke-width="1.4" opacity=".7"/>',
    info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v5M12 7.5v.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    user: '<circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8H4Z" fill="currentColor"/>',
    crown: '<path d="m3 7 4 3 5-7 5 7 4-3-2 11H5L3 7Z" fill="currentColor"/><rect x="5" y="18" width="14" height="3" rx="1" fill="currentColor"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="10.5" y="10.5" width="3" height="3" rx=".6" fill="currentColor"/><path d="M9 7V3M12 7V3M15 7V3M9 21v-4M12 21v-4M15 21v-4M7 9H3M7 12H3M7 15H3M21 9h-4M21 12h-4M21 15h-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    target: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4V4Zm16 0h-6a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h6V4Z" fill="currentColor"/>',
    bookOpen: '<path d="M11.2 8C8.6 6.4 5.8 5.4 3.2 5c-.7-.1-1.2.4-1.2 1.1v11.7c0 .8.7 1.4 1.5 1.1 2.3-.8 5-.5 7.2.9.3.2.5.1.5-.2V8.2c0-.1 0-.1-.1-.2Z" fill="currentColor"/><path d="M12.8 8c2.6-1.6 5.4-2.6 8-3 .7-.1 1.2.4 1.2 1.1v11.7c0 .8-.7 1.4-1.5 1.1-2.3-.8-5-.5-7.2.9-.3.2-.5.1-.5-.2V8.2c0-.1 0-.1.1-.2Z" fill="currentColor"/>',
    tv: '<rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h8M12 18v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    refresh: '<path d="M20 8a8 8 0 1 0 .5 7M20 3v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    arrowRight: '<path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    skip: '<path d="M18 5v14l-9-7 9-7Zm-10 0h2v14H6V5Z" fill="currentColor"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>',
    eyeFill: '<path fill-rule="evenodd" d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12ZM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" fill="currentColor"/>',
    edit: '<path d="m4 16 1-4L16 1l4 4L9 16l-5 1Zm9-9 4 4M4 20h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l.9 13h9.2l.9-13M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    hand: '<path d="M8 12V5.8a1.8 1.8 0 0 1 3.6 0V11h.8V4.4a1.8 1.8 0 1 1 3.6 0V11h.8V5.6a1.8 1.8 0 0 1 3.6 0V14c0 4.4-2.7 7-7 7-2.6 0-4.6-1.3-6-3.6l-2-3.5a1.9 1.9 0 0 1 3.2-2L8 13.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    thumbUp: '<path d="M1 21h4V9H1v12Zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2Z" fill="currentColor"/>'
  };

  function icon(name, size, cls) {
    return `<svg class="icon ${cls || ''}" viewBox="0 0 24 24" width="${size || 24}" height="${size || 24}" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  // Category symbols are text, except Excellent and Book: they use drawn
  // glyphs instead of platform emoji, so they look the same on every device.
  function reviewIcon(category, short, size, cls) {
    if (category === 'excellent') return icon('thumbUp', size || 12, cls);
    if (category === 'book') return icon('bookOpen', size || 12, cls);
    return escapeHtml(short || '');
  }

  // Big decorative section icons with gradients
  const heroIcons = {
    play: `<img class="hero-svg hero-piece" src="${assetUrl('img/pieces/wp-hero.png')}" alt="" aria-hidden="true" draggable="false">`,

    puzzle: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="puzG" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb45e"/><stop offset=".55" stop-color="#f37b37"/><stop offset="1" stop-color="#d95425"/></linearGradient>
    </defs>
      <g transform="translate(.6 2.8) scale(2.62)">
        <path d="M4 7C4 5.9 4.9 5 6 5H8.4C8.4 2.1 9.7 .8 11.6 .8C13.5 .8 14.8 2.1 14.8 5H16C17.1 5 18 5.9 18 7V9.8C20.9 9.8 22.2 11.1 22.2 13C22.2 14.9 20.9 16.2 18 16.2V18C18 19.1 17.1 20 16 20H13.4A2.8 2.8 0 0 0 7.8 20H6C4.9 20 4 19.1 4 18Z"
          fill="url(#puzG)" stroke="#b8481d" stroke-width=".85" stroke-linejoin="round"/>
      </g>
    </svg>`,
    cap: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="capTop" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#5fd4f4"/><stop offset="1" stop-color="#168fc4"/></linearGradient>
      <linearGradient id="capBase" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2aa7d6"/><stop offset="1" stop-color="#0b6f9c"/></linearGradient>
    </defs>
      <path d="M32 11 4 24l28 13 28-13-28-13Z" fill="url(#capTop)" stroke="#0e7fa8" stroke-width="1.5"/>
      <path d="M14 31v12c0 5 8 9 18 9s18-4 18-9V31L32 40 14 31Z" fill="url(#capBase)"/>
      <path d="M56 27v19" stroke="#f2b940" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="56" cy="49" r="3.5" fill="#f2b940"/>
      <path d="M32 17 15 24l17 8 17-8-17-7Z" fill="#9de9fc" opacity=".45"/>
    </svg>`,
    binocular: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="binBody" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f4e4ad"/><stop offset=".5" stop-color="#d6b86a"/><stop offset="1" stop-color="#a8873d"/></linearGradient>
      <linearGradient id="binLens" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#8fd0e8"/><stop offset=".45" stop-color="#4c8fae"/><stop offset="1" stop-color="#234a5f"/></linearGradient>
      <path id="binBarrel" d="M10 12C10 9.8 11.8 8 14 8H22C24.2 8 26 9.8 26 12V24C32.5 26.5 36.5 33 36.5 40.3C36.5 50.4 28.4 58.5 18.3 58.5C8.2 58.5 .1 50.4 .1 40.3C.1 33 4.1 26.5 10.6 24Z"
        fill="url(#binBody)" stroke="#7d6025" stroke-width="1.6" stroke-linejoin="round"/>
    </defs>
      <rect x="26" y="20" width="12" height="9" rx="4.5" fill="url(#binBody)" stroke="#7d6025" stroke-width="1.6"/>
      <use href="#binBarrel"/><use href="#binBarrel" transform="translate(64 0) scale(-1 1)"/>
      <circle cx="18.3" cy="40.3" r="10.4" fill="url(#binLens)" stroke="#5e4719" stroke-width="1.8"/>
      <circle cx="45.7" cy="40.3" r="10.4" fill="url(#binLens)" stroke="#5e4719" stroke-width="1.8"/>
      <circle cx="15.6" cy="37" r="3.2" fill="#d7f4ff" opacity=".42"/><circle cx="43" cy="37" r="3.2" fill="#d7f4ff" opacity=".42"/>
      <circle cx="32" cy="24.5" r="2.3" fill="#8f6e2d"/>
    </svg>`,
    stats: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="barG" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#1e79c9"/><stop offset="1" stop-color="#59c3f2"/></linearGradient>
    </defs>
      <rect x="6" y="34" width="13" height="24" rx="3" fill="url(#barG)"/>
      <rect x="25" y="22" width="13" height="36" rx="3" fill="url(#barG)"/>
      <rect x="44" y="8" width="13" height="50" rx="3" fill="url(#barG)"/>
      <path d="M7 28 20 20l11 3L50 6" stroke="#8fe1ff" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    </svg>`,
    robot: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="robG" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c9e5f7"/><stop offset="1" stop-color="#87b8d8"/></linearGradient>
      <linearGradient id="robFace" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#39546b"/><stop offset="1" stop-color="#1b2d3c"/></linearGradient>
    </defs>
      <rect x="9" y="14" width="46" height="38" rx="10" fill="url(#robG)" stroke="#5e91b2" stroke-width="1.6"/>
      <rect x="15" y="21" width="34" height="23" rx="7" fill="url(#robFace)"/>
      <circle cx="25" cy="31" r="3.6" fill="#8fe1ff"/><circle cx="39" cy="31" r="3.6" fill="#8fe1ff"/>
      <path d="M26 39c4 3 8 3 12 0" stroke="#8fe1ff" stroke-width="2" fill="none" stroke-linecap="round"/>
      <rect x="27" y="54" width="10" height="5" rx="2.5" fill="#87b8d8"/>
      <circle cx="18" cy="8" r="2" fill="#87b8d8"/><path d="M18 10v4M46 8v6" stroke="#87b8d8" stroke-width="2"/>
    </svg>`,
    twoUsers: `<svg viewBox="0 0 64 64" class="hero-svg"><defs>
      <linearGradient id="u1" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#5fb5ef"/><stop offset="1" stop-color="#2b74b6"/></linearGradient>
      <linearGradient id="u2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#e9d9c8"/><stop offset="1" stop-color="#b89a7f"/></linearGradient>
    </defs>
      <circle cx="26" cy="20" r="10" fill="url(#u1)"/><path d="M8 51c1-10 8-17 18-17s17 7 18 17z" fill="url(#u1)"/>
      <circle cx="43" cy="24" r="9" fill="url(#u2)"/><path d="M27 52c1-9 7-15 16-15s15 6 16 15z" fill="url(#u2)"/>
    </svg>`
  };

  function heroIcon(name) { return `<span class="hero-ico hero-ico-${name}">${heroIcons[name] || heroIcons.play}</span>`; }

  function fmtTime(sec) {
    if (sec === null || sec === undefined) return '∞';
    sec = Math.max(0, Math.ceil(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m >= 60) return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  global.GambitUI = { PIECES, pieceSVG, avatarSVG, processorAvatar, AVATARS, flagSVG, icon, reviewIcon, heroIcon, fmtTime, el, escapeHtml, assetUrl };
})(typeof window !== 'undefined' ? window : globalThis);
