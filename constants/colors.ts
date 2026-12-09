export const C = {
  // Backgrounds
  bg:          '#050505',
  card:        '#111111',
  cardAlt:     '#161616',
  input:       '#161616',

  // Borders
  border:      '#1E1E1E',
  borderLight: '#2A2A2A',
  borderFocus: '#00FFCC',

  // Text
  white:       '#FFFFFF',
  muted:       '#777777',
  subtle:      '#444444',
  placeholder: '#333333',
  // Normal small text on bg/card/input and tracking panels; decorative grey
  // tokens above stay unchanged. Contrast checked against the actual panels.
  textMuted: '#8A8A8A',
  textPlaceholder: '#8A8A8A',

  // Brand — aquamarine
  accent:     '#00FFCC',
  accentDim:  'rgba(0,255,204,0.10)',
  accentMid:  'rgba(0,255,204,0.30)',
  accentText: '#060606',

  // Glass
  glass:       'rgba(255,255,255,0.03)',
  glassBorder: 'rgba(255,255,255,0.07)',

  // Star / performance rating
  star:       '#00FFCC',
  starDim:    'rgba(0,255,204,0.15)',

  // Semantic
  success:    '#00FFCC',
  successDim: 'rgba(0,255,204,0.12)',
  warning:    '#FFB800',
  warningDim: 'rgba(255,184,0,0.10)',
  danger:     '#FF3B30',
  dangerDim:  'rgba(255,59,48,0.10)',

  // Sparten-Akzente (Premium Dark, ruhig — KEINE Orange-/Rot-Töne). Zentral
  // definiert, damit Sparten überall denselben Ton tragen (nicht mehrfach hardcoden).
  // Fährte nutzt weiterhin C.accent (Mint/Türkis).
  sparteUnterordnung: '#D9B65C',   // gedämpftes Premium-Gold (kein grelles Gelb)
  sparteSchutzdienst: '#6FB49B',   // Salbei / Jade (ruhig, kühl, nicht neon)
  sparteObedience:    '#B3A4E6',   // Lavendel / Violett (ruhig, nicht pink)

  // Sparten-Karten im Training-Tab (Palette der Nutzerin, 2026-12-02): gedämpfte
  // Töne, je Sparte eine Grundfarbe. Die Karten zeigen einen leichten Verlauf
  // (spartenKarte in constants/spartenStil.ts). Mint bleibt die Hauptfarbe der App.
  sparteKarteFaehrte:      '#6BB1B8',   // Petrol
  sparteKarteMantrailing:  '#B89277',   // Taupe
  sparteKarteUnterordnung: '#C4A86A',   // gedämpftes Gold
  sparteKarteMondioring:   '#A7B877',   // Olive
  sparteKarteAgility:      '#7E97B8',   // gedämpftes Blau
  sparteKarteSchutzdienst: '#5E6351',   // dunkles Oliv-Grau (weisse Schrift)
  sparteKarteObedience:    '#A477B8',   // Violett
  sparteKarteRally:        '#C2B2DA',   // helles Lavendel
  sparteKarteZughund:      '#8DAA91',   // Salbei (Zughundesport, 2026-12-04)
  sparteKarteEigene:       '#746C66',   // warmes Grau (weisse Schrift)
  // Auf dunklem Grund (Journal, Startauswahl, Chips) brauchen die zwei dunklen
  // Sparten eine hellere Stufe derselben Farbe (Kontrast ≥ 5:1 auf #16181b).
  sparteAkzentSchutzdienst: '#818C74',
  sparteAkzentEigene:       '#928A84',

  // Fährtenmodul-Palette — auf anyvo-Tokens (design_handoff_faehrten/anyvo.css)
  // angeglichen, damit alle Fährten-Screens denselben Mint-Look haben wie der
  // neue Legen/Ausarbeiten-Flow (FT). Eigene Tokens, brechen bestehende C.* nicht.
  trackBg:        '#000000',                 // anyvo --bg
  trackSurface:   '#0d0e10',                 // --surface
  trackCard:      '#141518',                 // --surface-2
  trackCardAlt:   '#1b1d21',                 // --surface-3
  trackBorder:    'rgba(255,255,255,0.075)', // --line
  trackPrimary:   '#00FFCC',                 // --acc (Mint)
  trackPrimaryDk: '#00c9d6',                 // --acc-2
  trackGlow:      'rgba(0,255,204,0.45)',   // --acc-glow
  trackText:      '#ffffff',                 // --text
  trackTextSec:   'rgba(255,255,255,0.56)',  // --muted
  trackTextMut:   'rgba(255,255,255,0.34)',  // --faint
  trackWarning:   '#ffb547',                 // --warn
  trackDanger:    '#ff5d6c',                 // --bad
  trackBlue:      '#4DA3FF',
  trackPurple:    '#9B5CFF',
  trackWood:      '#D9954A',                 // Dübel-Gegenstand (warmes Holz, hebt sich vom Mint ab)
} as const;

export type ColorKey = keyof typeof C;

// ── Fährten-Tab Design-Tokens (1:1 aus design_handoff_faehrten/anyvo.css) ──
// Eigenes Token-Set für das neue Fährten-Design (Mint #00FFCC), damit der
// Redesign-Flow konsistent ist, ohne bestehende C.track*-Screens zu verändern.
// Fährtenfarben je Hund für Referenz-Fährten auf der Karte (Multi-Dog-Overlays).
// In der DB steht nur der semantische Key (dogs.track_overlay_color_key), die Werte
// liegen zentral hier. Bewusst OHNE Mint (= aktuelle Fährte) und OHNE Rot (= Fehler/
// destruktiv); Blau deutlich anders als die blaue Ist-Suchspur (trackBlue #4DA3FF).
export const TRACK_OVERLAY_COLORS = {
  orange: '#ffb547',   // = FT.warn / trackWarning (bisherige Referenzfarbe)
  violet: '#b07cff',
  pink:   '#ff6fb5',
  yellow: '#ffe14d',
  blue:   '#5b7cff',
  cyan:   '#4fd8ff',
  lime:   '#b8f04a',
} as const;

export const FT = {
  bg:         '#000000',
  surface:    '#0d0e10',
  surface2:   '#141518',
  surface3:   '#1b1d21',
  line:       'rgba(255,255,255,0.075)',
  lineStrong: 'rgba(255,255,255,0.14)',
  acc:        '#00FFCC',   // Primär-Akzent (Mint)
  acc2:       '#00c9d6',   // Gradient-Partner
  accDim:     'rgba(0,255,204,0.13)',
  accGlow:    'rgba(0,255,204,0.45)',
  accText:    '#04201b',   // Text auf Mint-Buttons
  warn:       '#ffb547',
  bad:        '#ff5d6c',
  text:       '#ffffff',
  muted:      'rgba(255,255,255,0.56)',
  faint:      'rgba(255,255,255,0.34)',
  glass:      'rgba(20,22,25,0.62)',
  glassLine:  'rgba(255,255,255,0.09)',
  rLg: 26, rMd: 20, rSm: 14,
} as const;
