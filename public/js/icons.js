// Pictures for the crew code and buttons, drawn as SVG so they look the same on every computer.
const S = (b) => `<svg viewBox="0 0 48 48" aria-hidden="true">${b}</svg>`;
const star = (cx, cy, R, r) => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.2832 - 1.5708, q = i % 2 ? r : R; return `${(cx + Math.cos(a) * q).toFixed(1)},${(cy + Math.sin(a) * q).toFixed(1)}`; }).join(' ');
export const PIC = {
  rocket: S('<path d="M15 30l-6 9 10-3zM33 30l6 9-10-3z" fill="#ffc145"/><path d="M24 4c8 6 10 15 9 27H15C14 19 16 10 24 4z" fill="#ff6b57"/><circle cx="24" cy="18" r="4.5" fill="#d9f2ff" stroke="#24404f" stroke-width="2.5"/><path d="M19 33h10l-5 11z" fill="#ffc145"/>'),
  star: S(`<polygon points="${star(24, 25, 20, 9.5)}" fill="#ffc145" stroke="#ffc145" stroke-width="4" stroke-linejoin="round"/>`),
  moon: S('<path d="M31 6a19 19 0 1 0 11 27A17 17 0 0 1 31 6z" fill="#8fb7d6"/><circle cx="18" cy="27" r="3" fill="#6d97b8"/><circle cx="26" cy="35" r="2" fill="#6d97b8"/>'),
  cat: S('<path d="M8 8l11 7h10l11-7v20a16 14 0 0 1-32 0z" fill="#f0954d"/><circle cx="17" cy="25" r="2.6" fill="#24404f"/><circle cx="31" cy="25" r="2.6" fill="#24404f"/><path d="M21.500 30h5L24 33zM24 33q-3 4-6 1M24 33q3 4 6 1" fill="#24404f" stroke="#24404f" stroke-width="1.500" fill-rule="evenodd"/>'),
  fish: S('<path d="M34 24l11-10v20z" fill="#2f9fd6"/><ellipse cx="21" cy="24" rx="17" ry="12" fill="#45b7f0"/><circle cx="13" cy="21" r="2.700" fill="#24404f"/><path d="M22 15q6 9 0 18" fill="none" stroke="#d9f2ff" stroke-width="3" stroke-linecap="round"/>'),
  flower: S(`<g fill="#f58ac0">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="24" cy="12.500" rx="7.500" ry="9" transform="rotate(${a} 24 24)"/>`).join('')}</g><circle cx="24" cy="24" r="6.500" fill="#ffc145"/>`),
  heart: S('<path d="M24 42C8 31 4 23 6 15c2-8 13-10 18-1 5-9 16-7 18 1 2 8-2 16-18 27z" fill="#e9435a"/>'),
  tree: S('<rect x="21" y="32" width="6" height="12" rx="2" fill="#8a5a3c"/><circle cx="24" cy="15" r="11" fill="#4fcf7f"/><circle cx="15" cy="25" r="9" fill="#3fb56c"/><circle cx="33" cy="25" r="9" fill="#3fb56c"/>'),
  cake: S('<rect x="22" y="6" width="4" height="11" rx="2" fill="#45b7f0"/><path d="M24 1q4 4 0 7-4-3 0-7z" fill="#ffc145"/><rect x="6" y="24" width="36" height="18" rx="4" fill="#c98455"/><path d="M6 27v-3q0-8 8-8h20q8 0 8 8v3q-3 5-6 0-3 5-6 0-3 5-6 0-3 5-6 0-3 5-6 0-3 5-6 0z" fill="#ffe3ee"/>'),
  crystal: S(`<polygon points="${star(24, 25, 20, 10)}" fill="#ffc145" stroke="#ffc145" stroke-width="4" stroke-linejoin="round"/><polygon points="${star(24, 25, 11, 5.5)}" fill="#fff1c2"/>`),
  book: S('<path d="M7 10q9-4 17 2 8-6 17-2v28q-9-4-17 2-8-6-17-2z" fill="currentColor"/><path d="M24 13v26" stroke="#0b2733" stroke-width="2.500"/>'),
  sound: S('<path d="M8 18h8l11-9v30l-11-9H8z" fill="currentColor"/><path class="waves" d="M32 17q5 7 0 14M37 12q9 12 0 24" stroke="currentColor" stroke-width="3.500" fill="none" stroke-linecap="round"/><path class="cross" d="M33 19l10 10M43 19L33 29" stroke="currentColor" stroke-width="3.500" stroke-linecap="round"/>'),
  planet: S('<circle cx="24" cy="24" r="12" fill="currentColor"/><path d="M13 29C5 34 1 38 4 40c4 3 18-3 27-10S47 12 44 8c-2-2-7 0-13 5" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round"/>'),
  burst: S('<g stroke-width="4" stroke-linecap="round"><path d="M24 5v9M24 34v9" stroke="#ffc145"/><path d="M5 24h9M34 24h9" stroke="#6fe0b5"/><path d="M10.500 10.500l6.500 6.500M31 31l6.500 6.500" stroke="#ff6b57"/><path d="M37.500 10.500L31 17M17 31l-6.500 6.500" stroke="#45b7f0"/></g><circle cx="24" cy="24" r="4" fill="#fff"/>'),
  hand: S('<path d="M14 27V14a3 3 0 0 1 6 0v9V9a3 3 0 0 1 6 0v14V11a3 3 0 0 1 6 0v14-8a3 3 0 0 1 6 0v13c0 9-5 14-13 14-7 0-10-3-13-9L7 28c-1-4 3-5 5-3z" fill="#ffd9a0"/>'),
  menu: S('<path d="M9 14h30M9 24h30M9 34h30" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'),
};
