/**
 * Dynamic Scene Registry.
 * Add future worlds here — each entry is code-split and loaded lazily on demand.
 */
export const SCENE_REGISTRY = [
  {
    id: 'hogwarts',
    name: 'Hogwarts Castle & Grounds',
    badge: 'Scottish Highlands',
    hasAtmosphere: true,
    loader: () => import('./hogwarts/index.js'),
  },
  {
    id: 'game-of-thrones',
    name: 'Game of Thrones — Known World',
    badge: 'Westeros & Essos',
    hasAtmosphere: true,
    atmosphereLabels: {
      sunny: 'Astrolabe Sun',
      dusk: 'Red Comet',
      night: 'Long Night',
      mist: 'Narrow Sea',
    },
    loader: () => import('./gameOfThrones/index.js'),
  },
  {
    id: 'celestial-orrery',
    name: 'Celestial Orrery (Demo)',
    badge: 'Dynamic Scene',
    hasAtmosphere: false,
    loader: () => import('./celestialOrrery/index.js'),
  },
];
