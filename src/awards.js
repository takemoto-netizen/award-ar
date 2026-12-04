// 賞ごとの設定。columns は印の文字（右の列から左へ、各列は上から下へ読む）
// color / accent は粒の色（0〜1）。URL の ?award=キー で切り替える。
export const AWARDS = {
  president: { label: '社長賞',   columns: ['社長', '賞'],     color: [1.00, 0.78, 0.30], accent: [1.00, 0.95, 0.75] },
  senmu:     { label: '専務賞',   columns: ['専務', '賞'],     color: [0.82, 0.88, 0.98], accent: [1.00, 1.00, 1.00] },
  kanda:     { label: '神田賞',   columns: ['神田', '賞'],     color: [0.35, 0.75, 1.00], accent: [0.85, 0.97, 1.00] },
  hayashi:   { label: '林賞',     columns: ['林', '賞'],       color: [0.35, 0.75, 1.00], accent: [0.85, 0.97, 1.00] },
  mondo:     { label: 'モンド賞', columns: ['モンド', '賞'],   color: [0.35, 0.75, 1.00], accent: [0.85, 0.97, 1.00] },
};
export const DEFAULT_AWARD = 'president';
