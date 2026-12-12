# Zelda 2 Randomizer React

## What is Zelda 2 Randomizer React

This app is an attempt at a web based randomizer with a different approach to ROM generation.  This isn't an effor to replace the amazing work of Digshake, but a learning experience for me as a developer and hopefully a source of inspiration and data for improving the existing randomizer.

## Current State

Starting work on the randomization portion.  ROM interrogation is almost complete with the exception of enemy data.  The design for the data structure for creation of randomized overworld maps and playability testing is complete.

[Check it out!](https://z2r-react.web.app/)

It's a work in progress.  Be kind.  I'm also willing to collaborate if anyone is interested.

## ROM-powered map previews

The interface uses a responsive forest-and-gold theme. In the existing admin
tools (`localStorage.mode = "ADMIN"`), overworld and side-view maps default to
pixel-art terrain extracted from the ROM you select. No ROM or extracted artwork
is bundled or uploaded. The uploaded vanilla ROM is saved locally in
`localStorage.vanillaRom` as base64 and restored on the next visit, including
direct links to map pages. Generated ROMs and ROM-editor changes never overwrite
this clean input. **Close ROM** removes the saved copy and releases the loaded
game data. Browser storage/quota errors are reported; if saving fails, the loaded
ROM remains usable for the current visit. Extracted graphics are rebuilt from
the locally saved ROM rather than stored separately.

Vanilla uploads and saved copies must match either supported US ROM's full-file
SHA-256, including its iNES header:
`9fca03064a5113e6a92f550d9f42bac9ac1ae248a84df1f653d7cd7f76a1803d` or
`ad8c0fbcf092bf84b48e69fd3964eea4ed91bfe62abc352943d537979782680c`.
Verification happens before
parsing or persistence; mismatches and unavailable Web Crypto show an error.
Extended randomized ROMs remain available for inspection without vanilla
verification or persistence.

## Sprite palette editing

In the Sprite Editor, select a sprite palette, sub-palette and drawing color,
then choose **Change selected palette color**. Sprite color 0 is transparent;
colors 1–3 can be changed to NES colors. Palette bytes can be shared by other
sprites and areas, so changing one can recolor them too. Editing West Hyrule
sprites 0, sub-palette 0 links Link's colors across side-view areas, dark caves,
the overworld, lives and falling screens. Dark caves no longer tint Link blue
when linked. Independently edited colors override the link; select **Use linked
color** to restore it. Imported ROMs retain different palette colors as explicit
overrides. Palette edits are saved with tilesets and included in
JSON exports, imported ROMs, test ROMs and randomized ROMs. Raw `.chr` files
contain tile pixels only and cannot store palette changes.

- Use **ROM graphics** above each map to switch back to diagnostic colors.
- Outlined overworld locations are keyboard-focusable links to side-view rooms.
- **Down** also follows floor drops, including the hidden floor in Great Palace
  room 45. Drops select a connection by source screen, not the elevator's down
  slot. Multiple drops have screen-labeled buttons; hover for their destinations.
  The Level Exits editor continues to show the raw ROM connection slots.
- Side-view rooms overlay ROM-derived static enemy/NPC poses, collectible items
  (including keys, containers and jars), locked doors, and elevators. Statues
  remain part of the background metatile artwork, not duplicate sprites.
  **Enemies and items** toggles the overlay; **Entity outlines** toggles its
  gold/purple position markers. Hover or keyboard-focus a marker to inspect its
  ID, pixel coordinates, spawn flags and ROM offset. Expand **Room entities** to
  inspect every record, including overlapping entities.
- The renderer decodes NES 2bpp CHR patterns, background metatile tables, and
  palettes from the selected file. Shared palace room sets offer a **Palace
  appearance** selector for their different CHR banks and palettes. Opening a
  palace from the world map or location table selects its appearance automatically.
- Side-view rooms use the game's 13-row terrain masks, background scenes,
  extra terrain layers, bank-specific object dimensions, and ROM draw order.
  **Animate**, **Previous step**, and **Next step** reveal level commands over
  the background and initial terrain, including floor/ceiling changes, objects,
  and collectibles. The highlighted data row matches the displayed command.
  Cursor commands move the drawing position without adding tiles. Animation
  loops; **Stop Animation** pauses, **Show complete room** restores the full
  preview, and changing rooms stops and resets playback. Sprites use the game's 8x16 OAM
  format, transparent color zero, flips, bank-specific frame tables and separate
  sprite palettes. Object-generated doors use the fixed Y position from the ASM,
  and elevators show the default entry position (their position changes during
  play). Only the final object-generated door/elevator uses its dedicated slot.
  This is not a cycle-accurate emulator: animation, movement, projectiles,
  runtime-generated actors and boss-specific compositions are not simulated.
  Invisible generators, unsupported drawing routines and special commands retain
  explicit diagnostic markers/reasons rather than guessed artwork. The overlay
  shows ROM spawn records regardless of saved-game collection/death flags.
  For troubleshooting, sprites are shown above terrain even when their hardware
  priority flag would put them behind it; the NES scanline sprite limit is not
  applied. A sprite preview does not imply that an enemy ID is safe to randomize.
- The loader supports the US bank layout (MMC1, 128 KB PRG, 128 KB CHR, no trainer),
  including compatible NES 2.0 headers and this randomizer's extended maps.
  Other regional layouts and arbitrary ROM hacks are not supported.

### Development and validation

```sh
npm ci
npm start
npm test -- --watchAll=false
npm run build
```

Decoding and map interaction tests use synthetic data only. Optionally validate
every parsed room against your own local ROM without adding it to the repository:

```sh
Z2_TEST_ROM=/absolute/path/to/your-rom.nes npm test -- --watchAll=false --runInBand
```

Graphics address/layout research is based on the
[Zelda II disassembly](https://github.com/FiendsOfTheElements/z2disassembly);
game graphics and palettes are always read from the user's file.

## Enemy placement and emulator test ROMs

Enemy randomization now reads the selected ROM's enemy lists, validates pointers
against the game's 1 KB enemy buffer ($7000-$73FF), and refuses writes outside
verified records. The vanilla unused pointer at map set `2`, room `21` is
reported and ignored instead of interpreting room/overworld bytes as enemies.
Shared enemy records are randomized once, so every room referencing them agrees.

With **Monsters: Randomized**, optional **Difficulty smoothing** assigns each
location the stage at which its graph node first becomes reachable. Per-map-set
enemy tiers use the rankings in [Zelda II Enemy Difficulty Rankings.md](Zelda%20II%20Enemy%20Difficulty%20Rankings.md).
The maximum tier rises from 1 to 5 across the stages, with a window of up to
three tiers. Shared rooms and records use their earliest applicable stage;
shuffled palace rooms follow their new palace. Region-wide encounter records
without a mapped location use a simpler west/east and weak/strong baseline.
If nothing in the window fits the existing placement rules, the nearest
compatible tier is used; a warning identifies expanded windows. The option
does not apply to enemy-test ROMs or vanilla monsters, and defaults off. Shared
seed flags use version 3; versions 1 and 2 remain readable.

Overworld encounter rooms (West Hyrule, Death Mountain, East Hyrule and Maze
Island) have two lists: the room's pointer leads to the weak-encounter list, and
the strong-encounter list follows it directly (`pointer + size`). Both lists are
read and randomized. Where the list after a room is another room's own list, the
two share records and agree.

Spawn heights use the ASM lookup at bank 7 `$D5FB`, not a uniform four-bit Y
coordinate. Replacements retain the spawn-state bit and are filtered to exact,
in-range, foot-aligned positions. Ceiling enemies/generators stay in their own
placement class and retain their original height index. Western sets `0/1` and
eastern sets `2/3` use the appropriate bank exclusions. Towns, bosses, elevators,
doors, and other protected entries are preserved. Great Palace Deelers
(`$0D/$0E`) and orange Fokka (`$18`), documented as glitched in the ASM, are
conservatively excluded from replacements too. This is not a guarantee of
collision-free behavior for every enemy/room combination; emulator testing is
still needed for enemy-specific behavior.

Replacements are also checked against each room's collision grid (the same one
the traversal analysis uses, from `src/lib/zelda2/Z2EnemyTerrain.js`), so they do
not start inside floors, walls or ceilings. Generators are invisible and their Y
is often inside the floor or ceiling, so an enemy that inherited it used to start
embedded. An enemy may start with only its bottom tile in the floor, because the
engine lifts it onto the floor as it does for many vanilla enemies. Otherwise its
body must be clear in every room sharing the record. The replacement takes the
fitting spawn height nearest the original feet (within three tiles). A spot that
nothing fits keeps its vanilla enemy. Ceiling hangers (Ache, Acheman, Deelers)
that replace a generator start at the top spawn row, where vanilla places them.

To rapidly test enemies:

1. Load your original US ROM and select **ROM mode > Enemy test hubs**.
2. Set an integer seed and click **Generate Enemy Test ROM**, then
   **Download Current ROM**. The filename includes `enemy-test` and the seed.
3. Open it in your emulator with **fresh save RAM** and create a new character.
   Existing characters and save states retain their old stats; remove the
   matching `.sav` file or use your emulator's fresh-save facility.
4. Link starts in North Castle with attack/magic/life **8/8/8**, eight magic and
   heart containers, all eight equipment items and spells, and both sword
   techniques. Levels above eight are deliberately not used: the game indexes
   eight-entry stat tables. Container pickups cannot increase counts past eight
   in this test mode.
5. The 137 template locations are gathered into four open road hubs (West
   Hyrule, Death Mountain, East Hyrule, Maze Island), with ordinary entrances
   three tiles apart around `(23,52)`. Expand the generated entrance guides for
   exact coordinates. Ordinary interiors, local cave links and palace identities
   remain intact; intercontinental travel uses this fixed two-way loop:

   **West --cave 1-- Death Mountain --raft-- East --bridge-- Maze Island --cave 2-- West**

   The expanded-map loader selects the primary or secondary map within the
   destination bank explicitly, including Maze Island; it no longer indexes
   past the vanilla three-entry region lookup when entering continent 3.

   Each hub's onward connector is at `(23,49)` and its arrival connector is
   immediately to the right at `(24,49)`, just north of North Castle's `(23,52)`
   position in West Hyrule. A single mountain tile is directly above each
   connector. Travel clockwise by walking left from the arrival connector;
   walking back into the arrival connector returns to the previous continent.

Only enemies are shuffled in test mode; items and locations are not randomly shuffled,
and the connector loop is fixed independently of the seed.
All six crystals are already placed so the Great Palace barrier is open, but
palaces do not turn to stone. This is a diagnostic ROM, not a progression seed;
the adventure-completability checker is intentionally not run. Generate another
seed to test different enemy replacements on the same hubs. Normal adventure
generation does not receive the hub, test starting-stat or test container patches.

Enemy and hub unit tests use synthetic data. The optional `Z2_TEST_ROM` suite
also checks enemy-only byte boundaries across multiple seeds, deterministic
test ROMs, all hub coordinates/terrain, unchanged interiors and CHR, and that
the original input ROM stays untouched. No ROM is included in the repository.

## Room traversal analysis

Each side-view room page (`/maps/:mapSet/:mapNumber`) has a **Traversal** panel. It is built by
`src/lib/zelda2/Z2Traversal.js` and lists what Link needs to get from each entrance to every exit and item
in the room. Requirements use the same simple boolean syntax as the overworld data: each array entry is
ANDed, `|` means or, `&` means and, and `[]` means nothing is needed.

- **Literals:** `JUMP`, `FAIRY`, `HANDY_GLOVE`, `DOWNSTAB`, `UPSTAB` (only with the glove), and `KEY` (one
  palace key for this room's door; rooms are assumed to have at most one locked door).
- **Nodes:** `LEFT`, `RIGHT`, `UP`/`DOWN` (elevator, or fall arrival/exit; `DOWN@n` / `UP@FALL` when a room has
  more than one), and item names such as `KEY` or `HANDY_GLOVE` (`#2` for duplicates).
- **Physics:** collision uses the ROM's per-bank solidity thresholds and breakable, crumble and lava codes.
  Jumps are simulated frame by frame with the ROM's jump velocity (-4, or -5 with the Jump spell) and gravity.
  Link lands when his feet enter a solid tile, so a running jump clears a 3 tile wall without the spell.

  | Obstacle | No remedy | `JUMP` | `FAIRY` |
  | --- | --- | --- | --- |
  | Wall height | up to 3 tiles | 4-5 tiles | 6+ tiles |
  | Gap width | up to 4 tiles | 5 tiles | 6+ tiles |

- **Fairy** flies through locked doors but not through solid blocks or lava, and can turn back into Link
  anywhere he fits.
- The panel compares results with the hand-entered `src/lib/zelda2/templates/z2-rooms.meta.js` (match, match
  plus extra `FAIRY` routes, differs, not found, or new). It also has a reachability preview: pick an entrance
  and abilities to see where Link (green) or the Fairy (pink) can go.
- Enemies, bosses, damage and magic costs are not modelled yet. The full list of assumptions is in
  `TRAVERSAL_ASSUMPTIONS` and is shown in the panel.

The analysis is read-only and does not affect ROM generation yet. In palace rooms the panel also applies the
ROM's starting door/item state and marks the crystal statue and boss key, the same way the palace analysis does.

## Vanilla location traversal validation

The ADMIN **Location Traversal** tool (`/locations/:locationId`) extends the room
analysis to non-palace locations. Load an original US ROM, choose a location, or
click **Analyze all locations** to compare all 130 non-palace entries. This is
read-only: it does not replace generation requirements or change ROM bytes.

- Multi-room caves retain directional paths and distinct, ROM-routed overworld
  returns. Jump Cave and Fairy Cave have different forward/reverse requirements.
- Entry decoding respects native position codes, falling entrances, both entry
  directions for forced encounters, and the selected viewport in fixed-screen
  rooms. A fixed-screen reward can live on screen 1 or 2, not just screen 0.
- Pickups are matched to their exact ROM byte offsets, including pickups in later
  rooms of Medicine Cave and Hammer Cave. Independent pickup-origin return
  probes are shown separately; they are not proofs that every pickup state can
  escape, and cannot supply shortcuts to the forward graph.
- Physical requirements and scripted metadata remain separate. **Fairy can cross
  Saria's water in both directions.** The current static model does not reproduce
  every metadata alternative, including Saria's `JUMP` route and Bagu's scripted
  permission. These appear as partial comparisons, not automatic metadata fixes.
- NPC rewards, town-door/script access, reveals, container checks, unresolved
  arrivals and key-supply semantics remain explicit limitations. Incomplete
  graphs are not reported as proven unreachable routes. Continent transports
  and extended/randomized ROMs are explicitly outside this vanilla comparison.

[`Z2LocationAnalysis.js`](src/lib/zelda2/Z2LocationAnalysis.js) caches analysis
on demand per ROM and yields between rooms. It reuses the room graph builder
without changing the palace solver or starting work during normal generation.
Synthetic tests cover graph direction, entry contexts, exact pickup identity,
scripted alternatives and read-only behavior. With `Z2_TEST_ROM` set, tests also
analyze every vanilla non-palace entry and verify unchanged ROM bytes and metadata.

Palace traversal (including graphs needed for key/room shuffling) and analyzed
location reports persist in `localStorage` under `traversal[ROM_HASH]`, where
`ROM_HASH` is the SHA-256 of the entire selected file. Reopening the same ROM
reuses the versioned cache; no ROM bytes or graphics are stored in it.
**Re-extract traversal requirements**, visible only in ADMIN mode on either
traversal page, clears that ROM's cache and rebuilds both analyses. Storage
errors are logged and normal extraction remains available without persistence.

## Palace traversal analysis

`/palaces/:palaceId` (also linked from the Debugging Tools and from every palace room page) treats each palace
as a graph of rooms. `src/lib/zelda2/Z2PalaceGraph.js` finds every room reachable from the entrance through room
exits, joins the per-room traversal results into one graph, and reduces it to what is needed to reach the
palace item and to complete the palace (crystal statue, or Thunderbird in the Great Palace).

- **Keys are a remedy, not a global prerequisite.** Every reachable key is counted (including the key a boss
  drops when beaten), and every locked door uses one. `MAGIC_KEY` opens all doors, and `FAIRY` flies through
  them. The solver tries every order of opening doors, so it can tell **guaranteed** requirements (any order
  works) from **lucky** ones (only works if keys are spent on the right doors). Guaranteed requirements must
  also stay guaranteed with extra abilities, because more abilities can expose more doors to waste keys on.
- **Starting state from the ROM:** each palace room has 4 item presence bits (one per screen, loaded into RAM
  $0680/$06A0/$06C0 on a new game). A clear bit means that screen's door starts unlocked and its item starts
  collected. Vanilla P1 pre-opens 4 of its 8 doors, and vanilla P5/P6 have far fewer keys than the level data
  suggests, which is why the P5 and P6 results depend on `FAIRY` or `MAGIC_KEY`.
- The page compares each result with the existing location meta and shows it in the location meta format.
  Literals the traversal cannot see (`THUNDER`, `REFLECT`, `CRYSTALS`) are kept from the meta.
- `src/lib/zelda2/Z2PalaceAnalysis.js` runs the analysis for every palace in the background (in small time
  slices, about 30 seconds for all seven) and shares one run per ROM between this page and the randomizer. The
  page moves the palace being viewed to the front of the queue. The full list of assumptions is in
  `PALACE_ASSUMPTIONS`.

### Palace logic in the randomizer

Palace requirements are always **derived from ROM** in the web randomizer; there is no separate selector.
The analysis starts as soon as a ROM is loaded. Randomizing waits for it to
finish, then `applyDerivedPalaceRequirements` replaces each palace's `itemRequirements` and
`completionRequirements` in a copy of the location meta. It uses the guaranteed requirements and keeps the meta
literals the traversal cannot see. A palace falls back to the hand-written meta if its analysis fails, has
warnings, or cannot reach its item or completion. Fallbacks are logged to the console.

The command-line `randomize.js` still uses the hand-written requirements, because it has no parsed ROM.

Derived requirements mix `&` and `|` in one entry (for example
`"FAIRY & HANDY_GLOVE | HANDY_GLOVE & MAGIC_KEY"`). `&` binds tighter than `|`, and the randomizer places every
remedy in the alternative it picks.

### Palace key shuffle

With derived palace logic, the **Palace keys** option (default **Shuffled**) moves keys and minor items (point
bags, 1UPs) between the item spots of P1-P6. The code is in `src/lib/zelda2/Z2PalaceItems.js`.
Shuffling palace rooms automatically selects and locks shuffled keys; with vanilla rooms, either key setting is available.

- **Slots.** Every palace item is a collectable level object, and its item ID is one byte of the room's level
  data. Whether it is there at the start is the room screen's presence bit (the same bit that pre-opens a door on
  that screen). Rooms often share level data, even across palaces of the same map set (P1/P2/P5 and P3/P4/P6),
  so an item byte holds the same item in every room that uses it, while presence is chosen per room screen.
- **One analysis, many layouts.** The shared palace analysis now analyzes each room once, with every item
  present and labeled by its slot (`SLOT_<offset>`); doors keep the ROM's presence. `applyPalaceLayout` turns
  that graph into the graph for any layout, and `reducePalace` (about 1 ms) solves it. Applying the ROM's own
  layout reproduces the per-room analysis exactly.
- **What changes.** The big-item slots filled by the overworld randomizer, screens with doors, and the Great
  Palace stay as they are. Each palace keeps its vanilla number of keys and other item screens (P6 keeps zero
  keys, so it still needs the Magic Key or the Fairy for its locked doors). Boss keys are not moved.
- **Accepting a layout.** `shufflePalaceItems` (seeded) picks key and filler screens palace by palace and
  tracks which shared bytes must hold a key. A layout is kept only if its guaranteed requirements are no
  stricter than vanilla's: every ability set that guarantees the item or completion in vanilla still does. A
  map set falls back to its vanilla layout if no layout is found (this did not happen for any tested seed).
- **Patching.** `derivePalaceLogic` returns the layout and the requirements derived from it, and
  `ROM.patchRom(graph, maps, levels, palaceItems)` writes the item bytes and presence bits. A test re-parses a
  patched ROM and checks that the analysis matches the intended layout.

### Palace room shuffle

The **Palace rooms** option (derived logic only, default **Vanilla**, experimental) rewires the palaces' rooms.
The code is in `src/lib/zelda2/Z2PalaceRooms.js`.

- **Only the exit table changes.** Rooms keep their map numbers, so level data, enemies and presence bits stay
  with the room. Each room has four exit bytes (left, down, up, right). A side exit arrives on the far screen
  of the next room (left exit: screen 3, right exit: screen 0), and an elevator arrives on the other room's
  elevator screen. The vanilla table follows these rules exactly, and every open port has a matching exit
  back. Exit bytes behind closed sides (such as P1 room 7's right side) are cleared to "no exit".
- **Pools.** Rooms are pooled between palaces that share a map set: P1/P2/P5, P3/P4/P6, and the Great Palace
  on its own. Each palace keeps its overworld entrance room, its boss room (boss sprites come from the
  palace's CHR bank), its vanilla room count, and exactly one big-item room. If the item room came from another
  palace, the randomizer writes that palace's item to the moved room's offset (`palaceItems.itemOffsets`).
- **Bonded rooms.** Falls use the exit byte of the screen Link falls from and land on a fixed screen, so a pit
  room stays bonded to its landing room (P4 24→30→34, P6's 40→45→48→55 loop, GP 41→45→48, and others). Link
  must enter a bonded group where he can still reach all of it. Dark Link's room stays behind Thunderbird's.
- **Wiring.** Rooms are split between the palaces so each palace's left/right and up/down ports pair up, with
  enough pairs to connect every room (vanilla palaces are nearly trees: about one pair per room). Each palace
  is grown as a random spanning tree from its entrance, multi-port rooms first and dead ends last, and the
  leftover ports are paired (never a room into itself).
- **Acceptance.** Keys and minor items are placed again for the new rooms. Palaces with keys get one key more
  or less per extra or missing locked door, and P6 still has none. A layout is accepted if the palace is
  completable, its item is reachable, and nothing newly needs the Magic Key or the Fairy: every vanilla way
  through must still have a way needing no more of those two. Other abilities (Jump, glove, stabs) may become
  required; the randomizer uses the derived requirements. A group keeps its vanilla rooms if no layout is
  found (none did in 40 tested seeds; a seed takes about half a second once the palace analysis is done).
- **Validation.** Tests check the room model against the vanilla exit table, check roles and reciprocal exits
  for shuffled seeds, re-analyze a patched ROM to confirm it matches the predicted rooms and requirements, and
  check that room-shuffled seeds are beatable.
- **Not verified yet.** Room shuffling needs emulator testing: rooms and regular enemies drawn with another
  palace's CHR bank, Great Palace rewiring, and whether the engine has any room-number-specific behavior.

An elevator's shaft is now ignored when looking for pits. The elevator always fills its 2-tile shaft, so the
open shaft bottom beside the elevator's column had been read as a fall through that screen's exit byte.

### Admin palace maps

With `localStorage.mode = "ADMIN"`, the debugging tools include a **Palaces** section that draws every room of
each palace on one map (`src/components/PalaceMaps.jsx`, layout and rendering in
`src/lib/zelda2/Z2PalaceMap.js`). Rooms are placed on a grid by a breadth-first walk from the entrance. Left
and right exits sit beside each other, and up, down and pit exits sit above or below. When the cell is
taken, the room goes to the nearest free cell. Gold lines join rooms in neighboring cells, orange lines
connect rooms that could not be placed next to each other, dashed lines show pits, and arrows mark one-way
connections. Each room links to its single-room viewer. After a ROM is randomized, the maps show the
shuffled palaces.

## Overworld generation

When **Overworld** is set to Randomized, West Hyrule and East Hyrule are rebuilt by
`src/lib/rando/OverworldGenerator.js`. Death Mountain and Maze Island are always generated alongside
randomized overworlds, including legacy styles; there is no separate toggle. Two more settings control it:

- **World style** sets the shape of the land:
  - **Continent**: one large landmass.
  - **Islands**: an archipelago.
  - **Canyon**: mountain walls with valleys between them.
  - **Lakes**: land broken up by inland lakes.
  - **Mountainous**: dense mountain ranges.
  - **Caldera**: a ring of land around a central lake.
  - **Legacy cellular** and **Legacy islands** keep the old `TerrainGenerator.js` maps for West and East,
    with generated Death Mountain and Maze Island.
- **Climate** sets the biome mix: Classic, Lush/Wetlands, Arid, Highlands, Swampland or Chaos. Climate is
  hidden for the legacy styles.

Land is shaped with domain-warped noise. Biomes come from a warped Voronoi field with small patches and
beaches on top, and ridged mountain ranges are added for every style except Canyon. Regions are then split by
gates: bridges, shallows fordable with the BOOTS, boulders broken by the HAMMER, and passage caves. Each
region becomes an isolation zone of the template, so the existing graph randomizer works unchanged. Raft docks
and the Maze Island bridge are placed on coastline nodes, and caves prefer cave nodes. After randomizing,
`decorateLocationTerrain` paints the ground around towns, palaces and caves so they fit in. Every map stays
under the ROM limit of 0x580 runs per continent.

The randomizer can still occasionally fail to place every node in a generated world (about 0.4% of seeds). If
that happens, Home retries the overworld up to 5 times with a terrain seed derived from the main seed, so the
same seed always produces the same ROM. The `/terrain` debug page previews any style, climate and seed.

### Death Mountain and Maze Island

These use a separate random stream, so turning them on or off doesn't change West or East Hyrule.

- **Death Mountain** is a warped mountain mass surrounded by sea. Its 17 zones keep their vanilla node counts.
  The generator reserves a seed point for every zone first. Then it carves winding valleys from each seed,
  keeping at least two mountain tiles between valleys. Valley floors follow the climate. Caves are cut into
  valley walls: mountain tiles with exactly one walkable neighbor, spread apart. Each valley is its own
  isolation zone, so the cave graph decides how they connect.
- **Maze Island** is a braided maze of road corridors (a recursive backtracker with a few extra openings)
  inside a noisy mountain border. The bridge enters from a random side, matching vanilla: the bridge node is the
  outermost land tile and the bridge tiles run into the sea. The other locations sit on dead ends, away from
  the bridge.

## Town spell shuffle

Set **Town spells** to Shuffled to change which spell each wise man teaches (`src/lib/rando/SpellShuffle.js`).
The spell's name, function bits, effect, magic costs and the wise man's text all move together. Each town keeps
its own requirements, such as the Mirror, the Water of Life, the child or the magic containers. Only the spell
it teaches changes, and the logic follows that.

Some spell orders can't be completed. For example, JUMP may end up in an East town when the West needs it.
When that happens, Home tries the next spell order derived from the seed, up to 10 times. The browser console
logs the final assignment ("Town spells: ...").

Making this work also needed two logic fixes in `Z2Randomizer.js`:

- The 8-container MAGIC check now keys on the town's requirements instead of assuming THUNDER.
- Item locations that failed earlier are rechecked whenever any new spell or ability is learned, not only when
  the magic level rises.

## Continent connections

**Continent connections > Shuffled (experimental)** changes which continents the
raft, bridge and two cave passages connect. It keeps towns, palaces and ordinary
caves on their existing continents. All four continents are connected, every
transport is two-way, and the raft still requires the Raft item in both directions.
The item solver uses the same connection plan that is written to the ROM.

This mode requires the organic generator and generated Death Mountain/Maze Island.
Selecting it enables those settings; choosing vanilla maps
or a legacy world style restores vanilla connections. Incompatible combinations
pasted through flags are rejected at generation rather than silently ignored.
Both full-randomization presets include shuffled connections.

The terrain generator adapts each continent's location inventory to its new
connectors. Docks and bridges use sites beside water; a mountain-wall site may
receive a small water landing without opening a new walkable route between zones.
ADMIN map previews identify each connector's transport and destination.

The ROM uses reserved location slots 40 (bridge), 41 (raft), 42 and 43 (caves)
on each continent. Active endpoints carry the external-world bit and destination
continent; unused connector slots are hidden. The native engine matches the same
slot at the other end. Guarded patches select PRG banks and location/enemy pointer
tables using the destination region, recognize the raft by slot rather than
vanilla coordinates, and restrict the bridge music correction to the bridge slot.
Vanilla-connection adventures do not receive these patches.

Tests execute the short patched/native 6502 paths against a user-supplied US ROM
for all 48 transport/direction combinations, check raft gating, preserve town/palace
banks, and verify hub geometry and ROM round trips. Progression tests cover all
36 style/climate combinations, including shuffled spells and starting loadouts.
These checks do not replace playtesting travel and animations in a full emulator.

## Seed & flags

Every option is stored in a short flags string, shown above the options as `SEED#FLAGS` (for example
`777#1404000820012`). Copy it to share a seed. Pasting or typing one sets the seed and every option at once; a seed
on its own keeps the current options. `src/lib/rando/Flags.js` defines the format:

- The first hex digit is the format version, currently `2`. Version `1` strings
  still load their original settings and default to vanilla continent connections.
- The remaining digits are a bit stream. Each field is stored as its offset from the default, using the fewest bits
  that fit. Booleans take one bit, and starting items, spells and techniques are bit masks.
- Trailing zero digits are dropped, so all-default flags are just `2`.
- The value lists are part of the format. Adding, removing or reordering values needs a new version.
- The UI groups settings as ROM mode, overworld generation, spells & monsters, and palaces.
  Retired special-area and palace-logic fields remain in the format for compatibility, but pasted settings
  use automatic special-area generation and ROM-derived palace logic. Shuffled rooms also force shuffled keys.
  The displayed/copied flags reflect these effective settings after leaving the input.

## Starting inventory

The **Starting inventory** section (Adventure mode only) sets Link's attack, magic and life levels, heart
containers (1–8) and magic containers (4–8), and any items, spells and sword techniques he starts with.
`src/lib/rando/StartingLoadout.js` writes them into the new-save table in bank 5 ($BAE3, file offset 0x17AF3).
With shuffled spells, a starting spell is set in the slot that now holds it.

- **Logic:** starting gear seeds the randomizer and the completability test. It is never placed in the world, and
  requirements it covers are skipped. Magic requirements count from the starting containers.
- **Container cap:** the game's pickup routine (bank 7 $E7CD) adds containers with no upper limit, so it now calls
  a capped version at $FEAA, in unused space. Heart containers that would go past eight are replaced with 500
  point bags.

## Presets

Two buttons at the top of **Options** set many options at once. They don't change the seed.

- **Full randomization** turns on every randomization option (randomized overworld, generated Death Mountain
  and Maze Island, shuffled continent connections and spells, randomized monsters,
  derived palace logic, shuffled palace items and rooms).
  It picks a random world style (legacy styles excluded) and climate, and resets the starting inventory.
- **Chaos!** does the same, then also randomizes the starting attack, magic and life levels, heart and magic
  containers, and a random set of starting items, spells and sword techniques.

Both presets update the seed & flags string, so a chaos run can be shared like any other.

## Notes

### Templates

Show predefined node layouts with positions and no set connections and randomization attributes.  Connections are set randomly.

### Graph

Randomization and testing playability is performed through the use of a graph.  Nodes are randomly placed, and then connections are randomly placed.  Then items are placed randomly, but in such a way that the seed is completeable.  The graph is then used to generate the map.

![Graph Image](https://github.com/deusprogrammer/zelda2-randomizer-react/raw/main/Vanilla_Graph.png)

### Location Meta

Shows location data like map number, map set, number of item slots, spell slots, and hard connections known as "links" (i.e. like between caves, bridges, Life Town N and S...)

### Data Structures

#### Location Meta Examples
    
[Location Metadata File](https://github.com/deusprogrammer/zelda2-randomizer-react/blob/main/src/lib/zelda2/templates/z2-location.v2.meta.js)
    
##### Cave with links

    {
        "id": "JUMP_CAVE_N",
        "type": "CAVE",
        "continent": 0,
        "mapSet": 0,
        "mapNumber": 9,
        "passThrough": false,
        "items": [],
        "spells": [],
        "linkRequirements": {
            "JUMP_CAVE_S" : "FAIRY | JUMP"
        },
        "links": [
            "JUMP_CAVE_S"
        ]
    }

##### Towns

    {
        "id": "FAIRY_TOWN",
        "type": "TOWN",
        "continent": 0,
        "mapSet": 1,
        "mapNumber": 11,
        "passThrough": false,
        "items": [],
        "ability": "DOWNSTAB",
        "spellRequirements": ["MEDICINE"],
        "abilityRequirements": ["JUMP"]
    }

    {
        "id": "SPELL_TOWN",
        "type": "TOWN",
        "continent": 2,
        "mapSet": 2,
        "mapNumber": 18,
        "passThrough": false,
        "items": [
            "BIG_ITEM",
            "BIG_ITEM"
        ],
        "spellRequirements": [],
        "itemRequirements": [
            "SPELL",
            "MAGIC7"
        ],
        "revealRequirements": [
            "HAMMER"
        ]
    }

##### Palaces

    {
        "id": "P2",
        "type": "PALACE",
        "continent": 0,
        "mapSet": 3,
        "mapNumber": 14,
        "passThrough": false,
        "items": [
            "BIG_ITEM"
        ],
        "completionRequirements": [
            "HANDY_GLOVE"
        ]
    }

    {
        "id": "GP",
        "type": "PALACE",
        "continent": 2,
        "mapSet": 5,
        "mapNumber": 0,
        "passThrough": false,
        "items": [
            "BIG_ITEM"
        ],
        "spells": [],
        "entryRequirements": [
            "CRYSTALS"
        ],
        "completionRequirements": [
            "THUNDER",
            "DOWNSTAB",
            "HANDY_GLOVE"
        ]
    }

#### ROM Generation

##### ROM Generation Process

A randomized ROM will be generated by combining a [template](https://github.com/deusprogrammer/zelda2-randomizer-react/blob/main/src/lib/zelda2/templates/z2-vanilla.v2.template.js) together with location meta data and processing by the randomizer.  This produces a [graph](https://github.com/deusprogrammer/zelda2-randomizer-react/blob/main/src/lib/zelda2/templates/z2-vanilla.v2.graph.js) that is then used to write the data back to the vanilla ROM.

![ROM Generation Diagram](https://github.com/deusprogrammer/zelda2-randomizer-react/raw/main/ROM_Generation.png)

##### ROM Generation Logs

[Example Logs](https://github.com/deusprogrammer/zelda2-randomizer-react/blob/main/src/lib/scripts/output.log)

### ROM Hacking Notes

If these are helpful to anyone, I have my [notes](https://github.com/deusprogrammer/zelda2-randomizer-react/blob/main/NOTES.md) in this repo.
