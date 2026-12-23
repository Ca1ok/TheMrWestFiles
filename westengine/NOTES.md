# WestEngine notes (newest first; keep short)
- 2026-12-24: renamed to WestEngine. Added game shell (menus, quality, touch, gamepad, minimap), quests, inventory, weather, lamps, lit windows, sound, export tool, editor redo/snap/shortcuts, test suite. Fixed: ground drag slowed player and cars; default behavior options were dropped (coins scored nothing).
## TODO before calling it production ready
- [ ] Measure frame rate on real phones and laptops; add distance culling and chunking for large maps
- [ ] Spatial index for road and NPC lookups (all brute force now)
- [ ] Character and animation system (NPCs are capsules), .glb animation selection
- [ ] Building interiors; better vehicle handling and collisions with traffic
- [ ] Multiplayer
- [ ] Visual editing of quests, dialogue and NPCs
- [ ] A finished showcase game, play-tested by people
- 2026-12-23: first version: runtime, editor, generators (terrain, city, path, scatter, grid, roads, buildings, npcs), demo / roadworks / town games.
  - Play-tested headless only: no runtime errors, game logic under 1 ms per frame; real GPU frame rate unmeasured.
  - Not yet tried: phones, .glb models, long play sessions, very large maps (road and height lookups are brute force).
