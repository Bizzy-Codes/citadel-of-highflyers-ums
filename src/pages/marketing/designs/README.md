# Website design presets

- `Design1Classic.tsx` -- the original public homepage (saved untouched).
- `Design2Playful.tsx` -- the playful, scroll-animated homepage (styles in `src/components/site/site.css`, classes prefixed `cx-`).

Switch: edit `ACTIVE_DESIGN` in `index.ts`.
New seasonal preset (Christmas snow etc.): copy a design file, register it in `index.ts`.
Only the public homepage is affected; the portal and login are separate.
