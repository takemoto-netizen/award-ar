// 賞ごとの設定。title は賞状の英語タイトル、color は賞状のタイトル色（0〜1。グリッチの色味に使う）
// URL の ?award=キー で切り替える。
export const AWARDS = {
  best:      { label: 'BEST SUPPORT AWARD',  title: 'BEST SUPPORT AWARD',  color: [0.90, 0.10, 0.10], hex: '#e11d1d' },
  unsung:    { label: 'UNSUNG HERO AWARD',   title: 'UNSUNG HERO AWARD',   color: [0.90, 0.10, 0.10], hex: '#e11d1d' },
  rookie:    { label: '2026 ROOKIE AWARD',   title: '2026 ROOKIE AWARD',   color: [0.90, 0.10, 0.10], hex: '#e11d1d' },
  president: { label: "PRESIDENT's AWARD",   title: "PRESIDENT's AWARD",   color: [0.97, 0.60, 0.20], hex: '#f5993a' },
  senmu:     { label: "EVP's AWARD",         title: "EVP's AWARD",         color: [0.90, 0.15, 0.50], hex: '#e62680' },
  kanda:     { label: "KANDA's AWARD",       title: "KANDA's AWARD",       color: [0.55, 0.75, 0.10], hex: '#8cbf1a' },
  hayashi:   { label: "HAYASHI's AWARD",     title: "HAYASHI's AWARD",     color: [0.60, 0.05, 0.55], hex: '#990d8c' },
  mondo:     { label: "MONDO's AWARD",       title: "MONDO's AWARD",       color: [0.10, 0.60, 0.70], hex: '#1a99b3' },
};
export const DEFAULT_AWARD = 'president';
