import Design1Classic from './Design1Classic';
import Design2Playful from './Design2Playful';

// ---------------------------------------------------------------------
// WEBSITE DESIGN PRESETS (public website only -- never the portal/login)
//
// To switch the whole public homepage, change ACTIVE_DESIGN below to one
// of the keys in DESIGNS, then rebuild/push. Nothing else needs editing.
//
// To add a new preset (e.g. Christmas snow):
//   1. Copy designs/Design2Playful.tsx to designs/Design3Christmas.tsx
//   2. Import it here and add it to DESIGNS with a new key ("design3")
//   3. Set ACTIVE_DESIGN = 'design3' when you want it live
// Keep new CSS under its own class prefix so presets never clash.
// ---------------------------------------------------------------------
export const DESIGNS = {
  design1: Design1Classic, // the original school look
  design2: Design2Playful, // playful scroll-animated look (kids)
} as const;

export type DesignKey = keyof typeof DESIGNS;

export const ACTIVE_DESIGN: DesignKey = 'design2';
