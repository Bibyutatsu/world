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
    id: 'lord-of-the-rings',
    name: 'Lord of the Rings — Middle-earth',
    badge: 'Third Age',
    hasAtmosphere: true,
    atmosphereLabels: {
      sunny: 'Third Age Dawn',
      dusk: 'Shadow of Mordor',
      night: 'Evenstar Night',
      mist: 'Misty Mountains',
    },
    loader: () => import('./lordOfTheRings/index.js'),
  },
  {
    id: 'dune',
    name: 'Dune — Arrakis',
    badge: 'Arrakis Basin',
    hasAtmosphere: true,
    atmosphereLabels: {
      sunny: 'High Noon',
      dusk: 'Coriolis Storm',
      night: 'Two Moons',
      mist: 'Pre-Dawn Mist',
    },
    loader: () => import('./dune/index.js'),
  },
  {
    id: 'avatar',
    name: 'Avatar — Pandora',
    badge: 'Hallelujah Mountains',
    hasAtmosphere: true,
    atmosphereLabels: {
      sunny: 'Jungle Sun',
      dusk: 'Polyphemus Eclipse',
      night: 'Bioluminescent Night',
      mist: 'Canopy Mist',
    },
    loader: () => import('./avatar/index.js'),
  },
  {
    id: 'star-wars',
    name: 'Star Wars — Mustafar',
    badge: 'Volcanic Caldera',
    hasAtmosphere: true,
    atmosphereLabels: {
      sunny: 'Volcanic Glare',
      dusk: 'Ash & Ember',
      night: 'Sith Eclipse',
      mist: 'Sulfur Haze',
    },
    loader: () => import('./starWars/index.js'),
  },
  {
    id: 'celestial-orrery',
    name: 'Celestial Orrery (Demo)',
    badge: 'Dynamic Scene',
    hasAtmosphere: false,
    loader: () => import('./celestialOrrery/index.js'),
  },
];
