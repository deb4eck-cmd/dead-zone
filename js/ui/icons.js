// Interface glyphs (24 px grid, stroke based)
const s = (d, f = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" ${f}>${d}</svg>`;
export const X = s('<path d="M5 5l14 14M19 5L5 19"/>');
export const FOOD = s('<path d="M7 2v7a2 2 0 0 1-1 2v11H4V11a2 2 0 0 1-1-2V2h1v6h1V2h1v6zm7 0c4 1 5 6 5 11h-3v3h-2z" stroke="none"/>');
export const DROP = s('<path d="M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z" stroke="none"/>');
export const T = {
  fire: s('<circle cx="12" cy="12" r="6.5"/><path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6"/>'), ads: s('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>'), reload: s('<path d="M20 11a8 8 0 1 0-2.3 6.4M20 4v7h-7"/>'), jump: s('<path d="M5 13l7-7 7 7M5 20l7-7 7 7"/>'), crouch: s('<path d="M5 5l7 7 7-7M5 12l7 7 7-7"/>'), light: s('<path d="M8 9h8l2-5H6zM9 9v11h6V9M12 12v3"/>'), throw: s('<circle cx="10" cy="15" r="6.5"/><path d="M14 9l3-3M17 6c1-3 3-1 4-3"/>'), heal: s('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'), bag: s('<path d="M6 9a6 6 0 0 1 12 0v12H6zM9 9h6M9 14h6v7M9 3h6"/>'), pause: s('<path d="M8 5v14M16 5v14"/>'), bash: s('<path d="M4 20L15 9M12 4l8 8-3 3-8-8z"/>'), map: s('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>'),
};
