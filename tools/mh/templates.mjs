// Body variants (MakeHuman macro + facial modifiers) and character templates (body + Song-dynasty outfit).
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function face(seed, amt = 0.5) {
  const r = rng(seed); const v = (k = 1) => (r() * 2 - 1) * amt * k; const one = (k = 1) => r() * amt * k;
  const two = (n, k = 1) => [n, v(k), 'decr', 'incr'];
  const sym = (n, k = 1, lo = 'decr', hi = 'incr') => { const x = v(k); return [[`${n.split('/')[0]}/l-${n.split('/')[1]}`, x, lo, hi], [`${n.split('/')[0]}/r-${n.split('/')[1]}`, x, lo, hi]]; };
  const shape = ['head/head-oval', 'head/head-round', 'head/head-square', 'head/head-rectangular', 'head/head-diamond'][Math.floor(r() * 5)];
  return [
    [shape, one(1.2)], two('head/head-fat', 0.8), two('head/head-scale-horiz', 0.5), two('head/head-scale-vert', 0.4),
    two('nose/nose-scale-horiz'), two('nose/nose-scale-vert'), two('nose/nose-point-width'), two('nose/nose-width1'), two('nose/nose-nostrils-width'), ['nose/nose-trans', v(0.6), 'down', 'up'],
    two('mouth/mouth-scale-horiz'), two('mouth/mouth-lowerlip-height'), two('mouth/mouth-upperlip-height'), ['mouth/mouth-trans', v(0.5), 'down', 'up'],
    two('chin/chin-width'), two('chin/chin-prominent'), two('chin/chin-height'), two('chin/chin-jaw-drop', 0.6),
    ...sym('cheek/cheek-bones'), ...sym('cheek/cheek-volume'), ...sym('eyes/eye-scale', 0.5), ...sym('eyes/eye-height2', 0.8), ...sym('eyes/eye-trans', 0.4, 'down', 'up'),
    ...sym('ears/ear-scale', 0.6), ...sym('ears/ear-lobe', 0.8), ['eyebrows/eyebrows-trans', v(0.6), 'down', 'up'], two('neck/neck-scale-horiz', 0.6),
  ];
}
const ASIA = (k = 0.06) => ({ asian: 1 - k, caucasian: k });

export const BODIES = {
  m25: { macro: { gender: 1, age: 0.5, muscle: 0.62, weight: 0.42, height: 0.52, race: ASIA() }, skin: 'young_asian_male', brow: 0, lash: 0, mods: face(11), stance: 0.11 },
  m30: { macro: { gender: 1, age: 0.54, muscle: 0.7, weight: 0.4, height: 0.42, race: ASIA(0.1) }, skin: 'young_asian_male', brow: 1, lash: 0, mods: face(23, 0.6), stance: 0.12 },
  m40: { macro: { gender: 1, age: 0.62, muscle: 0.55, weight: 0.5, height: 0.5, race: ASIA() }, skin: 'middleage_asian_male', brow: 1, lash: 0, mods: face(37), stance: 0.12 },
  m50: { macro: { gender: 1, age: 0.69, muscle: 0.45, weight: 0.62, height: 0.46, race: ASIA(0.04) }, skin: 'middleage_asian_male', brow: 0, lash: 0, mods: face(41, 0.6), stance: 0.13 },
  m65: { macro: { gender: 1, age: 0.81, muscle: 0.35, weight: 0.35, height: 0.42, race: ASIA() }, skin: 'old_asian_male', brow: 3, lash: 0, mods: face(53), stance: 0.12 },
  f20: { macro: { gender: 0, age: 0.44, muscle: 0.45, weight: 0.42, height: 0.48, race: ASIA(0.04) }, skin: 'young_asian_female', brow: 2, lash: 1, mods: face(67, 0.45), stance: 0.09 },
  f40: { macro: { gender: 0, age: 0.62, muscle: 0.42, weight: 0.55, height: 0.44, race: ASIA() }, skin: 'middleage_asian_female', brow: 2, lash: 1, mods: face(71, 0.5), stance: 0.1 },
  m35: { macro: { gender: 1, age: 0.58, muscle: 0.58, weight: 0.48, height: 0.56, race: ASIA(0.08) }, skin: 'young_asian_male', brow: 0, lash: 0, mods: face(97, 0.55), stance: 0.12 },
  m45: { macro: { gender: 1, age: 0.66, muscle: 0.66, weight: 0.38, height: 0.44, race: ASIA() }, skin: 'middleage_asian_male', brow: 1, lash: 0, mods: face(103, 0.6), stance: 0.12 },
  f30: { macro: { gender: 0, age: 0.53, muscle: 0.4, weight: 0.5, height: 0.5, race: ASIA(0.05) }, skin: 'young_asian_female', brow: 2, lash: 1, mods: face(113, 0.5), stance: 0.09 },
  boy: { macro: { gender: 0.85, age: 0.16, muscle: 0.5, weight: 0.45, height: 0.5, race: ASIA() }, skin: 'young_asian_male', brow: 2, lash: 0, mods: face(83, 0.35), stance: 0.07 },
};

// outfits are defined in garments.mjs; hats/hair styles too
export const TEMPLATES = {
  laborer: { body: 'm30', outfit: 'short', legs: 'rolled', feet: 'straw', head: 'kerchief' },
  laborer2: { body: 'm25', outfit: 'short', legs: 'rolled', feet: 'straw', head: 'topknot', sleeves: 'rolled' },
  porter: { body: 'm40', outfit: 'short', legs: 'wraps', feet: 'straw', head: 'kerchief' },
  man: { body: 'm40', outfit: 'jacket', legs: 'trousers', feet: 'cloth', head: 'futou' },
  man2: { body: 'm25', outfit: 'jacket', legs: 'wraps', feet: 'cloth', head: 'kerchief' },
  merchant: { body: 'm50', outfit: 'robe', legs: 'trousers', feet: 'cloth', head: 'futou', belt: 'sash' },
  scholar: { body: 'm40', outfit: 'roundrobe', legs: 'trousers', feet: 'boots', head: 'futouWing', sleeves: 'wide' },
  elder: { body: 'm65', outfit: 'robe', legs: 'trousers', feet: 'cloth', head: 'kerchief', sleeves: 'wide' },
  hat: { body: 'm50', outfit: 'jacket', legs: 'wraps', feet: 'straw', head: 'douli' },
  woman: { body: 'f20', outfit: 'beizi', legs: 'skirt', feet: 'cloth', head: 'bun' },
  woman2: { body: 'f40', outfit: 'ru', legs: 'skirt', feet: 'cloth', head: 'bunScarf' },
  man3: { body: 'm35', outfit: 'jacket', legs: 'trousers', feet: 'cloth', head: 'kerchief' },
  laborer3: { body: 'm45', outfit: 'short', legs: 'wraps', feet: 'straw', head: 'kerchief', sleeves: 'rolled' },
  woman3: { body: 'f30', outfit: 'beizi', legs: 'skirt', feet: 'cloth', head: 'bun' },
  child: { body: 'boy', outfit: 'short', legs: 'trousers', feet: 'cloth', head: 'tufts' },
};

// Microsoft Rocketbox avatars (MIT) with East Asian faces, dressed in Song clothing by the same generator
export const RB_TEMPLATES = {
  rbScholar: { rb: 'Professions/Business_Male_02', height: 1.69, outfit: 'roundrobe', legs: 'trousers', feet: 'boots', head: 'futou', sleeves: 'wide' },
  rbMerchant: { rb: 'Adults/Male_Adult_09', height: 1.66, outfit: 'robe', legs: 'trousers', feet: 'cloth', head: 'futou', belt: 'sash' },
  rbMan: { rb: 'Adults/Male_Adult_10', height: 1.67, outfit: 'jacket', legs: 'wraps', feet: 'cloth', head: 'kerchief' },
  rbLaborer: { rb: 'Adults/Male_Adult_10', height: 1.66, outfit: 'short', legs: 'rolled', feet: 'straw', head: 'topknot', sleeves: 'rolled' },
  rbWoman: { rb: 'Professions/Chef_Female_01', height: 1.56, outfit: 'beizi', legs: 'skirt', feet: 'cloth', head: 'bun', hairDrop: 0.028 },
  rbWoman2: { rb: 'Professions/Sports_Female_02', height: 1.55, outfit: 'ru', legs: 'skirt', feet: 'cloth', head: 'bun' },
  rbWoman3: { rb: 'Adults/Female_Adult_03', height: 1.57, outfit: 'beizi', legs: 'skirt', feet: 'cloth', head: 'bunScarf' },
};
