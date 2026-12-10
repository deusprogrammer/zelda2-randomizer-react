# Zelda 2: The Adventure of Link — Randomizer Complete Reference

This document is the comprehensive technical reference for the Zelda 2 Randomizer. It captures ROM memory layout, game data structures, the randomization algorithm, terrain generation system, and all reverse-engineered knowledge embedded in this codebase. Much of this information is difficult or impossible to find elsewhere.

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
| 2 | East Hyrule | 2 | Eastern continent; Palaces 4–6, Grand Palace |
| 3 | Maze Island | 3 | Small island off east coast; Palace 4, child quest |

### Map Set Values (`mapSet`)

| Value | Description |
|-------|-------------|
| `0x0` | World (overworld map — no named interior) |
| `0x1` | West Hyrule towns |
| `0x2` | East Hyrule towns |
| `0x3` | Palace set 1 (Palaces 1–3) |
| `0x4` | Palace set 2 (Palaces 4–6) |
| `0x5` | Grand Palace |

### Cross-Continent Travel

Movement between continents uses **pass-through tiles** and **dock/bridge pairs**. The game detects a passthrough bit (`0x40` in the 4th location byte, at relative offset `0xBD`) and applies the transition.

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

### Maze Island (DM Bank) Location Offsets

These are stored in a parallel structure in the same bank as Death Mountain, but at different base offsets (starting `0xA10C` instead of `0x610C`).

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
  Bits 7–4: y         — Y coordinate (row offset)
              Y=0 maps to row 1; otherwise Y maps to row 2+Y

Byte 1:
  Bits 7–6: xUpper    — Upper 2 bits of X coordinate
  Bits 5–0: enemyNumber — Enemy type (0–63, interpretation depends on enemy set)
```

**Full X coordinate** = `(xUpper << 4) | xLower`

Enemy pointer tables:
- `ENEMY_POINTER_OFFSET1 = 0x85A1` (per-bank)
- `ENEMY_POINTER_OFFSET2 = 0xA07E` (per-bank)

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

| Continent | Rando Map RAM/ROM Target | Pointer Table Byte |
|-----------|------------------------|--------------------|
| West Hyrule | `0x7480` | `0xB4 0x70` |
| Death Mountain | `0x7A00` | `0xF0 0xB9` |
| East Hyrule | `0xB480` | `0x70 0xB4` |
| Maze Island | `0xBA00` | `0xF0 0xB9` |

### Map Compression Format

Randomized maps are re-compressed into RLE format before writing:

```javascript
compressMap(mapBlocks, continent, graphData)
// Each block: { type: terrainType, length: runLength - 1 }
// Written as: (length << 4) | type  (1 byte per run)
```

---

## 22. Randomization Algorithm

The randomizer uses a **graph-based, forward-only, one-pass algorithm** that guarantees every generated seed is completable. It never backtracks — instead, it carefully orders item placement to ensure logical accessibility.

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

- Either use the **vanilla** terrain (pre-defined maps) or generate **random** terrain using the cellular automata system (see Section 23)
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

The same seed always produces the same game. `Math.random()` is **never** used — only the seeded PRNG.

### Error Conditions

If the algorithm cannot place all required nodes, it throws:
```
Error: "Unable to place all nodes"
Error: "All palaces aren't completeable"
```

Consumers should retry with a different seed.

---

## 23. Terrain Generation System

The `TerrainGenerator` class creates random overworld maps using **layered cellular automata**. This is only used for the "random overworld" mode; vanilla mode uses the pre-defined maps.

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

1. **Double items**: Some seeds place two items in locations that only support one (e.g., seed `2524424194`)
2. **Item overflow**: Some nodes are assigned more items than the location metadata allows
3. **Enemy randomization**: Strong encounter lists (stored right after each overworld room's weak list) are now randomized too

### Not Yet Implemented

- Palace layout randomization (rooms/rooms are fixed vanilla layouts)
- Spell placement randomization (which towns teach which spells)
- Full enemy randomization (partial implementation exists)

### ROM Compatibility

- Only works with the specific Zelda 2 NES ROM version the codebase was developed against
- The extended map hack requires specific offsets that may not match other ROM versions or ROM hacks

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

> "The map number doesn't matter if the mapset is 0 (world)"

When `mapSet = 0x0`, the game treats the location as an overworld tile (no interior room). The `mapNumber` field is ignored. Only non-zero `mapSet` values cause the game to load an interior level.

### Index-Based Continent Destinations

> "The index in the list of locations is what determines where the destination in the new continent is. In order to change where the element dumps you, you would need to either swap locations or move the x, y of the destination you want."

Cross-continent travel (raft/bridge) uses the location *index* to find the corresponding destination entry on the other continent. The destination's `(x, y)` fields determine where Link appears. The randomizer accounts for this by writing corrected coordinates to the continent exit mapping addresses (Section 17) whenever a dock or bridge is moved.

---

*This document was generated from the source code of the Zelda 2 Randomizer React project. All memory addresses, offsets, and data structures were extracted from reverse-engineering work embedded in the codebase.*
