# Zelda 2: The Adventure of Link — Randomizer Complete Reference

This document is the comprehensive technical reference for the Zelda 2 Randomizer. It captures ROM memory layout, game data structures, the randomization algorithm, terrain generation system, and all reverse-engineered knowledge embedded in this codebase. Much of this information is difficult or impossible to find elsewhere.

**Updated: December 10, 2026.** This reference describes the current web randomizer,
including ROM-derived palace logic, key and room shuffling, organic overworlds,
generated Death Mountain and Maze Island, town spell shuffling, and shuffled
continent connections. Examples of vanilla locations and routes below describe
the original ROM, not constraints on a randomized seed.

### Current behavior at a glance

| Area | Current behavior |
|------|------------------|
| ROM mode | Adventure randomization or compact enemy/transport test hubs |
| Overworld | Vanilla terrain, six organic styles, or two legacy styles |
| Special continents | Death Mountain and Maze Island are generated whenever the overworld is randomized, including with legacy styles |
| Palace logic | Always derived from the supplied ROM in the web UI, with explicit per-palace fallbacks |
| Palace keys | Independently selectable with vanilla rooms; always shuffled when rooms are shuffled |
| Palace rooms | Optional, experimental rewiring within compatible room pools |
| Town spells | Optional permutation; town prerequisites remain attached to towns |
| Continent connections | Optional connected, reciprocal topology using the raft, bridge and two caves |
| Starting inventory | Configurable levels, containers, equipment, spells and sword techniques |
| Shared settings | `SEED#FLAGS`, version 2 hex flags; version 1 remains readable |
| Diagnostics | ADMIN overworld previews, per-room traversal, palace analysis, full palace maps and read-only vanilla location comparisons |

The room/palace solvers are bounded models of traversal and key use, not full NES
emulation. A solver-approved seed still needs gameplay testing for combat,
animation, timing and engine behaviors outside those models.

---

## Table of Contents

1. [NES ROM Format](#1-nes-rom-format)
2. [NES CPU & 6502 Assembly Reference](#2-nes-cpu--6502-assembly-reference)
3. [NES Memory Banking & Address Conversion](#3-nes-memory-banking--address-conversion)
4. [Overworld Structure](#4-overworld-structure)
5. [Terrain Type Reference](#5-terrain-type-reference)
6. [Location Data Structure](#6-location-data-structure)
7. [ROM File Offsets — West Hyrule Locations](#7-rom-file-offsets--west-hyrule-locations)
8. [ROM File Offsets — Death Mountain / Maze Island Locations](#8-rom-file-offsets--death-mountain--maze-island-locations)
9. [ROM File Offsets — East Hyrule / Maze Island Locations](#9-rom-file-offsets--east-hyrule--maze-island-locations)
10. [Overworld Sprite Map Layout](#10-overworld-sprite-map-layout)
11. [Side-View Level Data](#11-side-view-level-data)
12. [Enemy Data Format](#12-enemy-data-format)
13. [Item Reference](#13-item-reference)
14. [Spell / Ability Reference](#14-spell--ability-reference)
15. [Enemy Type Reference](#15-enemy-type-reference)
16. [In-Game Text Encoding](#16-in-game-text-encoding)
17. [Continent Exit (Cross-Continent Travel) Addresses](#17-continent-exit-cross-continent-travel-addresses)
18. [Palace Palette Locations](#18-palace-palette-locations)
19. [Item ROM Locations (Pickup Bytes)](#19-item-rom-locations-pickup-bytes)
20. [Key ROM Patches Applied by the Randomizer](#20-key-rom-patches-applied-by-the-randomizer)
21. [Map Extension Hack](#21-map-extension-hack)
22. [Randomization Algorithm](#22-randomization-algorithm)
23. [Terrain Generation System](#23-terrain-generation-system)
24. [Graph & Template System](#24-graph--template-system)
25. [Isolation Zones](#25-isolation-zones)
26. [ROM Object Types Reference](#26-rom-object-types-reference)
27. [Known Bugs & Limitations](#27-known-bugs--limitations)
28. [Code Analysis Notes](#28-code-analysis-notes)
29. [Room Traversal and Requirement Derivation](#29-room-traversal-and-requirement-derivation)
30. [Palace Graphs and Key-Order Safety](#30-palace-graphs-and-key-order-safety)
31. [Palace Key and Room Randomization](#31-palace-key-and-room-randomization)
32. [Spells, Starting Inventory and Shared Flags](#32-spells-starting-inventory-and-shared-flags)
33. [Shuffled Continent Connections and Test Hubs](#33-shuffled-continent-connections-and-test-hubs)
34. [Validation and Regression Tests](#34-validation-and-regression-tests)
35. [Vanilla Non-Palace Location Validation](#35-vanilla-non-palace-location-validation)

---

## 1. NES ROM Format

The NES ROM uses the iNES format with a 16-byte header followed by PRG ROM and CHR ROM data.

### iNES Header (offset 0x00–0x0F)

| Offset | Field | Notes |
|--------|-------|-------|
| 0x0–0x3 | `nesHeader` | Magic bytes: `NES\x1A` |
| 0x4 | `prgRomSize` | Number of 16 KB PRG ROM banks |
| 0x5 | `chrRomSize` | Number of 8 KB CHR ROM banks |
| 0x6 (bit 0) | `mirroring` | 0 = horizontal, 1 = vertical |
| 0x6 (bit 1) | `battery` | Battery-backed SRAM present |
| 0x6 (bit 2) | `trainer` | 512-byte trainer present |
| 0x6 (bit 3) | `ignoreMirroring` | Four-screen VRAM |
| 0x6 (bits 4–7) | `lowerMapperNumber` | Lower nibble of mapper number |
| 0x7 (bit 0) | `vsUniSystem` | VS UniSystem ROM |
| 0x7 (bit 1) | `playChoice` | PlayChoice-10 ROM |
| 0x7 (bits 2–3) | `nes2_0` | NES 2.0 format flag |
| 0x7 (bits 4–7) | `upperMapperNumber` | Upper nibble of mapper number |
| 0x8 | `prgRamSize` | PRG RAM size (8 KB units) |
| 0x9 (bits 0–1) | `tvSystem2` | TV system |
| 0x9 (bit 4) | `prgRam` | PRG RAM present |
| 0x9 (bit 5) | `busConfig` | Bus conflicts |
| 0xA–0xF | `padding` | Zero padding |

### ROM File Size

The vanilla Zelda 2 ROM is detected as non-extended. The randomizer writes a custom header byte to mark the ROM as an extended/randomized ROM so that the parser knows which map offsets to use.

```javascript
isExtended(rom)  // Returns true if ROM has been extended by the randomizer
```

---

## 2. NES CPU & 6502 Assembly Reference

Zelda 2 runs on a 6502 CPU. The randomizer includes an assembler (`Assembler.js`) that converts 6502 mnemonics into bytes for injecting code patches.

### Registers (all 1 byte)

| Register | Description |
|----------|-------------|
| `A` | Accumulator — primary arithmetic/logic register |
| `X` | X Index Register — loop counter, array indexing |
| `Y` | Y Index Register — loop counter, array indexing |
| `PC` | Program Counter |
| `S` | Stack Pointer |
| `P` | Status Register (flags) |

### Status Flags (bits of `P`)

```
7654 3210
NV-B DIZC

N = Negative flag
V = Overflow flag
- = Always set (bit 5)
B = Break
D = Decimal mode
I = Interrupt Disable
Z = Zero flag (result was zero)
C = Carry flag
```

### Instruction Quick Reference

**Load / Store**
| Mnemonic | Operation | Notes |
|----------|-----------|-------|
| `LDA M` | `M → A` | Load accumulator |
| `LDX M` | `M → X` | Load X register |
| `LDY M` | `M → Y` | Load Y register |
| `STA M` | `A → M` | Store accumulator |
| `STX M` | `X → M` | Store X register |
| `STY M` | `Y → M` | Store Y register |

**Arithmetic / Logic**
| Mnemonic | Operation | Notes |
|----------|-----------|-------|
| `AND M` | `A & M → A` | Bitwise AND |
| `ORA M` | `A \| M → A` | Bitwise OR |
| `ADC M` | `A + M + C → A` | Add with carry |
| `SBC M` | `A - M - !C → A` | Subtract with borrow |
| `CMP M` | `A - M` | Compare (sets flags, discards result) |
| `CPX M` | `X - M` | Compare X |
| `CPY M` | `Y - M` | Compare Y |

**Shifts / Rotates**
| Mnemonic | Operation | Notes |
|----------|-----------|-------|
| `ASL` | `C ← 76543210 ← 0` | Arithmetic shift left (multiply by 2) |
| `LSR` | `0 → 76543210 → C` | Logical shift right (divide by 2) |
| `ROL` | `C ← 76543210 ← C` | Rotate left through carry |
| `ROR` | `C → 76543210 → C` | Rotate right through carry |

**Increment / Decrement**
| Mnemonic | Operation |
|----------|-----------|
| `INC M` | `M + 1 → M` |
| `INX` | `X + 1 → X` |
| `INY` | `Y + 1 → Y` |
| `DEC M` | `M - 1 → M` |
| `DEX` | `X - 1 → X` |
| `DEY` | `Y - 1 → Y` |

**Branches (relative, ±127 bytes)**
| Mnemonic | Condition | Notes |
|----------|-----------|-------|
| `BCC` | Carry clear | C = 0 |
| `BCS` | Carry set | C = 1 |
| `BNE` | Not zero | Z = 0 |
| `BEQ` | Zero | Z = 1 |
| `BPL` | Plus (positive) | N = 0 |
| `BMI` | Minus (negative) | N = 1 |
| `BVC` | Overflow clear | V = 0 |
| `BVS` | Overflow set | V = 1 |

**Jump / Call**
| Mnemonic | Operation |
|----------|-----------|
| `JMP addr` | Jump to address |
| `JSR addr` | Jump to subroutine (push PC to stack) |
| `RTS` | Return from subroutine |

---

## 3. NES Memory Banking & Address Conversion

Zelda 2 uses **bank-switched PRG ROM**. The NES CPU can only see 32 KB of PRG ROM at a time ($8000–$FFFF). Banks are swapped in dynamically.

### Address Conversion Formula

```javascript
toFileAddr(ramAddress, bank) {
    return (ramAddress - 0x8000) + (bank * 0x4000) + 0x10;
}
```

- **`ramAddress`**: The CPU address as seen at runtime (e.g., `0x8523`)
- **`bank`**: The PRG ROM bank number (0-indexed)
- **`+ 0x10`**: Skips the 16-byte iNES header
- Each bank is `0x4000` (16 KB) in size

### Example

Bank 1, CPU address `0x8523`:
```
File offset = (0x8523 - 0x8000) + (1 * 0x4000) + 0x10
            = 0x0523 + 0x4000 + 0x10
            = 0x4533
```

### Key Pointer Tables

| Symbol | RAM Address | Description |
|--------|-------------|-------------|
| `MAP_POINTER_OFFSET1` | `0x8523` | Map pointer table (first half, per bank) |
| `MAP_POINTER_OFFSET2` | `0xA000` | Map pointer table (second half, per bank) |
| `ENEMY_POINTER_OFFSET1` | `0x85A1` | Enemy data pointer table (first half) |
| `ENEMY_POINTER_OFFSET2` | `0xA07E` | Enemy data pointer table (second half) |
| `LEVEL_EXITS_OFFSET1` | `0x871B` | Level exit data (first half) |
| `LEVEL_EXITS_OFFSET2` | `0xA1F8` | Level exit data (second half) |
| `BACKMAP_OFFSET` | `0x8000` | Background map pointer base |

All of the above are replicated in banks 1–5.

---

## 4. Overworld Structure

The game world is divided into **4 continents** (also called overworlds), each stored as a separate compressed sprite map.

### Continent Index

| Index | Internal Name | `worldNumber` | Description |
|-------|--------------|---------------|-------------|
| 0 | West Hyrule | 0 | Starting continent; North Castle, Palaces 1–3 |
| 1 | Death Mountain | 1 | The mountain range between West and East Hyrule; connects via caves |
| 2 | East Hyrule | 2 | Eastern continent; Palaces 5–6 and Great Palace; connects to Palace 4 on Maze Island |
| 3 | Maze Island | 3 | Small island off east coast; Palace 4, child quest |

### Map Set Values (`mapSet`)

| Value | Description |
|-------|-------------|
| `0x0` | World (overworld map — no named interior) |
| `0x1` | West Hyrule towns |
| `0x2` | East Hyrule towns |
| `0x3` | Palace set 1 (Palaces 1, 2 and 5) |
| `0x4` | Palace set 2 (Palaces 3, 4 and 6) |
| `0x5` | Grand Palace |

These are **location-record** `mapSet` values. Parsed side-view arrays use
different indices: town rooms are set 4, palace pools are sets 5 (P1/P2/P5),
6 (P3/P4/P6), and 7 (Great Palace); sets 0–3 are overworld encounter rooms.
Do not use the location bit-field values as indices into `sideViewMaps`.

### Cross-Continent Travel

Movement between continents uses external location records and matching endpoints.
The `passThrough` bit below controls additional arrival behavior; it is not the
same as the `external` bit that selects external-world routing. Shuffled
continent endpoints set `external = 1`, `mapSet = 0`, and `passThrough = 0`.

**Passthrough detection (from disassembly at `07:CCDA`):**
```asm
LDA $6ABD,Y     ; Load continent/flags byte
AND #$40        ; Mask passthrough bit (0b01000000)
BEQ $CCF9       ; Branch if NOT a passthrough (bit not set)
```

The `external` flag (`0x80` in the first location byte) routes the player to a **different continent** rather than the overworld of the current map.

---

## 5. Terrain Type Reference

Overworld tiles are encoded as a 4-bit type in the compressed sprite map. Each byte in the map encodes a run: upper nibble = run length, lower nibble = terrain type.

### Terrain Types

| Hex | Constant | Display | Traversal |
|-----|----------|---------|-----------|
| `0x4` | `DESERT` | Sand | Walkable |
| `0x5` | `GRASS` | Grass | Walkable (default) |
| `0x6` | `FOREST` | Trees | Walkable |
| `0x7` | `SWAMP` | Swamp | Walkable (damages) |
| `0x8` | `CEMETARY` | Cemetery | Walkable |
| `0x9` | `PATH` / `ROAD` | Road/path | Walkable |
| `0xA` | `LAVA` | Lava | Impassable |
| `0xB` | `MOUNTAIN` | Mountains | Impassable (cave access only) |
| `0xC` | `WATER` / `DEEP_WATER` | Deep water | Impassable |
| `0xD` | `SHALLOWS` / `WATER` | Shallow water | Requires BOOTS |
| `0xE` | `ROCK` | Boulder | Requires HAMMER |
| `0xF` | `SPIDER` | — | Special encounter |

### Overworld Sprite Types (as stored in ROM location records)

| Value | Name | Symbol |
|-------|------|--------|
| 0 | Town | T |
| 1 | Cave | (black square) |
| 2 | Palace / Start | P |
| 3 | Bridge / Dock | = |
| 4 | Desert | . |
| 5 | Grass | , |
| 6 | Forest | : |
| 7 | Swamp | s |
| 8 | Graveyard | + |
| 9 | Road | (space) |
| 10 | Lava | > |
| 11 | Mountain | ^ |
| 12 | Water | ~ |
| 13 | Water (walkable / shallows) | ~ |
| 14 | Rock / Boulder | O |
| 15 | Spider | * |

---

## 6. Location Data Structure

Every overworld location (town, cave, palace, etc.) in the ROM is described by a 4-byte record stored at a known ROM offset. The bit-field layout is as follows:

### Byte Layout

```
Byte 0 (at base offset):
  Bits 6–0  = Y coordinate on overworld (0x7F mask)
  Bit  7    = external flag (0x80) — exits to a different continent

Byte 1 (at base offset + 0x3F):
  Bits 5–0  = X coordinate on overworld (0x3F mask)
  Bit  6    = caveSeg — cave segment flag (0x40)
  Bit  7    = reserved (0x80)

Byte 2 (at base offset + 0x7E):
  Bits 5–0  = mapNumber — interior map index (0x3F mask)
  Bits 7–6  = hPosEnt — horizontal entry position (0xC0 mask)

Byte 3 (at base offset + 0xBD):
  Bits 1–0  = continent — 0=West, 1=DM, 2=East, 3=Maze (0x03 mask)
  Bits 4–2  = mapSet — which interior set to use (0x1C mask)
  Bit  5    = rightEnt — enter from right side (0x20)
  Bit  6    = passThrough — passthrough tile (0x40)
  Bit  7    = fallInto — player falls into this location (0x80)
```

### Location Metadata Fields (z2-location.meta.js)

Each location also has a JavaScript metadata record with the following fields:

```javascript
{
    id: "LOCATION_KEY",
    type: "TOWN" | "CAVE" | "PALACE" | "FOREST" | "PATH" | ...,
    continent: 0–3,              // Which overworld map
    worldNumber: 0–3,            // Same as continent (game index)
    mapSet: 0–5,                 // Interior map set
    mapNumber: 0–63,             // Which room/level
    passThrough: true|false,     // Is this a passthrough tile?
    ability: "",                 // Ability granted (e.g. "DOWNSTAB")
    abilityRequirements: [],     // Abilities needed to enter
    spellRequirements: [],       // Spells needed to enter
    items: ["ITEM_KEY", ...],    // Items obtainable here
    itemRequirements: [],        // Items needed to enter
    entryRequirements: [],       // Combined entry requirements
    completionRequirements: [],  // What's needed to complete this location
    links: [],                   // Connected locations
    linkRequirements: {},        // Requirements per link
    romMetaData: { offset, fields: [...] },  // ROM byte layout
    itemRomMetaData: []          // Item pickup byte offsets
}
```

---

## 7. ROM File Offsets — West Hyrule Locations

All offsets are **ROM file offsets** (not CPU addresses). The 4-byte location record crosses all four bytes described in Section 6. The base offset is the Y byte. Add `0x3F` for X, `0x7E` for mapNumber, `0xBD` for continent/flags.

### West Hyrule Location Offsets

| Location Key | Base File Offset | Description |
|-------------|-----------------|-------------|
| `NORTH_CASTLE` | `0x462F` | Starting location; Link's home |
| `TROPHY_CAVE` | `0x4630` | Trophy pickup cave |
| `FOREST_50P` | `0x4631` | 50 point bag in forest |
| `MAGIC_CAVE` | `0x4632` | Magic container cave |
| `FOREST_100P` | `0x4633` | 100 point bag in forest |
| `HEART_CLIFF` | `0x4634` | Heart container on cliff |
| `LOST_WOODS_1` | `0x4635` | Lost woods section 1 |
| `BUBBLE_CLIFF` | `0x4636` | Bubble passthrough cliff |
| `EX_LIFE_SWAMP_1` | `0x4637` | Extra life in swamp |
| `RED_JAR_CEM` | `0x4638` | Red jar in cemetery |
| `PARAPA_CAVE_N` | `0x4639` | Parapa Palace cave north entrance |
| `PARAPA_CAVE_S` | `0x463A` | Parapa Palace cave south entrance |
| `JUMP_CAVE_N` | `0x463B` | Jump cave north entrance |
| `JUMP_CAVE_S` | `0x463C` | Jump cave south entrance |
| `CAVE_200P` | `0x463D` | 200 point bag cave |
| `MEDICINE_CAVE` | `0x463E` | Medicine cave |
| `HEART_CAVE` | `0x463F` | Heart container cave |
| `FAIRY_CAVE_HOLE` | `0x4640` | Fairy cave hole entrance |
| `FAIRY_CAVE` | `0x4641` | Fairy cave interior |
| `LIFE_TOWN_BRIDGE_NS` | `0x4642` | Life town bridge (N/S) |
| `LIFE_TOWN_BRIDGE_EW` | `0x4643` | Life town bridge (E/W) |
| `DM_BRIDGE_EXIT_W` | `0x4644` | Death Mountain bridge - west exit |
| `DM_BRIDGE_EXIT_E` | `0x4645` | Death Mountain bridge - east exit |
| `MEDICINE_CAVE_FAIRY` | `0x4646` | Fairy at medicine cave |
| `RED_JAR_SWAMP` | `0x4647` | Red jar in swamp |
| `LIFE_TOWN_FAIRY` | `0x4648` | Fairy near Life town |
| `LOST_WOODS_2` | `0x4649` | Lost woods section 2 |
| `LOST_WOODS_3` | `0x464A` | Lost woods section 3 |
| `LOST_WOODS_4` | `0x464B` | Lost woods section 4 |
| `LOST_WOODS_5` | `0x464C` | Lost woods section 5 |
| `P2_RED_JAR` | `0x464D` | Red jar near Palace 2 |
| `RED_JAR_BEACH` | `0x464E` | Red jar on beach |
| `EX_LIFE_BEACH` | `0x464F` | Extra life on beach |
| `RAFT_DOCK_W` | `0x4658` | Western raft dock (cross-continent) |
| `DM_ENTRANCE` | `0x4659` | Death Mountain entrance |
| `DM_EXIT` | `0x465A` | Death Mountain exit |
| `KINGS_TOMB` | `0x465B` | King's tomb |
| `SHIELD_TOWN` | `0x465C` | Shield spell town |
| `JUMP_TOWN` | `0x465E` | Jump spell town |
| `LIFE_TOWN_S` | `0x465F` | Life spell town (south) |
| `LIFE_TOWN_N` | `0x4660` | Life spell town (north) |
| `BAGUS_CABIN` | `0x4661` | Bagu's cabin (BAGU_SAUCE item) |
| `FAIRY_TOWN` | `0x4662` | Fairy spell town |
| `P1` | `0x4663` | Palace 1 (Parapa Palace) |
| `P2` | `0x4664` | Palace 2 (Midoro Palace) |
| `P3` | `0x4665` | Palace 3 (Island Palace) |

### West Hyrule Map Data

| Constant | Value | Description |
|----------|-------|-------------|
| `WEST_HYRULE_MAP_VANILLA_OFFSET` | `0x506C` | Vanilla overworld sprite map start |
| `WEST_HYRULE_MAP_RANDO_OFFSET` | `0x7480` | Randomized overworld sprite map start |
| `WEST_HYRULE_MAP_LENGTH` | `0x538C - 0x506C = 0x320` | Size of vanilla map data |

---

## 8. ROM File Offsets — Death Mountain / Maze Island Locations

Death Mountain is the mountain range connecting West and East Hyrule. Its location table is shared with Maze Island (they are stored in the same bank).

### Death Mountain Location Offsets

| Location Key | Base File Offset | Description |
|-------------|-----------------|-------------|
| `CAVE_B_W` | `0x610C` | Cave B west entrance |
| `CAVE_B_E` | `0x610D` | Cave B east entrance |
| `CAVE_C_E` | `0x610E` | Cave C east entrance |
| `CAVE_C_W` | `0x610F` | Cave C west entrance |
| `CAVE_E_N` | `0x6110` | Cave E north entrance |
| `CAVE_E_S` | `0x6111` | Cave E south entrance |
| `CAVE_D_E` | `0x6112` | Cave D east entrance |
| `CAVE_D_W` | `0x6113` | Cave D west entrance |
| `CAVE_F_E` | `0x6114` | Cave F east entrance |
| `CAVE_F_W` | `0x6115` | Cave F west entrance |
| `CAVE_J_E` | `0x6116` | Cave J east entrance |
| `CAVE_J_W` | `0x6117` | Cave J west entrance |
| `CAVE_I_S` | `0x6118` | Cave I south entrance |
| `CAVE_I_N` | `0x6119` | Cave I north entrance |
| `CAVE_L_S` | `0x611A` | Cave L south entrance |
| `CAVE_L_N` | `0x611B` | Cave L north entrance |
| `CAVE_O_S` | `0x611C` | Cave O south entrance |
| `CAVE_O_N` | `0x611D` | Cave O north entrance |
| `CAVE_M_E` | `0x611E` | Cave M east entrance |
| `CAVE_M_W` | `0x611F` | Cave M west entrance |
| `CAVE_P_E` | `0x6120` | Cave P east entrance |
| `CAVE_P_W` | `0x6121` | Cave P west entrance |
| `CAVE_Q_E` | `0x6122` | Cave Q east entrance |
| `CAVE_Q_W` | `0x6123` | Cave Q west entrance |
| `CAVE_R_S` | `0x6124` | Cave R south entrance |
| `CAVE_R_N` | `0x6125` | Cave R north entrance |
| `CAVE_N_S` | `0x6126` | Cave N south entrance |
| `CAVE_N_N` | `0x6127` | Cave N north entrance |
| `HAMMER_CAVE` | `0x6128` | Hammer item cave |
| `ELEVATOR_CAVE_G_E_BL` | `0x6129` | Elevator cave G - east, bottom-left |
| `ELEVATOR_CAVE_G_W_BR` | `0x612A` | Elevator cave G - west, bottom-right |
| `ELEVATOR_CAVE_G_E_TL` | `0x612B` | Elevator cave G - east, top-left |
| `ELEVATOR_CAVE_G_W_TR` | `0x612C` | Elevator cave G - west, top-right |
| `ELEVATOR_CAVE_H_E_TL` | `0x612D` | Elevator cave H - east, top-left |
| `ELEVATOR_CAVE_H_W_TR` | `0x612E` | Elevator cave H - west, top-right |
| `ELEVATOR_CAVE_H_S_BL` | `0x612F` | Elevator cave H - south, bottom-left |
| `ELEVATOR_CAVE_H_N_BR` | `0x6130` | Elevator cave H - north, bottom-right |
| `MAZE_ISLAND_FORCED_BATTLE_2` | `0x6131` | Maze Island forced battle #2 |
| `MAZE_ISLAND_FORCED_BATTLE_1` | `0x6132` | Maze Island forced battle #1 |
| `MAZE_ISLAND_MAGIC` | `0x6133` | Maze Island magic container |
| `EAST_HYRULE_BRIDGE` | `0x6134` | East Hyrule bridge |
| `CAVE_A` | `0x6136` | Cave A |
| `CAVE_K` | `0x6137` | Cave K |
| `P4` | `0x6140` | Palace 4 |
| `MAZE_ISLAND_CHILD` | `0x6143` | Maze Island child (CHILD item) |
| `DM_MAGIC` | `0x6144` | Death Mountain magic container |
| `MAZE_ISLAND_FORCED_BATTLE_3` | `0x6145` | Maze Island forced battle #3 |
| `MAZE_ISLAND_FORCED_BATTLE_7` | `0x6146` | Maze Island forced battle #7 |
| `MAZE_ISLAND_FORCED_BATTLE_4` | `0x6147` | Maze Island forced battle #4 |
| `MAZE_ISLAND_FORCED_BATTLE_5` | `0x6148` | Maze Island forced battle #5 |
| `MAZE_ISLAND_FORCED_BATTLE_6` | `0x6149` | Maze Island forced battle #6 |

### Death Mountain Map Data

| Constant | Value | Description |
|----------|-------|-------------|
| `DEATH_MOUNTAIN_MAP_VANILLA_OFFSET` | `0x665C` | Vanilla sprite map start |
| `DEATH_MOUNTAIN_MAP_RANDO_OFFSET` | `0x7A00` | Randomized sprite map start |
| `DEATH_MOUNTAIN_MAP_LENGTH` | `0x6942 - 0x665C = 0x2E6` | Size of vanilla map |

### Maze Island Secondary-Table Location Offsets

Maze Island uses the corresponding secondary location-table layout in the
**eastern bank**, not the same PRG bank as Death Mountain. Its table begins at
file offset `0xA10C`, compared with Death Mountain's `0x610C`. Some mapping keys
are shared aliases for equivalent table positions; their presence in the
mapping object does not mean each record is an active location on both maps.

| Location Key | DM Offset | Maze Island Offset |
|-------------|-----------|-------------------|
| `CAVE_B_W` | `0x610C` | `0xA10C` |
| `CAVE_B_E` | `0x610D` | `0xA10D` |
| `HAMMER_CAVE` | `0x6128` | `0xA128` |
| `P4` | `0x6140` | `0xA140` |
| `MAZE_ISLAND_CHILD` | `0x6143` | `0xA143` |
| `DM_MAGIC` | `0x6144` | `0xA144` |
| *(all others follow the same `+0x4000` pattern)* | | |

### Maze Island Map Data

| Constant | Value | Description |
|----------|-------|-------------|
| `MAZE_ISLAND_MAP_VANILLA_OFFSET` | `0xA65C` | Vanilla sprite map start |
| `MAZE_ISLAND_MAP_RANDO_OFFSET` | `0xBA00` | Randomized sprite map start |
| `MAZE_ISLAND_MAP_LENGTH` | `0xA942 - 0xA65C = 0x2E6` | Size of vanilla map |

---

## 9. ROM File Offsets — East Hyrule / Maze Island Locations

### East Hyrule Location Offsets

| Location Key | Base File Offset | Description |
|-------------|-----------------|-------------|
| `FIRE_TOWN_FOREST_500P_BAG` | `0x862F` | 500P bag in forest near Fire Town |
| `P6_500P_BAG` | `0x8630` | 500P bag near Palace 6 |
| `WILSON_FENCE_1–4` | `0x8631–0x8634` | Wilson fence passthrough locations |
| `THUNDER_TOWN_N_BRIDGE` | `0x8635` | Thunder Town north bridge |
| `THUNDER_TOWN_E_BRIDGE` | `0x8636` | Thunder Town east bridge |
| `REFLECT_TOWN_CLIFF_1` | `0x8637` | Reflect Town cliff location 1 |
| `REFLECT_TOWN_CLIFF_2` | `0x8638` | Reflect Town cliff location 2 |
| `P5_HEART` | `0x8639` | Heart container at Palace 5 |
| `FIRE_TOWN_CAVE_EXIT` | `0x863A` | Fire Town cave exit |
| `FIRE_TOWN_CAVE_ENTRANCE` | `0x863B` | Fire Town cave entrance |
| `FIRE_TOWN_CAVE_500P_BAG` | `0x863C` | 500P bag inside Fire Town cave |
| `THUNDER_TOWN_CAVE_500P_BAG` | `0x863D` | 500P bag inside Thunder Town cave |
| `SPELL_TOWN_CAVE_ENTRANCE` | `0x863E` | Spell Town cave entrance |
| `SPELL_TOWN_CAVE_EXIT` | `0x863F` | Spell Town cave exit |
| `DEATH_VALLEY_CAVE_1_EXIT` | `0x8640` | Death Valley cave 1 exit |
| `DEATH_VALLEY_CAVE_1_ENTRANCE` | `0x8641` | Death Valley cave 1 entrance |
| `DEATH_VALLEY_CAVE_2_EXIT` | `0x8642` | Death Valley cave 2 exit |
| `DEATH_VALLEY_CAVE_2_ENTRANCE` | `0x8643` | Death Valley cave 2 entrance |
| `THUNDER_TOWN_SWAMP_LIFE` | `0x8644` | Extra life in Thunder Town swamp |
| `DEATH_VALLEY_BATTLE_EX` | `0x8645` | Death Valley extra life battle |
| `P5_500P_BAG` | `0x8646` | 500P bag at Palace 5 |
| `FIRE_TOWN_RED_JAR` | `0x8647` | Red jar at Fire Town |
| `DAZZLE_LIFE` | `0x8648` | Extra life at Dazzle's area |
| `P6_HEART` | `0x8649` | Heart container at Palace 6 |
| `FIRE_TOWN_FAIRY` | `0x864A` | Fairy at Fire Town |
| `DEATH_VALLEY_500P_BAG` | `0x864B` | 500P bag in Death Valley |
| `DEATH_VALLEY_RED_JAR` | `0x864C` | Red jar in Death Valley |
| `DEATH_VALLEY_BATTLE_3` | `0x864D` | Death Valley battle #3 |
| `DEATH_VALLEY_BATTLE_2` | `0x864E` | Death Valley battle #2 |
| `DEATH_VALLEY_BATTLE_1` | `0x864F` | Death Valley battle #1 |
| `MAZE_ISLAND_BRIDGE` | `0x8657` | Bridge to Maze Island |
| `RAFT_DOCK_E` | `0x8658` | Eastern raft dock |
| `FIRE_TOWN` | `0x865C` | Fire Town (Fire spell) |
| `REFLECT_TOWN` | `0x865E` | Reflect Town (Reflect spell) |
| `SPELL_TOWN` | `0x8660` | Spell Town (Spell spell; external exit) |
| `THUNDER_TOWN` | `0x8662` | Thunder Town (Thunder spell) |
| `P5` | `0x8663` | Palace 5 |
| `P6` | `0x8664` | Palace 6 (external exit) |
| `GP` | `0x8665` | Grand Palace |

### East Hyrule Map Data

| Constant | Value | Description |
|----------|-------|-------------|
| `EAST_HYRULE_MAP_VANILLA_OFFSET` | `0x9056` | Vanilla sprite map start |
| `EAST_HYRULE_MAP_RANDO_OFFSET` | `0xB480` | Randomized sprite map start |
| `EAST_HYRULE_MAP_LENGTH` | `0x936F - 0x9056 = 0x319` | Size of vanilla map |

---

## 10. Overworld Sprite Map Layout

Overworld maps in Zelda 2 use **run-length encoding (RLE)**. Each byte encodes one run:

```
Upper nibble (bits 7–4): run length - 1  (so 0x0 = 1 cell, 0xF = 16 cells)
Lower nibble (bits 3–0): terrain type (see Section 5)
```

Maps are stored left-to-right, top-to-bottom. Each row is 64 tiles wide. The map is 90 tiles tall (but clipped to `y >= 30` for the playable area).

### Reading the Map

```javascript
// Each entry: { length: N, type: T }
// length = upper nibble (raw) — actual cells = length + 1
// type   = lower nibble

// To render: expand each RLE entry into individual cells
```

### Map Boundaries for Randomizer

Locations are placed within the visible overworld region. The randomizer constrains placement to `y >= 30` and restricts areas near edges.

### Extended Map Sizes

The randomizer extends map storage capacity using a code injection hack (see Section 21). Extended areas:

```javascript
EXTENDED_MAP_LENGTH = 0x7f80 - 0x7a00   // 0x580 bytes per extended continent
```

---

## 11. Side-View Level Data

Side-view (interior) levels share a common header structure across all level types (overworld, town, palace).

### Level Header (4 bytes)

| Field | Offset | Bits | Description |
|-------|--------|------|-------------|
| `sizeOfLevel` | +0x00 | `11111111` | Size of level data in bytes |
| `objectSet` | +0x01 | `10000000` | Which object set to use |
| `widthOfLevelInScreens` | +0x01 | `01100000` | Width (0=1 screen, 1=2 screens, 2=3 screens) |
| `reserved1` | +0x01 | `00010000` | — |
| `grass` | +0x01 | `00001000` | Enable grass decoration |
| `bushes` | +0x01 | `00000100` | Enable bush decoration |
| `reserved2` | +0x01 | `00000011` | — |
| `noCeiling` | +0x02 | `10000000` | No ceiling (open top) |
| `groundTiles` | +0x02 | `01110000` | Ground tile style |
| `initialFloorPosition` | +0x02 | `00001111` | Starting floor Y position |
| `spritePalette` | +0x03 | `11000000` | Sprite palette index |
| `backgroundPalette` | +0x03 | `00111000` | Background palette index |
| `backMap` | +0x03 | `00000111` | Background map index |

### Level Objects (2 bytes each)

Standard object:
```
Byte 0:
  Bits 7–4: yPosition  (row in current screen)
  Bits 3–0: advanceCursor (horizontal advance)
Byte 1:
  Bits 7–0: objectNumber
```

Extended object (starts with opcode `0x3B`, then 3 bytes):
```
Byte 0: 0x3B (marker)
Byte 1: yPosition (high) / advanceCursor (low)
Byte 2: objectNumber
Byte 3: collectableObjectNumber  ← what item to collect here
```

### Level Exit Record (per level, 4 bytes)

Each level has 4 directional exits (left, down, up, right). Each exit is 1 byte:

```
Bits 7–2: mapNumber (where you go)
Bits 1–0: xCoord (where you appear on destination)
```

Level exit data begins at:
- Bank 1: `toFileAddr(0x871B, 1)` 
- Bank 2: `toFileAddr(0x871B, 2)`
- ... (replicated for banks 1–5)
- Second half starts at `toFileAddr(0xA1F8, bank)`

Each block = 63 levels × 4 bytes = 252 bytes per bank half.

---

## 12. Enemy Data Format

Enemy data is stored in a pointer-based structure, with one enemy list per level.

### Enemy Header (1 byte per list)

```
sizeOfEnemy: 11111111  — Number of bytes in this enemy list
```

### Enemy Record (2 bytes each)

```
Byte 0:
  Bits 3–0: xLower    — Lower 4 bits of X coordinate (in tiles)
  Bits 7–4: y         — Spawn-state bit plus a 3-bit height-table index

Byte 1:
  Bits 7–6: xUpper    — Upper 2 bits of X coordinate
  Bits 5–0: enemyNumber — Enemy type (0–63, interpretation depends on enemy set)
```

**Full X coordinate** = `(xUpper << 4) | xLower`

Enemy Y is not a uniform row coordinate. The runtime lookup at bank 7 CPU
`$D5FB` (`ENEMY_SPAWN_Y`) maps the low three bits to pixel height; the high
spawn-state bit is preserved during randomization.

Enemy pointer tables:
- `ENEMY_POINTER_OFFSET1 = 0x85A1` (per-bank)
- `ENEMY_POINTER_OFFSET2 = 0xA07E` (per-bank)

### Current enemy randomization

[`Z2Enemies.js`](../src/lib/zelda2/Z2Enemies.js) validates enemy pointers against
the `$7000–$73FF` enemy RAM buffer. Overworld encounter rooms have a weak list
at the room pointer and a strong list immediately afterward (`pointer + size`).
Both lists are parsed/randomized. Shared records are written once so overlapping
lists agree. The unused pointer for parsed set 2, room 21 is reported and skipped
instead of reading unrelated ROM bytes as enemies.

Candidates preserve spawn state and placement class. Terrain validation in
[`Z2EnemyTerrain.js`](../src/lib/zelda2/Z2EnemyTerrain.js) checks every room
sharing a record: replacements must fit the rendered collision grid at a valid
spawn height. Protected objects, towns, bosses and known unsafe enemy IDs are
not shuffled arbitrarily. This prevents known invalid placements but does not
simulate an enemy's entire movement or combat behavior.

---

## 13. Item Reference

Items are stored as single bytes in the ROM at known offsets. The item byte encodes which item will spawn when Link enters that room.

### Item ID Map

| ID | Constant | Name |
|----|----------|------|
| `0x0` | `CANDLE` | Candle |
| `0x1` | `HANDY_GLOVE` | Handy Glove (breaks blocks) |
| `0x2` | `RAFT` | Raft |
| `0x3` | `BOOTS` | Boots (walk on water) |
| `0x4` | `RECORDER` | Recorder (flute) |
| `0x5` | `CROSS` | Cross |
| `0x6` | `HAMMER` | Hammer (breaks rocks) |
| `0x7` | `MAGIC_KEY` | Magic Key |
| `0x8` | `KEY` | Key |
| `0x9` | *(empty)* | No item |
| `0xA` | `50PB` | 50 Point Bag |
| `0xB` | `100PB` | 100 Point Bag |
| `0xC` | `200PB` | 200 Point Bag |
| `0xD` | `500PB` | 500 Point Bag |
| `0xE` | `MAGIC_CONTAINER` | Magic Container |
| `0xF` | `HEART_CONTAINER` | Heart Container |
| `0x10` | `BLUE_JAR` | Blue Magic Jar |
| `0x11` | `RED_JAR` | Red Magic Jar |
| `0x12` | `1UP` | 1-Up (extra life) |
| `0x13` | `CHILD` | Child (quest item) |
| `0x14` | `TROPHY` | Trophy (quest item) |
| `0x15` | `MEDICINE` | Medicine (quest item) |

### Quest Items / Spell Prerequisites

| Item | Required For | Given At |
|------|-------------|----------|
| `TROPHY` | SHIELD spell | TROPHY_CAVE → SHIELD_TOWN |
| `MEDICINE` | LIFE spell | MEDICINE_CAVE → LIFE_TOWN |
| `CHILD` | FAIRY spell | MAZE_ISLAND_CHILD → FAIRY_TOWN |
| `BAGU_SAUCE` | River man crossing | BAGUS_CABIN → River Man |

---

## 14. Spell / Ability Reference

### Spells

Spells are learned from NPCs in towns. The randomizer tracks spells as requirements for accessing certain areas.

| Spell | Town | Prerequisite Item |
|-------|------|------------------|
| `SHIELD` | Shield Town | TROPHY |
| `JUMP` | Jump Town | — |
| `LIFE` | Life Town | MEDICINE |
| `FAIRY` | Fairy Town | CHILD |
| `FIRE` | Fire Town | — |
| `REFLECT` | Reflect Town | — |
| `SPELL` | Spell Town | — |
| `THUNDER` | Thunder Town | — |

### Abilities (Techniques)

Abilities are combat moves, not spells.

| Ability | Where Obtained |
|---------|---------------|
| `DOWNSTAB` | Learned in-game (via NPC) |
| `UPSTAB` | Learned in-game (via NPC) |

### The "Remedy" System

The randomizer uses the concept of **remedies** — items or spells that unlock blocked paths. The full remedy list includes:

```
SHIELD, JUMP, LIFE, FAIRY, FIRE, REFLECT, SPELL, THUNDER,
DOWNSTAB, UPSTAB,
CANDLE, HANDY_GLOVE, RAFT, HAMMER, BOOTS, RECORDER, MAGIC_KEY, CROSS,
BAGU_SAUCE,
HEART_CONTAINER (×4),
50PB, 100PB, 200PB, 500PB (×6),
1UP (×4)
```

---

## 15. Enemy Type Reference

Enemy types differ by the enemy set of the level (stored in the level header's `objectSet` bit). There are 4 enemy sets used in the game. Each set redefines what enemy number `0x00`–`0xFF` means.

### Enemy Sets 0 & 1 (West Hyrule / towns)

| ID | Name | Height |
|----|------|--------|
| `0x00` | Fairy | 1 |
| `0x01` | Red Jar | 1 |
| `0x02` | Locked Door | 2 |
| `0x03` | Myu | 1 |
| `0x04` | Bot (blue) | 1 |
| `0x05` | Bit (red) | 1 |
| `0x06` | Moa | 1 |
| `0x07` | Ache | 0 |
| `0x0A` | Acheman | 0 |
| `0x0B` | Bubble generator | 0 |
| `0x0C` | Rock Generator | 0 |
| `0x0D` | Red Deeler | 0 |
| `0x0E` | Blue Deeler | 0 |
| `0x0F` | Bago Bago Generator | 0 |
| `0x10` | Bago Bago | 1 |
| `0x11` | Red Octoroc (Jumping Only) | 1 |
| `0x12` | Red Octorock (Moving+Jumping) | 1 |
| `0x13` | Elevator | 2 |
| `0x14` | Orange Moblin | 2 |
| `0x15` | Red Moblin | 2 |
| `0x16` | Blue Moblin | 2 |
| `0x17` | Orange Diara | 2 |
| `0x18` | Red Diara | 2 |
| `0x19` | Orange Goryia | 2 |
| `0x1A` | Red Goryia | 2 |
| `0x1B` | Blue Goryia | 2 |
| `0x1C` | Lowder | 1 |
| `0x1D` | Moby generator | 1 |
| `0x1E` | Moby | 1 |
| `0x1F` | Megmet | 1 |
| `0x20` | Geldarm | 3 |
| `0x21` | Dumb Moblin Generator | 0 |
| `0x22` | Dumb Moblin | 2 |

### Enemy Set 2 (East Hyrule)

Replaces the Moblin/Goryia family with tougher desert/eastern enemies:

| ID | Name | Height |
|----|------|--------|
| `0x14` | Tektite | 2 |
| `0x15` | Eye | 1 |
| `0x16` | Leever | 1 |
| `0x17` | Boon | 1 |
| `0x18` | Basilisk | 1 |
| `0x19` | Scorpion | 1 |
| `0x1A` | Red Lizalfos | 2 |
| `0x1B` | Orange Lizalfos | 2 |
| `0x1C` | Blue Lizalfos | 2 |
| `0x1D` | Boulder Tossing Lizalfos | 2 |

*(IDs 0x00–0x12 remain the same as sets 0/1)*

---

## 16. In-Game Text Encoding

Zelda 2 uses a custom character encoding for its in-game text (NPC dialogue, signs). The randomizer can read and write this text.

### Text Storage

| Constant | Value | Description |
|----------|-------|-------------|
| `TEXT_DATA_OFFSET` | `0xE390` | Start of text section in ROM |
| `TEXT_DATA_LENGTH` | `0xEFCC - 0xE390 = 0xC3C` | Total text data size |

### Character Map (Z2 byte → ASCII)

```
0x32 → '*'
0x34 → '?'
0x36 → '!'
0x9C → ','
0xCE → '/'
0xCF → '.'
0xD0–0xD9 → '0'–'9'
0xDA–0xF3 → 'A'–'Z'
0xF4, 0xF5 → ' ' (space)
0xF7 → 'l'
0xF8 → 't' (dagger symbol in-game)
0xF9 → 'm'
0xFC → 'x'
0xFD, 0xFE → '\n' (newline)
0xFF → '\0' (string terminator)
```

Text strings are terminated with `0xFF`. Each string has a fixed size; shorter replacements must be padded or truncated to fit.

---

## 17. Continent Exit (Cross-Continent Travel) Addresses

These are ROM file offsets for vanilla raft/bridge coordinate constants. The
randomizer updates them when moving endpoints with vanilla continent connections.

| Location | X file offset | Y file offset |
|----------|----------------|----------------|
| `RAFT_DOCK_W` | `0x538` | `0x53A` |
| `RAFT_DOCK_E` | `0x539` | `0x53B` |
| `MAZE_ISLAND_BRIDGE` | `0x565` | `0x567` |
| `EAST_HYRULE_BRIDGE` | `0x564` | `0x566` |

Shuffled continent connections and test hubs instead use matching reserved
location slots on the destination continent: 40 for the bridge, 41 for the raft,
and 42/43 for the two caves. `Z2ContinentConnections.js` writes their destination
bits and coordinates, hides unused slots, and patches destination bank/table
selection and transport detection. The old coordinate constants do not drive
those shuffled routes.

---

## 18. Palace Palette Locations

Palace color palettes are stored at fixed ROM file offsets. These are used when randomizing which palaces contain quest items (TROPHY, MEDICINE, CHILD) and need sprite data transplanted.

| Palace | File Offset |
|--------|------------|
| P1 | `0x29AD0` |
| P2 | `0x2BAD0` |
| P3 | `0x33AD0` |
| P4 | `0x35AD0` |
| P5 | `0x37AD0` |
| P6 | `0x39AD0` |

### Sprite Data for Quest Items

The randomizer captures original sprite data from the vanilla ROM and injects it into wherever a quest item needs to appear. If a palace receives `CHILD`, `TROPHY`, or `MEDICINE`, the sprite tile data is copied to the palace's palette area and specific sprite pointer bytes are patched.

| Item | Sprite Capture Source | Sprite Pointer Address |
|------|----------------------|----------------------|
| `MEDICINE` | `0x23310` (32 bytes) | `0x1eeb9` |
| `TROPHY` | `0x232F0` (32 bytes) | `0x1eeb7` |
| `CHILD` | `0x25310` (32 bytes) | `0x1eeb5` |

Heart container sprite for Palace 1 is the canonical reference; it is replicated to all 7 palaces:
```
Source: 0x27810 (64 bytes)
Destinations: 0x29810, 0x2B810, 0x2D810, 0x33810, 0x35810, 0x37810, 0x39810
```

---

## 19. Item ROM Locations (Pickup Bytes)

These are the exact ROM file offsets where the item pickup byte is stored for each location. Writing a new item ID (see Section 13) to this address changes what item the player collects there.

| Location | File Offset(s) | Notes |
|----------|---------------|-------|
| `MEDICINE_CAVE` | `0x5069` | |
| `HEART_CLIFF` | `0x4DD7` | |
| `P3` | `0x1252D` | |
| `EX_LIFE_SWAMP_1` | `0x4E57` | |
| `EX_LIFE_BEACH` | `0x4FD3` | |
| `TROPHY_CAVE` | `0x4DEA` | |
| `MAGIC_CAVE` | `0x502A` | Magic container |
| `FOREST_50P` | `0x4E1B` | |
| `CAVE_200P` | `0x4FE2` | |
| `P2` | `0x10E9A` | |
| `HEART_CAVE` | `0x4FF5` | |
| `P1` | `0x10E91` | |
| `FOREST_100P` | `0x4E3A` | |
| `FIRE_TOWN_FOREST_500P_BAG` | `0x8DBE` | |
| `DEATH_VALLEY_500P_BAG` | `0x9039` | |
| `DAZZLE_LIFE` | `0x8F93` | |
| `SPELL_TOWN` | `0xDB8C`, `0xDB95` | Two item slots |
| `P6_500P_BAG` | `0x8E2D` | |
| `P5` | `0x10EA3` | |
| `FIRE_TOWN_CAVE_500P_BAG` | `0x8ECC` | |
| `THUNDER_TOWN_CAVE_500P_BAG` | `0x8FB3` | |
| `P5_HEART` | `0x8FAA` | |
| `THUNDER_TOWN_SWAMP_LIFE` | `0x8E02` | |
| `P6` | `0x12774` | |
| `DM_MAGIC` | `0x65C3` | |
| `HAMMER_CAVE` | `0x6512` | |
| `P4` | `0x12538` | |
| `MAZE_ISLAND_MAGIC` | `0xA5A8` | |
| `MAZE_ISLAND_CHILD` | `0xA58B` | |
| `P6_HEART` | `0x9011` | |
| `P5_500P_BAG` | `0x8DDD` | |

---

## 20. Key ROM Patches Applied by the Randomizer

The `ROM.patchRom()` method applies the following patches to every randomized seed, in addition to placing items and locations:

### Quality-of-Life Patches

| Address | Value | Effect |
|---------|-------|--------|
| `0x1074A` | `0xFC` | Fix palace connections (hacky) |
| `0x1477D` | `0xFC` | Fix palace connections (hacky) |
| `0x8660` | `0x51` | Fix New Kasuto (Spell Town) |
| `0x924D` | `0x00` | Fix New Kasuto |
| `0x8664` | `0xE6` | Fix Palace 6 |
| `0x8645` | `0x00` | Fix extra battle scene |
| `0x1E54C` | `0x00` | Disable hold-over-head animation |
| `0xF75E` | `0x00` | Make text fast |
| `0xF625` | `0x00` | Make text fast |
| `0xF667` | `0x00` | Make text fast |
| `0xF539` | `0xC9` | Disable magic requirements |
| `0xF53A` | `0x00` | Disable magic requirements |

### Palace Stone Patch (NOP slides at 3 locations)

```
0x87B3: EA EA EA   (3× NOP)
0x47BA: EA EA EA
0x1E02E: EA EA EA
```
Prevents palaces from turning to stone after completion (which blocks re-entry).

### Controller Reset Combo Patch

```
0x21B0: F7       Adjust controller read byte
0x21B2: 28       
0x21EE: F7
0x21F0: 28
```
Moves the soft-reset combo (Up+A) to controller 1.

### Disable Flashing Patch

```
0x2A01: 12    
0x2A02: 12
0x2A03: 12
0x1C9FA: 16
0x1C9FC: 16
```
Eliminates screen flashing for accessibility reasons.

### ROM Signature

After patching, the randomizer writes the signature `TKOS\0` to offset `0x15384` (the credits area) to mark the ROM as randomized.

---

## 21. Map Extension Hack

The vanilla Zelda 2 ROM's overworld maps are stored in a limited ROM area. The randomizer implements a map extension technique (credited as being derived from cfrantz's work) that:

1. Injects a generalized memory copy loop at `0x1CDA8`
2. At map load time, copies the overworld map from expanded ROM storage (`0x7480` / `0x7A00` / `0xB480` / `0xBA00`) into RAM at `0x7A00`
3. Modifies map pointers (`0x4518`, `0x451A`, `0x8518`, `0x851A`) to point to the expanded ROM areas

### Expanded Storage Addresses

| Continent | Compressed map file offset | CPU pointer bytes (low, high) |
|-----------|------------------------|--------------------|
| West Hyrule | `0x7480` | `0x70 0xB4` |
| Death Mountain | `0x7A00` | `0xF0 0xB9` |
| East Hyrule | `0xB480` | `0x70 0xB4` |
| Maze Island | `0xBA00` | `0xF0 0xB9` |

The file offsets are not RAM addresses. All four compressed maps are copied into
CPU RAM `$7A00` using the destination's selected PRG bank. The loader at file
offset `0x1CDD6` selects the pointer pair with `(region & 1) << 1`:
West/East use the primary map pointer, Death Mountain/Maze use the secondary.
The old three-entry lookup at CPU `$CD27` cannot safely be indexed with region 3;
doing so read a bogus Maze Island pointer and produced bands of unrelated tiles.
The native-copy regression test now checks all `0x580` bytes for every continent.

### Map Compression Format

Randomized maps are re-compressed into RLE format before writing:

```javascript
compressMap(mapBlocks, continent, graphData)
// Each block: { type: terrainType, length: runLength - 1 }
// Written as: (length << 4) | type  (1 byte per run)
```

---

## 22. Randomization Algorithm

The location/item randomizer uses a **graph-based, forward-placement algorithm**.
It places remedies in reachable locations rather than shuffling blindly and
hoping they are accessible. This is not an unconditional guarantee: terrain,
spell orders or placement constraints can exhaust a generation attempt.
The web orchestrator retries bounded attempts and runs a separate progression
simulation. Palace layout searches also retry candidates; they are not part of
the older "one-pass" characterization.

### Current web generation pipeline

1. Retain the clean input ROM; start or reuse its background palace analysis.
2. Derive palace requirements, optionally after shuffling keys and rooms
   (Sections 29–31). These requirements describe the layout that will be written.
3. For each world attempt, derive a terrain seed and optional spell order.
   If connections are shuffled, rewrite connector metadata and the spatial
   template's endpoint inventory before generating the maps.
4. Generate the terrain/template or use vanilla maps. For legacy styles,
   generate West/East with `TerrainGenerator` and special continents with
   `generateSpecialAreas`.
5. Run the existing node, cave, town and progression-item placement logic with
   derived palace requirements and the selected starting inventory.
6. For shuffled connections, require successful progression simulation inside
   the retry loop, then decorate the chosen transport landings.
7. Paint cosmetic location terrain, optionally randomize enemies, and patch a
   fresh ROM copy: locations, palace layout, connector records, maps, enemies,
   spells and starting loadout.
8. Reparse for previews and display the progression result. A failed
   completability check is not proof of a playable seed and is shown as such.

`src/routes/Home.jsx` coordinates this pipeline. The six phases below describe
the underlying placement model, not the complete modern orchestration.

### Overview: The 6 Phases (RP1–RP6)

```
RP1: Terrain Generation
RP2: Template Generation (terrain → node graph)
RP3: North Castle Placement
RP4: Isolation Zone Connection
RP5: Item/Location Placement (with accessibility validation)
RP6: Remaining Content Placement
```

### Phase 1 (RP1): Terrain Generation

- Either use **vanilla** terrain or generate terrain with the organic system
  (legacy cellular/island styles remain available; see Section 23).
- Output: a 2D grid of terrain type values for each of the 4 continents

### Phase 2 (RP2): Template Generation

- Convert the terrain grid into a **node graph**
- Each game location becomes a node with:
  - Position (x, y)
  - Terrain context
  - Isolation group membership
  - Connection list and requirements
- Output: a graph of nodes (in vanilla mode, this is the pre-defined `z2-vanilla.template.js`)

### Phase 3 (RP3): North Castle Placement

North Castle (the starting point) must be placed in a location that is:
- Not inside a cave that requires an item to enter
- Not in an isolation zone with only one node (would softlock on items required to exit)
- Not completely surrounded by impassable terrain

```javascript
// Ensure North Castle is in a "winnable" isolation zone
let winnableLocations = isolationZones.filter(zone => zone.nodes.length > 1);
this.northCastleNode = this.chooseRandomNode(winnableLocations);
```

### Phase 4 (RP4): Isolation Zone Connection

**Isolation zones** are regions of the overworld separated by terrain barriers (mountains, water). Nodes within a zone can freely traverse to each other. Between zones, a **passthrough** or **cross-continent** connection is required.

The algorithm ensures every isolation zone is connected to at least one other zone:

```javascript
while (localPassThroughAreas.length > 0) {
    let entranceIndex = this.chooseRandomNode(connectedIsolationAreas);
    let entrance = this.chooseRandomNode(localPassThroughAreas);
    // Place an entrance/exit pair linking those two zones
}
```

Cave nodes are preferred for cave-type connections; the algorithm attempts to match location type to node type.

### Phase 5 (RP5): Item & Location Placement

This is the core of the algorithm. It operates in a loop:

```
LOOP:
  1. Traverse the graph from North Castle; collect all accessible nodes
  2. Find all "blocked connections" (edges whose requirements aren't met)
  3. For each blocked connection, identify its "remedy" (the item/spell that unlocks it)
  4. Filter to "placeable" remedies — ones whose prerequisites are already satisfied
  5. Randomly pick one placeable remedy
  6. Place the remedy's location within the currently accessible area
  7. If the remedy is a spell, also place the town (and any prerequisite items for that town)
  8. Recalculate accessible nodes
  9. Recalculate which palaces are completable
  REPEAT until all 7 palaces are accessible and completable
```

#### 5.1 Accessibility Tracking

```javascript
getAccessibleNodes(nodeName, items, spells, abilities, visitedNodes)
```

Recursively traverses the graph from a starting node, respecting `connectionRequirements`. Returns every node reachable given the current inventory.

#### 5.2 Spell Town Placement

When placing a spell:
1. Identify the town that teaches the spell
2. If the town has item prerequisites (e.g., LIFE town needs MEDICINE), place those items first in accessible locations
3. Place the town itself within an accessible node on the correct continent

#### 5.3 Completability Check

```javascript
getCompletablePalaces(accessibleNodes, items, spells, abilities)
```

A palace is "completable" if:
- The palace node is in `accessibleNodes`
- The player has all `completionRequirements` for that palace

The loop continues until `completablePalaces.length >= 7`.

### Phase 6 (RP6): Remaining Content

After all critical items are placed (those whose absence would break the game), remaining nodes and items are placed randomly within accessible locations:
- Heart containers
- Point bags (50P, 100P, 200P, 500P)
- Extra lives (1UP)
- Any remaining caves or towns not yet assigned

### Deterministic Seeding

```javascript
this.randomNumberGenerator = randomSeed(seed);

chooseRandomNode = (nodes) => {
    let r = Math.trunc(this.randomNumberGenerator() * nodes.length);
    return nodes[r];
};
```

With the same clean ROM, effective flags and randomizer implementation, the same
seed reproduces the same result. Generation uses seeded streams; changing flags
or the implementation can change the ROM. `Math.random()` is used to choose a
new seed and to pick Full randomization/Chaos preset settings, not to make
unrecorded decisions inside seeded generation. Share the flags as well as the seed.

### Error Conditions

If the algorithm cannot place all required nodes, it throws:
```
Error: "Unable to place all nodes"
Error: "All palaces aren't completeable"
```

Home retries with terrain seed
`(seed + attempt * 0x9E3779B1) >>> 0`: up to five attempts for ordinary generated
worlds, or ten when spell orders or continent connections are shuffled.
Spell shuffle also uses the attempt index. Shuffled-connection progression
failures participate in these retries. Exhaustion is reported as an error;
changing the seed/options is then appropriate.

---

## 23. Terrain Generation System

The default generated-map implementation is
[`OverworldGenerator.js`](../src/lib/rando/OverworldGenerator.js).
It creates terrain and a matching spatial graph together. The old
[`TerrainGenerator.js`](../src/lib/rando/TerrainGenerator.js) remains available
as **Legacy Cellular** and **Legacy Islands** for West/East Hyrule.
Vanilla overworld mode keeps the predefined maps.

### Map size and generation choices

Generated organic maps are 64 columns by 75 rows. Array row 0 is overworld Y=30,
so a node at `(x,y)` occupies `(y - 30) * 64 + x`. Each continent has a maximum
compressed storage budget of `0x580` bytes/runs (1,408).

| World style | Main shaping behavior |
|-------------|-----------------------|
| Continent | A large, irregular landmass |
| Islands | Several separated landmasses |
| Canyon | Valleys and mountain walls |
| Lakes | More inland water and crossings |
| Mountainous | Dense hills and mountain ranges |
| Caldera | A ring-shaped landmass around an interior basin |

Climate is independent of style: **Classic**, **Lush / Wetlands**, **Arid**,
**Highlands**, **Swampland**, or **Chaos**. It controls terrain weights, water
and mountain density, patch counts and beaches. Chaos includes lava biomes.
Climate is hidden for legacy styles; their special continents use Classic.

### Organic main-continent pipeline

`generateOverworld` builds West and East with `generateContinentMap`:

1. **Shape land.** Seeded, multi-octave value noise and domain-warped outlines
   produce irregular coasts. Apply the chosen style's islands, lakes, hills or
   basin features; remove small unusable land fragments.
2. **Partition regions.** Choose spatial regions and their adjacency. Select
   open boundaries, rivers, ridges and crossings within the continent's cave
   connection budget.
3. **Draw gates.** Bridges are walkable. Shallows need `BOOTS`; boulders need
   `HAMMER`. Hard separations remain for the existing passage-cave linker.
4. **Paint biomes.** A warped Voronoi field supplies broad biome regions,
   with smaller patches and coastal beaches. Ridged mountain ranges contribute
   to non-Canyon styles. Cosmetic smoothing removes isolated specks and reduces
   RLE cost without changing which movement blockers exist.
5. **Measure actual connectivity.** Flood-fill the finished walkable tiles;
   derive item-gated links from touching shallows/boulder clusters. Do not assume
   that the intended geometric partition survived rasterization.
6. **Repair excess fragmentation.** Remove tiny areas and, where possible,
   carve short crossings until there are enough cave pairs to connect the map.
   Main-continent hard-group limits are six in West and five in East.
7. **Place nodes.** Supply the exact number of sites required by the source
   template, with space for caves, coast sites and multiple locations per
   usable group. Add short roads where the storage budget permits.
8. **Build the template.** Translate measured areas into node connections and
   boolean gate requirements, then let `Z2Randomizer` assign game locations and
   progression items to those sites.

The template's location inventory comes from `sourceTemplate`, normally the
vanilla template. Shuffled continent connections change that inventory first,
so generated continents allocate sites for their actual endpoints, not just
their vanilla endpoints.

### Areas, hard groups and flood fill

`deriveConnectivity` distinguishes two levels:

- An **area** is reachable on ordinary walkable terrain without gate items.
- A **group** combines areas joined through item-gated terrain. A shallow-water
  cluster adds `BOOTS`; a boulder cluster adds `HAMMER`; a mixed cluster requires
  both. Union-find groups these areas for the cave-linking budget.

Path alternatives are reduced to requirement sets, so an edge can describe
`BOOTS | HAMMER` or `BOOTS & HAMMER`, not merely a boolean "connected".
Passage caves then join hard groups that terrain alone cannot join.
Flood fill remains central: it validates tile-level connectivity and supplies
the graph used by progression logic.

### RLE budget and post-placement decoration

Runs contain at most 16 identical tiles and never cross a row boundary.
Before accepting a generated map, the generator reserves two possible extra
runs per location plus a margin of 24 runs. It can remove optional roads if
needed. Each main continent gets up to 12 internal generation candidates;
special continents have their own bounded generation loop.

After location placement, `decorateLocationTerrain` paints small patches around
forest, swamp, desert, cemetery and lava locations in West/East. It only
exchanges walkable cosmetic terrain, preserving connectivity; a decoration
that would exceed the map budget is not used. Location tiles are painted when
writing the ROM. Shuffled docks/bridges separately get a validated adjacent
water landing without creating a new walkable route between isolated zones.

### Generated Death Mountain

`generateSpecialAreas` uses a separate stream seeded with
`(seed ^ 0x0D3A2E) >>> 0`. Its random draws do not perturb West/East generation.
The web UI always calls special-area generation for randomized overworlds;
the lower-level organic API retains `specialAreas: false` for diagnostics.

Death Mountain is a noisy mountain mass surrounded by sea. For the default
template, it preserves the vanilla inventory of 40 nodes across 17 zones.
The generator reserves zone seeds, carves winding valleys, and keeps at least
two mountain tiles between their floors. Climate selects valley-floor terrain.
Cave sites are wall tiles with exactly one walkable neighbor, spread apart so
entrances remain distinct. The resulting isolated valleys are connected by the
randomizer's cave pairing, not by an accidental walkable gap.

Zone capacities are derived from the source template. When connector inventory
changes, the generator adapts rather than hard-coding the vanilla total.

### Generated Maze Island

Maze Island uses a recursive-backtracker road maze with extra openings
("braiding"), surrounded by a noisy mountain border. Locations favor dead ends
and are spread away from the coastal entrance. With vanilla connections, the
bridge occupies the outermost land tile and extends toward the sea from a
seed-selected side. The default inventory is 11 nodes.

With shuffled connections, the template can request different transport types.
The generic connector-site pass supplies appropriate adjacent-water landings
for active bridge/raft endpoints. Maze Island may have an onward exit as well
as an arrival exit; that is supported by the routing and corrected map loader.

### Legacy cellular automata

The following details describe the retained legacy generator, not the organic
default. In the web UI it supplies West/East only; the same new special-area
generator supplies Death Mountain and Maze Island alongside it.

### Terrain Type Constants (for cellular automata)

```javascript
DESERT   = 0x4
GRASS    = 0x5   // Base terrain; seeds are placed into grass
FOREST   = 0x6
SWAMP    = 0x7
CEMETARY = 0x8
MOUNTAIN = 0xB
WATER    = 0xD   (DEEP_WATER = 0xC)
```

### Generation Parameters

```javascript
DESERT_RATE   = 0.20   // Initial seeding probability
GRASS_RATE    = 0.45   // Used for mountains (high coverage)
FOREST_RATE   = 0.20
SWAMP_RATE    = 0.25
CEMETARY_RATE = 0.25
WATER_RATE    = 0.20
```

### Layer Order (matters — later layers avoid earlier ones)

```javascript
// 1. Mountains (using GRASS_RATE=0.45, threshold=4, passes=3)
terrain = placeAndGrow(MOUNTAIN, GRASS, [], GRASS_RATE, 3, 4, terrain);

// 2. Water (avoids mountains, threshold=3, passes=2)
terrain = placeAndGrow(WATER, GRASS, [MOUNTAIN], WATER_RATE, 3, 2, terrain);

// 3. Forest (avoids mountains + water)
terrain = placeAndGrow(FOREST, GRASS, [MOUNTAIN, WATER], FOREST_RATE, 3, 2, terrain);

// 4. Desert (avoids all above)
terrain = placeAndGrow(DESERT, GRASS, [MOUNTAIN, WATER, FOREST], DESERT_RATE, 3, 2, terrain);

// 5. Swamp (avoids all above)
terrain = placeAndGrow(SWAMP, GRASS, [MOUNTAIN, WATER, FOREST, DESERT], SWAMP_RATE, 4, 2, terrain);

// 6. Cemetery (avoids all above, threshold=4)
terrain = placeAndGrow(CEMETARY, GRASS, [...], CEMETARY_RATE, 4, 2, terrain);
```

### Cellular Automata Core (`placeAndGrow`)

**Phase 1 — Seeding:** Iterate every cell; if it matches `placeIn` terrain type and `random() < rate`, replace with `type`.

**Phase 2 — Growth (repeated `passes` times):**
For each cell, count live neighbors (same type) in the 3×3 Moore neighborhood. If live count > `liveNeighborsThreshold`, the cell survives/converts; otherwise it reverts to `placeIn`.

```
threshold = 4 → Creates solid mountain ranges (high cohesion)
threshold = 3 → Creates looser, more varied terrain
```

### Isolation Zone Detection

After terrain is generated, the system performs flood-fill to detect connected land regions (isolation zones):

- Cells separated by `MOUNTAIN` or `WATER` form distinct isolation zones
- Each zone gets an `isolationGroup` ID
- Zones with fewer cells than a minimum are filled with surrounding terrain

### Template Generation from Terrain

The terrain grid is then analyzed to:
1. Find valid positions for each location type (towns avoid water/mountains, palaces prefer open areas)
2. Detect natural passthrough routes (cave entrances at mountain edges, bridge positions at water edges)
3. Create the node graph with `connections` and `connectionRequirements` based on terrain barriers

---

## 24. Graph & Template System

The randomizer models the game world as a directed graph. Two parallel data structures exist:

### Template (Spatial / Connectivity Data)

```javascript
// z2-vanilla.template.js structure
{
    "NODE0": {
        locationKey: "NORTH_CASTLE",   // Vanilla location key
        x: 23,                          // Overworld X coordinate
        y: 52,                          // Overworld Y coordinate
        continent: 0,                   // Which overworld map (0–3)
        continentName: "WEST HYRULE",
        isolationGroup: 2,              // Barrier-separated zone ID
        connections: ["NODE1", "NODE2", ...],  // Reachable nodes
        connectionRequirements: {       // Requirements to use connections
            "NODE33": ["HAMMER"]
        },
        type: "ANY" | "CAVE" | "TOWN" | "FOREST" | ...,
        isCave: true|false,
        // Assigned during randomization:
        mappedLocation: "SHIELD_TOWN",  // Which game location is at this node
        mappedItems: ["CANDLE"]         // Items placed at this node
    }
}
```

### Location Metadata (Game Logic Data)

```javascript
// z2-location.meta.js
{
    "NORTH_CASTLE": {
        type: "CASTLE",
        continent: 0,
        worldNumber: 0,
        items: [],
        spellRequirements: [],
        itemRequirements: [],
        entryRequirements: [],
        completionRequirements: [],
        links: [],
        linkRequirements: {}
    }
}
```

### Randomization Mapping Process

At the start of randomization, all nodes in the template have `mappedLocation = null`. The randomizer progressively assigns:

1. **`mappedLocation`**: Which game location (from the metadata) this node will contain
2. **`mappedItems`**: Which items will be obtainable at this node

When patching the ROM, the node's `(x, y)` position is written to the ROM location record of `mappedLocation`, effectively moving that location to the node's coordinates.

### Node Types

| Type | Description |
|------|-------------|
| `ANY` | No type restriction — any location can be placed here |
| `CAVE` | Strongly prefers cave-type locations |
| `TOWN` | Town locations |
| `FOREST` | Forest locations |
| `PALACE` | Palace locations |
| `PATH` | Passthrough paths |

---

## 25. Isolation Zones

Isolation zones are the key concept enabling correct item placement. A zone is a set of nodes that are mutually reachable without any special items.

### Zone Rules

- Each node belongs to exactly one isolation zone (`isolationGroup` field)
- Zones are numbered starting from 0
- Zone 0 is typically the "main" connected region
- Passthrough cave entrances bridge isolation zones

### Connection Requirements Format

Connection requirements are stored as strings and can use OR logic with `|`:

```javascript
connectionRequirements: {
    "NODE33": ["HAMMER"],           // Single requirement
    "NODE_X":  ["BOOTS | FAIRY"]    // Either BOOTS or FAIRY works
}
```

### Example from Vanilla Template

```javascript
// NODE8 (Shield Town) connects to NODE33, requiring HAMMER
"NODE8": {
    locationKey: "SHIELD_TOWN",
    isolationGroup: 2,
    connections: ["NODE33"],
    connectionRequirements: {
        "NODE33": ["HAMMER"]
    }
}

// NODE4 (Parapa Cave N) is in a different isolation zone (1 vs 2)
// NODE3 (Parapa Cave S) is in zone 2 — the cave bridges them
"NODE4": {
    locationKey: "PARAPA_CAVE_N",
    isolationGroup: 1,   // Different zone from North Castle (zone 2)
}
```

---

## 26. ROM Object Types Reference

### Overworld Large Objects (by Object Set)

Object Set 0:
| ID | Name | Solid | Breakable | Collapsing |
|----|------|-------|-----------|------------|
| `0x2` | forest ceiling | — | — | — |
| `0x6` | handy glove block | ✓ | ✓ | — |
| `0x7` | horizontal pit | — | — | — |
| `0xD` | handy glove block (tall) | ✓ | ✓ | — |

Object Set 1:
| ID | Name | Solid | Breakable | Collapsing |
|----|------|-------|-----------|------------|
| `0x2` | rock floor | ✓ | — | — |
| `0x4` | bridge | ✓ | — | — |
| `0x5` | cave blocks | ✓ | — | — |
| `0x6` | handy glove blocks | ✓ | ✓ | — |
| `0x7` | collapsing bridge | ✓ | — | ✓ |

### Palace Large Objects

| ID | Name | Solid | Breakable | Collapsing |
|----|------|-------|-----------|------------|
| `0x2` | horizontal bricks | ✓ | — | — |
| `0x3` | breakable blocks | ✓ | ✓ | — |
| `0x4` | steel blocks | ✓ | — | — |
| `0x5` | breaking bridge | ✓ | — | ✓ |
| `0xC` | walk-thru bricks | — | — | — |

---

## 27. Known Bugs & Limitations

### Current Bugs

Generation can still exhaust its placement attempts. This should produce an
explicit error, not be treated as a valid completed seed. Earlier notes about
double items and capacity overflow are historical reports, not a verified list
of current reproductions; re-test them against the current flags and clean ROM
before diagnosing a new failure as the same bug.

The Maze Island corruption encountered during continent-connection testing was
fixed in the expanded-map loader (Section 21). Strong encounter enemy lists
are now parsed and randomized along with weak lists.

### Implemented but bounded

- Palace keys/minor items and room exits can be shuffled. Rooms do not get new
  procedural interior geometry, and room shuffling is experimental.
- Town spell assignments can be shuffled; town quest/container requirements stay
  with their towns.
- Enemy replacement is limited to verified compatible records and terrain
  placements. Protected actors, bosses and unsafe IDs are not arbitrary candidates.
- Traversal does not simulate combat, damage boosts, magic consumption or every
  possible frame-perfect movement. Palace completion goals are reachability
  markers, not simulated boss victories.
- Native transition tests execute selected instructions, not a complete NES.
  Animation, bank-specific graphics and room-number-specific engine behavior
  still require emulator testing.

### Not Yet Implemented

- Fully generated side-view room geometry
- Combat-aware and resource-accurate palace traversal

### ROM Compatibility

- The supported layout is the US MMC1 ROM with 128 KB PRG, 128 KB CHR and no trainer.
  Compatible NES 2.0 headers and this randomizer's expanded maps can be parsed.
- Arbitrary regional ROMs/hacks are not supported. Guarded patches check expected
  routine bytes and reject mismatches; generate from the original clean ROM,
  not from a previously randomized download.

### Generation Failure Cases

If randomization fails more than a few times:
- The seed may be mathematically impossible (all item placements would create logic loops)
- Extremely restrictive terrain generation may create too many tiny isolation zones
- Should retry with a different seed or different options

---

## 28. Code Analysis Notes

### Overworld Passthrough Detection (Bank 7, `0xCCDA`)

This is how the game engine determines whether a tile is a passthrough (cross-continent) location:

```asm
07:CCBB: AC 48 07   LDY $0748       ; Load Area Location Index
07:CCBE: B9 00 6A   LDA $6A00,Y     ; Load Y coordinate from location table
07:CCC1: D0 09      BNE $CCCC
07:CCC3: A9 3D      LDA #$3D
07:CCC5: D9 3F 6A   CMP $6A3F,Y     ; Compare with X coordinate
07:CCCE: 85 73      STA $73         ; Y Position on map
07:CCD5: 85 74      STA $74         ; X position on map
07:CCD7: B9 BD 6A   LDA $6ABD,Y     ; Load continent/flags byte
                                    ; ($6ABD = continent/flags table base)
07:CCDA: 29 40      AND #$40        ; Mask bit 6 (passthrough = 0b01000000)
07:CCDC: F0 1B      BEQ $CCF9       ; Skip if NOT a passthrough
```

**Key RAM addresses from this code:**

| RAM Address | Description |
|-------------|-------------|
| `$0748` | Area Location Index (which entry in the location table) |
| `$0709` | Return to Overworld flag |
| `$075B` | Another overworld/return flag |
| `$0562` | Some facing/direction register (checked for cross-continent direction) |
| `$5F` | Direction register |
| `$73` | Y Position on overworld map |
| `$74` | X Position on overworld map |
| `$6A00,Y` | Y coordinate table for locations |
| `$6A3F,Y` | X coordinate table for locations |
| `$6ABD,Y` | Continent + flags table for locations |

The `$6A00` base address is the start of the location table in RAM. The table is structured as parallel arrays:
- `$6A00` + index = Y coordinate byte (with external flag in bit 7)
- `$6A3F` + index = X coordinate byte (with cave/segment flags)
- `$6A7E` + index = map number byte (with hPosEnt flags)
- `$6ABD` + index = continent/flags byte

This directly mirrors the ROM layout described in Section 6, loaded into RAM at runtime.

### Map Number Behavior

A `mapSet = 0` external connector transitions between overworlds rather than
opening an ordinary side-view interior. Do not assume its `mapNumber` field is
universally irrelevant: shuffled endpoint records deliberately store their
reserved slot there, and connector parsing uses that signature.

### Index-Based Continent Destinations

> "The index in the list of locations is what determines where the destination in the new continent is. In order to change where the element dumps you, you would need to either swap locations or move the x, y of the destination you want."

Cross-continent travel uses the location *index* to find the corresponding
destination record. The destination's `(x, y)` determines the landing position.
Vanilla-connection mode also updates the original raft/bridge coordinate
constants (Section 17). Shuffled mode instead writes reciprocal reserved slots
and patches region/bank selection as described in Section 33.

---

## 29. Room Traversal and Requirement Derivation

Source: [`Z2Traversal.js`](../src/lib/zelda2/Z2Traversal.js).
The room viewer's **Traversal** panel and the palace solver use the same
analysis. It is not just a visual comparison with hand-entered requirements:
the web randomizer uses its palace-level results during item placement.

### From ROM objects to traversable space

1. Parse the level header, objects and exits from the supplied ROM.
2. Render the room's terrain with `drawMap`, including object order, backgrounds
   and extra terrain layers.
3. `buildTraversalGrid` converts that terrain into a 13-row collision grid,
   with 16 columns per room screen. Solidity thresholds and breakable, crumble
   and lava codes are read from the ROM's corresponding bank.
4. Mark locked doors, elevator shafts, collectible targets, side exits,
   elevator exits and actual fall routes.
5. Apply initial screen presence: a screen whose bit is clear starts with its
   door open and its item already collected. Slot-based palace analysis defers
   item presence while still applying door state.

Side entrances use the game's low-to-high entry-height search. Falls use the
exit byte selected by the source screen and retain screen-relative X at the
destination. They are not equivalent to always taking the down-elevator exit.
An elevator's shaft is excluded from pit detection because the elevator fills
that shaft.

### Testing movement and ability combinations

The analyzer explores from each entrance with relevant subsets of:

```text
JUMP, FAIRY, HANDY_GLOVE, DOWNSTAB, UPSTAB, KEY
```

`KEY` here means permission to cross this room's locked door, not a counted key
inventory. Counting happens in the palace graph.

Link movement uses frame-by-frame jumps with normal initial vertical velocity
`-4`, or `-5` with Jump, plus ROM-derived gravity constants, running speed and
collision probes. It tries a bounded set of steering patterns rather than all
possible controller inputs. It also explores walking, one-tile steps, falling,
crumbling floors and elevator access.

The glove permits side-breaking; vertical breaking also needs the appropriate
stab. Newly broken blocks can expose more positions, while already reached
launch points remain available. Fairy exploration can pass doors but not solid
terrain or lava; it alternates with Link exploration at places Link can fit.

Synthetic regression fixtures establish the model's expected thresholds:

| Obstacle | Ordinary Link | With Jump | Fairy |
|----------|---------------|-----------|-------|
| Wall height | Up to 3 tiles | 4–5 tiles | Can bypass taller walls if space permits |
| Gap width | Up to 4 tiles | 5 tiles | Can fly across wider gaps if space permits |

These are checks of this movement model, not claims that every real room reduces
to wall height or gap width alone.

### Producing requirement expressions

For each entrance/target pair, retain minimal sufficient ability sets. A set
that includes every literal of a smaller successful set adds no new route.
For example:

```javascript
// Alternative ways to reach a target:
[
    ["FAIRY"],
    ["HANDY_GLOVE", "DOWNSTAB"]
]
// Serialized for existing overworld logic:
["FAIRY | HANDY_GLOVE & DOWNSTAB"]
```

Array entries are ANDed; `&` binds more tightly than `|`. `[]` means reachable
without an ability requirement. `null` means no modeled route, not a free path.
The panel can compare against `z2-rooms.meta.js` and show reached Link/Fairy
cells, but that manual metadata is not the source of the derived collision paths.

### Boundaries of the model

Enemies, boss fights, damage, magic costs and sword pickups are not simulated.
Fairy item collection is assumed. The elevator is usable at any height in its
shaft, but Fairy cannot ride it. Exploration has finite movement/breaking
iterations. `TRAVERSAL_ASSUMPTIONS` is the authoritative list displayed by the UI.

---

## 30. Palace Graphs and Key-Order Safety

Sources: [`Z2PalaceGraph.js`](../src/lib/zelda2/Z2PalaceGraph.js) and
[`Z2PalaceAnalysis.js`](../src/lib/zelda2/Z2PalaceAnalysis.js).

### Combining rooms

`findPalaceRooms` walks exit records from each palace's entrance. Individual
entrance/exit/item targets become namespaced graph nodes such as `1:RIGHT`.
Intra-room edges carry the room analyzer's alternative requirement sets.
Inter-room edges join the matching side, elevator or fall arrival without
adding another item requirement. An overworld return is `OUTSIDE`.
Missing matching arrivals produce warnings rather than guessed connections.

| Palace | Parsed map set | Entrance room |
|--------|----------------|---------------|
| P1 | 5 | 0 |
| P2 | 5 | 14 |
| P3 | 6 | 0 |
| P4 | 6 | 15 |
| P5 | 5 | 35 |
| P6 | 6 | 36 |
| Great Palace | 7 | 0 |

Keys are distinguished from major items and minor point bags/1UPs. Markers
represent crystal statues, boss-key drops in crystal rooms, and Thunderbird.
Completion means reaching the crystal target, or Thunderbird in Great Palace.
It does not derive combat spells, the Great Palace barrier, or a Dark Link fight.
Unmodeled completion literals such as `REFLECT`, `THUNDER` and `CRYSTALS` are
retained from the existing location metadata.

### Initial item and door state

Initial screen-presence tables are at file offsets `0x17BA5`, `0x17BC5` and
`0x17BE5` for parsed sets 5, 6 and 7. Each room uses one nibble, with one bit
per screen. The same bit controls whether that screen's item is present and
door starts locked.

Ignoring these bits invents keys and doors that do not exist on a fresh save.
For example, vanilla P1 starts with four of its eight doors already open, and
P6 has zero ordinary collectible keys in this model. Crystal-room boss keys
are counted; other key-dropping enemies such as P6's Rebonack minibosses are not.

### Why counting total keys is insufficient

Suppose one reachable key can open either:

- Door A, hiding the palace item.
- Door B, a dead end with no replacement key.

A path search can find the item through A, and the palace has enough keys for
that route. But a player who spends the key on B cannot follow it. The solver
therefore reports two different answers:

- **Possible:** some legal door-opening order reaches the goal.
- **Guaranteed:** every modeled door-opening order can still reach the goal.

Only guaranteed requirements are exported to world progression logic.

### State search in `solvePalaceKeys`

For a fixed ability set:

1. Start at the palace entrance and expand through edges whose requirements
   are satisfied. Closed doors remain blocked unless a route bypasses them.
2. Count reachable key targets minus opened doors. Pickups are counted once;
   opening a room's door consumes one key and keeps it open.
3. Branch for every reachable closed door that the remaining keys can open.
4. Memoize by the set of opened door rooms. Reachability expands as doors open.
5. For each goal, combine child results using **any** for possible and **all**
   for guaranteed. A reached goal succeeds; an unreached terminal state fails.

`MAGIC_KEY` bypasses key spending. Fairy bypasses a door when the room graph
provides a Fairy route. The model assumes at most one locked door per room.

`reducePalace` repeats this for valid ability combinations, adds `MAGIC_KEY`,
and keeps minimal guaranteed sets. Crucially, a set is exported as guaranteed
only if it stays guaranteed with **every valid superset of abilities**.
Extra abilities can expose more doors on which to waste a key, so safety is not
automatically monotonic. The reducer explicitly checks this.

### Applying derived requirements

`getPalaceAnalysis` caches one analysis run per raw ROM byte-array identity.
It analyzes rooms in approximately 25 ms work slices and throttles progress
notifications; this is scheduling, not a guarantee of total analysis time.
Viewing a palace can prioritize it. Item slots are labeled once, so candidate
key layouts can be evaluated without repeating movement simulation.

The web randomizer always awaits `derivePalaceLogic`. It copies location
metadata, replaces palace item/completion requirements with reliable guaranteed
results, and retains unmodeled completion literals.

A palace retains hand-written requirements if analysis fails, emits graph
warnings, or cannot reach its required item/completion target. Returned
`fallbacks`, `layoutFallbacks` and `roomFallbacks` are logged by Home; a fallback
is not evidence that the unsupported candidate was validated. The older
command-line randomizer still uses static metadata.

---

## 31. Palace Key and Room Randomization

These are three separate operations:

1. **World item placement** chooses the major progression item in each palace.
2. **Palace key shuffle** redistributes keys and minor-item screens.
3. **Palace room shuffle** redistributes compatible rooms and rewires exits,
   then places keys again and derives requirements for that new topology.

### Shared item slots and presence

[`Z2PalaceItems.js`](../src/lib/zelda2/Z2PalaceItems.js) identifies collectible
objects by their ROM item-byte offsets. Rooms can share level data, so changing
one byte changes every use of it. A layout consequently contains:

- `contents`: item ID by shared ROM offset.
- `presence`: enabled/disabled screen units for each map set.

The cached base graph labels every collectible as `SLOT_<offset>`.
`applyPalaceLayout` renames present slots to their intended item and removes
absent ones. Shared bytes are resolved together, not independently per room.
Major-item bytes reserved for world placement and screens containing doors are
protected. Boss keys are markers, not shuffled collectible slots.

### Key-only layout search

With vanilla rooms, the seeded search preserves each palace's original key
total and number of other item screens. It searches map sets 5 and 6 together
within each set to respect shared-byte constraints. Great Palace is excluded
from key/minor-item redistribution.

Each candidate is applied to the graph and reduced again. Both the item and
completion must remain guaranteed for **every ability set that guaranteed them
in the original layout**. This is stronger than accepting one winning route:
key-only shuffling must not make the derived requirements stricter.

The default search allows 30 group attempts and 60 candidate selections per
palace. A group that cannot find an acceptable layout retains its original item
layout and records a reason. P6's zero-key baseline is retained; the shuffle
does not manufacture enough keys to remove its vanilla bypass requirements.

### Room pools and protected roles

[`Z2PalaceRooms.js`](../src/lib/zelda2/Z2PalaceRooms.js) pools rooms only within:

```text
Parsed map set 5: P1, P2, P5
Parsed map set 6: P3, P4, P6
Parsed map set 7: Great Palace only
```

Each palace keeps its entrance, its boss room, its original room count and one
major-item room where applicable. A major-item room can come from another
palace in the pool. `palaceItems.itemOffsets` tells the ROM writer the moved
pickup's actual address; world placement must not write only the old address.

Room numbers, object data, enemies and screen-presence state stay attached to
rooms. The shuffle changes exit records, not the room's internal geometry.
Compatible map sets do not guarantee identical graphics in every palace CHR
bank; presentation and engine-specific cases still need gameplay checks.

### Falls, ports and room wiring

Falls use screen-selected exit bytes and constrained landing screens. Such
rooms are bonded into units rather than separated arbitrarily. Examples include
P4's 24→30→34 sequence, P6's 40→45→48→55 loop, and GP's 41→45→48 chain.
Dark Link stays behind Thunderbird.

The shuffler partitions units between palaces while balancing left/right and
up/down ports. It grows a randomized spanning tree from the entrance,
prioritizing multi-port units over dead ends, then pairs leftover ports.
Ordinary paired exits are reciprocal and never connect a room to itself.
Side exits arrive on screen 3 or 0 of the destination; elevator arrivals use
the destination elevator screen. Dormant bytes behind closed room sides are
cleared so they cannot point into another palace.

### Room-shuffle acceptance is different from key-only acceptance

Keys/minor items are placed for the new topology. Palaces with keys adjust
their key target by the change in initially locked doors; P6 still gets zero.
Great Palace keeps its collectible layout while its room wiring is checked.

`roomLayoutProblem` requires:

- Reachable, guaranteed completion and a reachable major item where applicable.
- No new dependence on `MAGIC_KEY` or `FAIRY`: for every vanilla guaranteed
  route, a new guaranteed route must require no additional member of that pair.
- Other traversal requirements, such as Jump, glove or stabs, **may change**.
  Their newly derived requirements feed the world item-placement solver.

This deliberate distinction permits meaningful room randomization without
newly forcing the two strongest door bypasses. It does not promise that every
shuffled palace has exactly its vanilla requirements.

Defaults allow 300 layout attempts per room pool and up to 25 wiring attempts
per palace partition. Failure keeps that pool's vanilla rooms and reports
`roomFallbacks`. Shuffling rooms automatically enables shuffled keys in the UI;
keys can be independently selected only with vanilla rooms.

### Writing and inspecting the result

`derivePalaceLogic` returns updated location metadata plus `palaceItems`.
`ROM.patchRom` consumes its exit writes, item layout, presence bits and moved
major-item offsets. Requirements and ROM bytes therefore describe the same
chosen layout rather than analyzing vanilla and then shuffling blindly.

With `localStorage.mode = "ADMIN"`, full palace maps render the current parsed
ROM. Their grid is a visualization of the graph, not in-game spatial geometry.
Neighboring links are gold, displaced links orange, falls dashed, and one-way
links have arrows. Each room opens its single-room viewer and traversal panel.

---

## 32. Spells, Starting Inventory and Shared Flags

### Town spell shuffle

[`SpellShuffle.js`](../src/lib/rando/SpellShuffle.js) permutes which spell
each town teaches. Name, function/effect data, magic costs and wise-man text
move together. Quest-item and magic-container prerequisites stay attached to
the town. Logic must look up the assigned town rather than assume that
learning Thunder always means satisfying the eight-container check.

Newly learned spells/abilities trigger another check of previously inaccessible
item locations. Some assignments still create progression loops; Home retries
with the seed-derived next spell order, up to ten world attempts.

### Starting loadout

[`StartingLoadout.js`](../src/lib/rando/StartingLoadout.js) writes new-save
levels, containers, equipment, spells and techniques. The same starting
inventory seeds the logic solver. With shuffled spells, a selected starting
spell is written to its newly assigned slot. Levels are restricted to 1–8,
heart containers to 1–8 and magic containers to 4–8.

The container pickup patch caps counts at eight; excess heart containers are
replaced with point bags. Existing save RAM/save states do not acquire a new
ROM's starting loadout: use a fresh character when testing.

### Flags and effective settings

[`Flags.js`](../src/lib/rando/Flags.js) packs options into a versioned hex bit
stream appended as `SEED#FLAGS`. Version 2 adds continent connections; version 1
decodes with vanilla connections. Enum ordering is part of the wire format.
Set-valued equipment/spell/technique selections use bit masks, and trailing zero
nibbles are omitted (`SEED#2` means current defaults).

Retired `specialAreas` and `palaceLogic` fields remain in the codec for backward
readability. Home normalizes pasted settings to generated special continents
and derived palace logic, and forces shuffled keys when rooms are shuffled.
Thus an old flags string remains readable but cannot re-enable those retired UI
choices. The displayed/copied value reflects effective options after blur.

Full randomization enables all shuffle options and picks a non-legacy style
and climate. Chaos adds a randomized starting loadout. These buttons do not
change the seed; their chosen settings are captured in flags.

---

## 33. Shuffled Continent Connections and Test Hubs

Sources: [`ContinentConnections.js`](../src/lib/rando/ContinentConnections.js),
[`Z2ContinentConnections.js`](../src/lib/zelda2/Z2ContinentConnections.js),
and [`EnemyTestRom.js`](../src/lib/rando/EnemyTestRom.js).

### Topology and logical placement

Four transport pairs exist: bridge, raft, cave 1 and cave 2. A seeded stream
`(seed ^ 0x434F4E4E) >>> 0` assigns each pair two distinct continents, retrying
up to 256 times for a topology connected from West. Each continent has at most
one endpoint of a given transport type. Every pair is reciprocal, and raft
links require `RAFT` in both directions.

Only intercontinental endpoint metadata/template entries are replaced. Towns,
palaces and ordinary caves remain on their physical continents. A location's
`worldNumber` and a graph node's `continent` indicate its physical continent;
an external record's `continent` bits indicate its **destination**.

Non-cave endpoints need an adjacent horizontal water landing. Suitable sites
are annotated before ordinary placement, not reserved so early that local
cave pairing runs out of sites. After placement, a selected mountain neighbor
can become water without adding a walkable connection between isolation zones.

The UI enables generated organic maps for this mode. Choosing vanilla terrain
or a legacy style restores vanilla connections. Incompatible combinations
pasted through flags are rejected at generation.

### ROM endpoint encoding

Each continent reserves slots 40–43:

| Slot | Transport |
|------|-----------|
| 40 | Bridge |
| 41 | Raft |
| 42 | Cave 1 |
| 43 | Cave 2 |

With `base = LOCATION_TABLES[world] + slot`, write:

```text
base        = y | 0x80        external flag
base + 0x3F = x               no entry subtraction flags
base + 0x7E = slot            reserved map/slot signature
base + 0xBD = destination     mapSet 0, passThrough 0
```

Location table bases are file offsets `0x462F`, `0x610C`, `0x862F`, `0xA10C`.
The corresponding slot on the destination provides the landing coordinates.
Unused reserved slots have Y=0 so dormant records cannot intercept entrances.

### Native routine patches

All offsets here include the 16-byte NES header:

| File offset | Purpose |
|-------------|---------|
| `0x1CD58` | Select overworld PRG bank by actual destination region: `[1,1,2,2]`; preserve town/palace bank selection |
| `0x1C516`, `0x1CD94` | Select primary/secondary location/enemy tables from region parity |
| `0x5A9` | Recognize raft slot 41 on every continent, enforce Raft ownership, retain native transport animation |
| `0x5E5` | Apply bridge music correction only for bridge slot 40 |

Expected original instructions are checked before these patches are written.
They apply only to shuffled adventures and fixed test hubs. Independently,
the expanded-map loader uses region parity for **map pointers** (Section 21);
fixing location-table selection alone does not ensure the terrain loads.

### Fixed transport test loop

Enemy test hubs use this explicit two-way route:

```text
West --cave 1-- Death Mountain --raft-- East --bridge-- Maze --cave 2-- West
```

On each map, the onward endpoint is `(23,49)` and the arrival endpoint
`(24,49)`. A single mountain sits immediately above each at Y=48.
North Castle remains `(23,52)`, so the West connection is directly north.
Ordinary hub entrances are spaced three tiles apart around that area.
Local interiors and ordinary cave routes remain intact; this mode is for
testing, not a normal progression seed.

New saves start at 8/8/8 with full containers, items, spells, techniques and no
remaining crystals. Test with fresh save RAM rather than an old save state.

---

## 34. Validation and Regression Tests

The tests cover several distinct claims; passing one layer does not prove the
others. No copyrighted ROM or graphics are bundled in the suite.

| Layer | Tests and what they establish |
|-------|-------------------------------|
| Room movement | [`Z2Traversal.test.js`](../src/lib/zelda2/Z2Traversal.test.js): synthetic wall/gap thresholds, doors, breakable walls/floors, pits versus lava, elevators, ledges, missing exits and requirement formatting |
| Actual room decoding | Optional ROM tests check Parapa's key/door path and Great Palace room 45's hidden-floor routes using parsed and rendered data |
| Non-palace locations | [`Z2LocationAnalysis.test.js`](../src/lib/zelda2/Z2LocationAnalysis.test.js): directional multi-room paths, native named returns, exact pickup bytes, scripted alternatives, independent return probes and immutable inputs; optional ROM tests cover all 130 vanilla non-palace entries |
| Palace key semantics | [`Z2PalaceGraph.test.js`](../src/lib/zelda2/Z2PalaceGraph.test.js): reachable key before door; no-key bypasses; wrong-door spending is possible but not guaranteed; extra abilities can expose unsafe spending; presence bits and boss markers |
| Derived metadata | [`Z2PalaceAnalysis.test.js`](../src/lib/zelda2/Z2PalaceAnalysis.test.js): merge modeled requirements, preserve unmodeled literals, use explicit fallbacks and share one analysis run |
| Key shuffle | [`Z2PalaceItems.test.js`](../src/lib/zelda2/Z2PalaceItems.test.js): shared-byte consistency, screen presence, counts, no-stricter-than-vanilla acceptance and ROM round-trip analysis |
| Room shuffle | [`Z2PalaceRooms.test.js`](../src/lib/zelda2/Z2PalaceRooms.test.js): vanilla port model, fixed roles, room counts, reciprocal exits, guarded requirement policy and re-analysis of patched exits/layout |
| Terrain | [`OverworldGenerator.test.js`](../src/lib/rando/OverworldGenerator.test.js): deterministic output, tile/template reachability, gate requirements, RLE budget, special-continent inventories and cosmetic-decoration invariants |
| World progression | [`ContinentConnections.test.js`](../src/lib/rando/ContinentConnections.test.js): topology invariants and all 36 organic style/climate combinations, with spell shuffle and selected Chaos starting inventories, within the attempt budget |
| Native transport | [`Z2ContinentConnections.test.js`](../src/lib/zelda2/Z2ContinentConnections.test.js): 48 directed transport/source/destination combinations, endpoint coordinates, raft gating, preserved town/palace bank selection and all four expanded-map copies |
| Hub patch integrity | [`EnemyTestRom.integration.test.js`](../src/lib/rando/EnemyTestRom.integration.test.js): parse/write round trips, hidden inactive slots, preserved interiors/local routing, unchanged CHR and untouched clean input |
| UI and flags | [`Home.test.jsx`](../src/routes/Home.test.jsx), [`Flags.test.js`](../src/lib/rando/Flags.test.js), [`Presets.test.js`](../src/lib/rando/Presets.test.js), [`App.test.js`](../src/App.test.js): ordering/grouping, automatic settings, old flag decoding, invalid-input handling and ROM load errors |
| Location diagnostics UI | [`Locations.test.jsx`](../src/routes/Locations.test.jsx): no-ROM instructions, separate physical/scripted requirements, source-room links, location selection, error states and user-initiated batch analysis |

### ROM round trips matter

Comparing a candidate graph to itself does not test the ROM writer. Palace
round-trip tests write exit bytes, item IDs and screen presence into a fresh
ROM, parse that result, rerun traversal/palace analysis, and compare the actual
room sets and item/completion requirements with the candidate's predictions.
This catches mismatches between the solver's model and what was encoded.

Likewise, map previews alone do not prove native map loading. The transition
test's small 6502 interpreter executes the actual patched/native instructions
against a supplied ROM. It stops or stubs mapper boundaries explicitly; it is
not a full emulator. The expanded-map test selects each real PRG bank and checks
the full copied `0x580` bytes in CPU RAM, covering the Maze lookup regression
that pointer/coordinate assertions alone missed.

### Running validation

From the repository root:

```sh
# Synthetic/unit tests; ROM-gated tests are skipped.
CI=true npm test -- --watchAll=false --runInBand

# Add parser, traversal, location comparison, layout round-trip and native-routing tests
# against your own supported clean US ROM.
Z2_TEST_ROM=/absolute/path/to/zelda2.nes CI=true npm test -- --watchAll=false --runInBand

# Production bundle and existing lint checks.
npm run build
```

The fixed test loop's Maze Island map-loading correction has also been confirmed
in an emulator playtest. This is evidence for that tested route, not exhaustive
gameplay validation of every generated topology or palace.

---

## 35. Vanilla Non-Palace Location Validation

[`Z2LocationAnalysis.js`](../src/lib/zelda2/Z2LocationAnalysis.js) applies the room
traversal model to caves, item locations, fixed encounters and town streets,
then compares the results with `z2-location.meta.js`. Open **Location Traversal**
in the ADMIN tools, or navigate to `/locations/JUMP_CAVE_N` after loading an
original US ROM. Individual locations run on demand; **Analyze all locations**
processes the 130 non-palace entries. Room work is cached per ROM byte-array
identity and yields between rooms so the page can display progress.

**This is a diagnostic only.** It does not update location metadata, feed derived
requirements into the overworld randomizer, rewrite level data, or claim support
for ROM hacks. Extended/randomized ROMs receive an explicit unsupported result.
Normal ROM loading and generation do not start this analysis.

### Persistent traversal cache

Both palace results and non-palace location reports are stored under the shared
localStorage key `traversal[ROM_HASH]`. The hash is SHA-256 over the complete ROM
file, computed locally with Web Crypto. The versioned payload has independent
`palaces` and `locations` sections; writes preserve the other section.
Palace results retain requirements, base graphs, item models and compact room
connectivity sufficient for key and room shuffling, rather than movement
closures or full collision grids. Location entries are reattached to the
currently loaded ROM instead of storing its parsed records.

Cache lookup precedes traversal extraction. Failed analyses are not persisted.
Invalid/outdated cache data is re-extracted, and storage/quota errors are logged
without preventing in-memory analysis. The cache contains derived data, not ROM
bytes or graphics. Increment the cache schema version when solver physics,
metadata or serialized graph semantics change.

The browser console logs analysis start and finish times and cache usage.
The standalone room traversal view performs its own uncached analysis;
non-palace location reports are cached separately.

The ADMIN-only **Re-extract traversal requirements** button on either traversal
page waits for current work, removes this ROM's persisted cache and both
in-memory runs, then rebuilds palace and non-palace traversal. It does not
clear other ROMs' caches or unrelated localStorage settings.

### Actual entries and named returns

The baseline metadata identifies the location to compare, but the selected
ROM's overworld record supplies its actual room, entry flags and map set.
Ordinary raw map-set-zero locations use their physical continent's side-view
bank; town map sets 1/2 resolve to parsed set 4. External continent connectors
are classified as transport rather than ordinary room paths.

Position codes 0/3 mean side entry. Codes 1/2 start in the indicated screen's
center at native X low byte `$70`, using the game's entry-height search.
The overworld falling-entry flag selects screen 1 and starts falling at
X low byte `$70`, Y `$10` (bank 7 `$CC40` and `$C6EF`). Pass-through encounters
can enter from either side depending on overworld facing, so each arrival and
each crossing direction is analyzed independently.

A header width of zero disables scrolling; it does not mean that only screen
zero's level objects matter. Such locations can select a fixed viewport on
screen 1 or 2. Analysis crops the rendered 64-column buffer to the actual
viewport and adjusts pickup coordinates without changing the map renderer or
the default palace/room analysis.

Overworld exits are **not all one `OUTSIDE` node**. Native bank 7 `$CB59`
subtracts the segment bits from the entered location's index:

```text
entry index = entry's first-byte offset - continent location-table base
base index  = entry index - caveSeg - 2 * reserved
return slot = base index + exit.xCoord
```

The resulting slot is resolved to its named location in the same continent.
This keeps both ends of a cave, and all four endpoints of a multi-exit cave,
distinct without trusting the metadata's links to manufacture return routes.
Unknown slots receive warnings. Internal side transitions likewise use the
ROM's actual arrival code, including center-screen arrivals, rather than
assuming every transition enters from the opposite edge.

### Directional graph reduction and pickup identity

`buildRoomGraph`, shared with the palace wrapper, joins the per-room movement
edges with free room-transition edges. The palace wrapper retains its previous
defaults; the location report opts into native screen-entry decoding and named
outside nodes.

The location reducer propagates minimal sufficient ability sets through this
directed graph. Edges along a path combine with AND; alternative paths combine
with OR. Superset requirements are discarded, allowing cycles without an
unbounded path search. Forward and reverse directions are never silently
interchanged.

Expected item targets are identified using their exact collectible-byte offsets
from `z2-vanilla.items.js`, not just names such as `LARGE_ITEM`. A missing or
ambiguous slot is explicit; an NPC reward without a collectible object is
reported as scripted. Town-door transitions are not part of this first model,
so Spell Town's interior/scripted pickups are not incorrectly treated as
unrestricted street pickups.

The report also probes paths **starting at each pickup**. Merely reaching an
item and independently reaching an exit from the entrance does not prove a
return path. These probes start at fitting pickup-touch positions with a fresh
collision state. Their edges are excluded from the forward graph so an
independently seeded return cannot become a progression shortcut.

Return probes are still existential, independent experiments: they do not
prove escape from every pickup-touch state, preserve a particular approach's
broken blocks, model magic remaining, or account for key-spending order.

### Metadata comparison and current findings

The report shows physical requirements, the original metadata expression, and
the comparison separately. Requirement expressions are parsed with the same
AND/OR syntax as the overworld. Alternatives containing non-movement literals
such as `BAGU_SAUCE`, `SPELL` or `MAGIC7` remain visible as unmodeled semantic
conditions; they are never stripped into a free physical route.

Representative vanilla results:

| Location/path | Physical result and interpretation |
|---------------|------------------------------------|
| Jump Cave north to south | `JUMP \| FAIRY`, matching metadata |
| Jump Cave south to north | No ability requirement, matching the directional metadata |
| Fairy Cave hole to exit | `FAIRY`, including the falling overworld entry |
| Fairy Cave exit to hole | No ability requirement in the movement model |
| Medicine Cave | Pickup at `0x5069` in room 15; found beyond the entrance room |
| Hammer Cave | Pickup at `0x6512` in room 21; graph includes the elevator-linked rooms |
| Saria/Life Town, either direction | `FAIRY` is a valid physical path across the water |
| Fixed-screen rewards | Examples include P6 Heart on screen 1 and the beach extra life on screen 2 |

Saria's metadata also contains `JUMP` and, in one direction, `BAGU_SAUCE`.
The current static collision model does not reproduce every one of those
alternatives. The result is a **partial physical comparison**, not evidence to
remove Fairy, Bagu's permission, or JUMP from progression logic.

Some Death Mountain four-endpoint elevator cave routes have unresolved
arrival geometry in the current room model. Those graphs show explicit
warnings and incomplete comparisons, not proven unreachable paths.
Other physical differences remain investigation leads, not automatic fixes.
Town scripts, quest rewards, container checks, NPC state, combat and damage
still need separate semantic handling. Locations with locked doors are partial
because this reducer does not duplicate the palace key-supply/order solver.
Multiple merged fall-arrival contexts are also marked incomplete.

### Validation

Synthetic tests exercise directional path composition and cycles, semantic
AND/OR alternatives, named return slots, actual arrival codes, pickup-byte
identity, missing room arrivals, caching, surfaced errors and immutable inputs.
Room tests exercise center/falling entries, fixed-screen cropping and a pickup
that is reachable by dropping but needs Fairy to return.

With `Z2_TEST_ROM` set, regressions cover Jump/Fairy Cave in both directions,
Medicine/Hammer pickups and independent returns, Saria's Fairy path and retained
metadata, fixed-screen item locations, both forced-encounter directions, and a
batch report for every non-palace entry. The batch test verifies that neither
ROM bytes nor hand-written metadata were modified.

---

*Maintained against the source of Zelda 2 Randomizer React. File offsets refer
to the supported US ROM layout unless explicitly identified as CPU/RAM addresses.
Documented solver guarantees apply only within the stated models and assumptions.*
