# WestEngine: guide for an AI building a game

Read this first, then `NOTES.md` (what is true right now). Look up exact options in `REFERENCE.md`.

## Keeping the docs current (required)
- After changing anything in `engine/`: run `node westengine/tools/docs.mjs`, update this guide if usage changed, and add a line to `NOTES.md`.
- After building or changing a game: record its layout, decisions and unfinished work in `NOTES.md`.
- Before handing over: `node westengine/tools/test.mjs` and `node westengine/tools/docs.mjs --check`.

A game is `games/<name>.json` (the world) plus an optional `games/<name>.js` (rules). No build step, no asset files needed.

## Workflow
1. Copy `games/empty.json` to `games/<name>.json`.
2. Describe the world. Prefer generators and prefabs over listing objects one by one.
3. `node westengine/tools/check.mjs westengine/games/<name>.json` and fix every message.
4. `node westengine/tools/shot.mjs <name> shot.png 3 KeyW`, read the printed errors, look at the picture, repeat.

Open in a browser over HTTP (not file://): `/westengine/?game=<name>` is the editor, add `&play` to play only.

## File format
Units are metres, +y is up, rotations are degrees.

| Section | Contents |
|---|---|
| `title`, `script`, `vars`, `camera {pos,look}` | basics |
| `settings` | `sky`, `time` (0-24), `dayLength` (seconds per day, 0 = fixed), `fog [near,far]`, `bloom`, `gravity`, `ambient`, `exposure` |
| `materials` | name → `{color, texture, repeat, roughness, metalness, emissive, glow, opacity, double}` |
| `prefabs` | name → entity. Built in: tree, pine, rock, bush, lamp, house |
| `entities` | objects, see below |
| `generators` | whole areas, see below |
| `ui` | `{text, anchor, size, color}`; `{score}` shows a variable. Anchors: top-left, top-right, top, bottom, bottom-left, center |

Textures: grass dirt asphalt concrete brick wood metal sand windows checker tiles rock.

**Entity:** `name`, one of `shape` (box sphere cylinder cone capsule plane torus wedge) / `model` (path to .glb) / `light` (point spot sun) / `use` (prefab); `size [w,h,d]`, `pos` (centre), `rot`, `scale`, `color`, `material`, `physics` (static dynamic none; shapes are static by default), `mass`, `ground` (pos.y is height above terrain), `tags`, `behaviors`, `children`, `particles {color,rate,speed,life,gravity}`, `intensity`, `range`.

**Behaviors** (string, or `{type, ...options}`): `player` (view third/first/top, speed, jump), `vehicle` (drive:true starts inside, otherwise E), `follow`, `wander`, `patrol`, `spin`, `pickup`, `bob`, `collectible`, `trigger` (emits `event`), `hazard`, `health`, `shooter`, `door`, `lookAt`. Defaults are in `engine/schema.js`.

**Generators:** `terrain` (first in the list, so everything else follows its height), `city` (towers in the middle, mid-rise, then low-rise), `path` (road or trail through `[x,z]` points; `material:"dirt"` for trails), `scatter` (many copies of a prefab), `grid`, `roads`, `buildings`, `npcs` (below). Order matters: terrain, roads, buildings, scatter, npcs. Options are in `engine/schema.js`.

## Roads (lane-level)
```json
{ "type": "roads", "drive": "left", "traffic": 30,
  "nodes": { "a": [-100, 0], "b": [0, 0], "c": [100, 0], "up": [0, 8, -80] },
  "roads": [ { "from": "a", "to": "b", "type": "avenue" }, { "from": "b", "to": "c", "type": "street", "via": [[50, 20]] } ] }
```
- Nodes are `[x,z]` or `[x,height,z]` (height above ground: bridges and overpasses, with rails and pillars).
- Types: highway highway2 ramp avenue road street oneway country dirt path. Add your own in `types`.
- Two roads meeting: lanes taper and merge by themselves. Three or more: rounded junction, crossings, turn lanes, lights or stop lines (`control` on the node: lights, stop, yield).
- Highway on/off ramp: at one node join one-way main in, main out and a `ramp`; it becomes a merge lane.
- `roundabouts: [{node, radius}]`, `grids: [{center, count:[x,z], block, angle, type}]`. Level crossings become junctions.
- `check.mjs` reports tight bends, steep slopes, sharp junction angles and roads that are too short. Fix all of them.

## Buildings (draw rough boxes)
```json
{ "type": "buildings", "boxes": [ { "pos": [0,0], "size": [32,13,20], "style": "brick" }, { "pos": [0,0], "size": [12,45,12], "style": "tower" } ] }
```
`pos` is the centre `[x,z]`, `size` is `[width,height,depth]`. Overlapping or touching boxes with the same `rot` join into one building; a smaller taller box makes a setback tower; `y` lifts a box (overhangs get columns). Where boxes overlap the later one sets the style. Styles: office tower apartments brick house warehouse. Override any of it in `styles`, or per box with `color`.

## Building node graphs (deep customisation)
For anything the styles cannot do, give a box a graph: `{ "pos":[0,0], "size":[16,19.2,12], "graph":"deco" }`. Ready-made: apartments, deco, twist, townhouse, dome. Your own go in the buildings generator under `graphs`, and `params` on a box fills the graph's variables:
```json
{ "type":"buildings", "graphs": { "hex": { "params":{"turn":5}, "out":"all", "nodes": {
  "core":{"type":"cylinder","sides":6}, "stack":{"type":"floors","in":"core","twist":"turn"}, "skin":{"type":"material","in":"stack","color":"#c9d8e6","metalness":0.6},
  "fin":{"type":"box","size":[0.2,"BH",0.4],"at":[0,0,0.2]}, "fins":{"type":"facade","in":"stack","module":"fin","bay":2},
  "all":{"type":"join","in":["skin","fins"]} } } },
  "boxes":[ {"pos":[0,0],"size":[20,48,20],"graph":"hex","params":{"turn":8}} ] }
```
- Any number can be an expression: `+ - * / % ^`, comparisons, `a?b:c`, `min max floor ceil round abs sin cos sqrt rand(a,b)`, and `W H D FH` plus your params. `floors`/`array` add `i n`; a facade module adds `BW BH floor floors bay bays side`.
- A module (for facade, scatter, edges) is just another node branch: x across the wall, y up, z out. `door` replaces the middle ground-floor bay on the front.
- Only what reaches `out` is built: join the body with its windows and roof.
- Code: `west.nodeTypes()`, `west.graphs()`, `west.testGraph(graph,[W,H,D])` (piece and triangle counts, problems) then `west.setGraph(name, graph)`. In the editor, "Building nodes" opens the visual version.
- Graph buildings are solid (not enterable) and are not used by the `world` generator.

## NPCs
```json
{ "type": "npcs", "count": 20, "places": { "cafe": { "pos": [10,5], "restores": { "hunger": 12 } } },
  "roles": [ { "name": "worker", "count": 10, "work": "cafe", "schedule": [ { "at": 9, "go": "work" }, { "at": 18, "go": "home" } ] } ],
  "reactions": [ { "when": "alarm", "within": 30, "do": "flee", "say": "Help!", "role": "worker" } ],
  "dialogue": { "worker": { "start": { "text": "Hi", "choices": [ { "text": "Follow me", "event": "recruit" } ] } } } }
```
NPCs walk sidewalks and crossings, avoid buildings, follow schedules, satisfy needs (hunger energy fun social), chat, remember events, keep an opinion of the player and answer E. Traffic stops for them. Reactions: flee watch approach follow say. From a script: `g.stimulus(type, position)`, `g.say(npc, text)`, `g.people`, and events `npc:talk`, `npc:react`, plus your choice events.

## Editor drawing
Pick "Draw road: …" and click points (double-click or Enter to finish; it snaps to nodes and roads), or "Draw building: …" and drag a rectangle. In code: `west.road([[x,z],…], type)`, `west.building({pos,size,style})`.

## Quests, items, weather
```json
"settings": { "weather": "rain", "lamps": true, "music": "calm", "time": 19, "dayLength": 480 },
"items": { "key": { "name": "Rusty key" } },
"quests": [ { "title": "Way in", "reward": { "score": 10 }, "steps": [
  { "text": "Talk to the guard", "do": "talk", "role": "guard" },
  { "text": "Find the key", "do": "collect", "item": "key", "count": 1 },
  { "text": "Go to the shed", "do": "reach", "pos": [20, -8] },
  { "text": "Ring the bell", "do": "event", "event": "bell" } ] } ]
```
Quests run in order. Give items with a `pickup` behavior or `g.give(item, n)`; check with `g.has(item)`. A `door` with `needs` opens only for that item. Weather: clear rain snow storm. Music: calm tense bright.

## Shipping a game
`node westengine/tools/build.mjs <game>` writes `westengine/dist/<game>/`: a title screen plus the game, no editor. Upload the folder to any static host, or zip it for itch.io. Keep the licence files in `vendor/`. Players get a pause menu, graphics levels (auto-lowered on slow devices), touch buttons, gamepad support, minimap and saves.

## Testing
`node westengine/tools/test.mjs` (needs Playwright) must pass after engine changes. In automation, `west.game.step(1/60)` advances the game without drawing.

## Open worlds from map data
```json
{ "type": "world", "data": "games/florida.data.json", "start": [-30, 30], "radius": 3 }
```
Streams 384 m chunks around the player: terrain and relief, roads with junctions and furniture, streets, buildings, vegetation, airports, landmarks, traffic and walkers. M opens the map (click to travel). Every building in an open world can be walked into: go in the front door on foot (E leaves the car); in taller ones stand on the yellow pad at the back right and press R/T (or the on-screen buttons) to change floor. The data file holds zone grid, road lines, airports, districts and landmarks.

Florida is built by `python3 westengine/tools/geo/import_florida.py <download folder>`; edit `tools/geo/places.json` for districts, streets, landmarks and swamps. Optional measured heights: `--dem image.png LOW HIGH` (greyscale over the importer's bounds; without it the coastal ridge is modelled).

## Rules script
```js
export default (g) => {
  g.on('start', () => g.message('Go'));
  g.on('collect', e => {});   // also: 'death', 'damage', 'var', 'update' (dt), and your trigger events
};
```
`g.find(name)`, `g.tagged(tag)`, `g.spawn(entity)`, `g.remove(e)`, `g.add('score',1)`, `g.vars`, `g.message(text,s)`, `g.sound(name)`, `g.burst(position,color,count)`, `g.save()`, `g.restore()`. Sounds: coin jump hit shoot explode win lose click.

## Live control (browser console or automation)
`west.describe()`, `west.get()`, `west.set(doc)`, `west.add(entity)`, `west.update(name,patch)`, `west.remove(name)`, `west.generate(cfg)`, `west.errors()`, `west.play()`, `west.stop()`, `west.screenshot()`.
Editing calls resolve to the error list. Changes are a browser draft; use Export to get the file.

## Not included
Multiplayer, skeletal animation editing (a .glb's first clip plays), visual shader editor, CSG cut-outs in node graphs, enterable interiors outside open worlds, native or console export.
