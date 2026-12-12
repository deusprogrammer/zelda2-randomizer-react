# Zelda II Enemy Difficulty Rankings

Difficulty is relative to each enemy set.

## Difficulty Scale

- 1: Trivial
- 2: Easy
- 3: Moderate
- 4: Hard
- 5: Very Hard

## West Hyrule / Death Mountain (Sets 0–1)

### Difficulty 1
- 0x03 Myu
- 0x04 Blue Bot
- 0x05 Red Bit
- 0x07 Ache
- 0x22 Dumb Moblin

### Difficulty 2
- 0x0D Red Deeler
- 0x0E Blue Deeler
- 0x11 Red Octoroc (jumping only)
- 0x14 Orange Moblin
- 0x1C Lowder
- 0x1F Megmet

### Difficulty 3
- 0x0A Acheman
- 0x10 Bago Bago
- 0x12 Red Octoroc (moving and jumping)
- 0x15 Red Moblin
- 0x19 Orange Goryia
- 0x1E Moby
- 0x20 Geldarm
- 0x21 Dumb Moblin Generator

### Difficulty 4
- 0x06 Moa
- 0x0F Bago Bago Generator
- 0x16 Blue Moblin
- 0x17 Orange Diara
- 0x1A Red Goryia
- 0x1D Moby Generator

### Difficulty 5
- 0x18 Red Diara
- 0x1B Blue Goryia

## East Hyrule / Maze Island (Sets 2–3)

### Difficulty 1
- 0x03 Myu
- 0x04 Blue Bot
- 0x05 Red Bit
- 0x07 Ache

### Difficulty 2
- 0x0D Red Deeler
- 0x0E Blue Deeler
- 0x11 Blue Octoroc (jumping only)
- 0x16 Leever

### Difficulty 3
- 0x0A Acheman
- 0x10 Bago Bago
- 0x12 Blue Octoroc (moving and jumping)
- 0x15 Eye
- 0x17 Boon

### Difficulty 4
- 0x06 Moa
- 0x0F Bago Bago Generator
- 0x14 Tektite
- 0x18 Basilisk
- 0x1A Red Lizalfo
- 0x1B Orange Lizalfo

### Difficulty 5
- 0x19 Scorpion
- 0x1C Blue Lizalfo
- 0x1D Boulder Tossing Lizalfos

## Palaces 1, 2, 5 (Set 5)

### Difficulty 1
- 0x03 Myu
- 0x04 Bot

### Difficulty 2
- 0x06 Slow Magic Stealing Skull
- 0x0A Blue Skull Head
- 0x0C Rathead
- 0x11 Rope (jumping only)
- 0x1F Red Stalfos

### Difficulty 3
- 0x07 Orange Moa
- 0x0B Rathead Generator
- 0x0E Fast Magic Stealing Skull
- 0x10 Bago Bago
- 0x18 Orange Iron Knuckle
- 0x1C Wolf Head
- 0x23 Blue Stalfos

### Difficulty 4
- 0x19 Red Iron Knuckle
- 0x1B Wolf Head Generator
- 0x1D Mago
- 0x1E Hammer Thrower

### Difficulty 5
- 0x1A Blue Iron Knuckle

## Palaces 3, 4, 6 (Set 6)

### Difficulty 1
- 0x03 Myu
- 0x04 Bot

### Difficulty 2
- 0x06 Slow Magic Stealing Skull
- 0x0A Blue Skull Head
- 0x0C Rathead
- 0x11 Rope

### Difficulty 3
- 0x07 Orange Moa
- 0x0B Rathead Generator
- 0x0E Fast Magic Stealing Skull
- 0x10 Flame
- 0x18 Orange Iron Knuckle
- 0x1C Wolf Head
- 0x1E Red Stalfos Knight

### Difficulty 4
- 0x19 Red Iron Knuckle
- 0x1B Wolf Head Generator
- 0x1D Wizrobe
- 0x23 Blue Stalfos Knight

### Difficulty 5
- 0x1A Blue Iron Knuckle
- 0x1F Doomknocker

## Great Palace (Set 7)

### Difficulty 1
- 0x03 Myu
- 0x04 Blue Bot
- 0x05 Red Bit
- 0x07 Ache

### Difficulty 2
- 0x14 Slow Magic Stealing Skull
- 0x16 Orange Skull Head

### Difficulty 3
- 0x06 Moa
- 0x0A Acheman
- 0x10 Fire Bago Bago
- 0x11 Fire Rope (jumping only)
- 0x15 Fast Magic Stealing Skull

### Difficulty 4
- 0x0F Fire Bago Bago Generator
- 0x12 Fire Rope (moving and jumping)
- 0x17 Large Magic Stealing Skull
- 0x1E King Bot

### Difficulty 5
- 0x19 Red Dreadhawk (Fokka)
- 0x1A Blue Dreadhawk (Fokka)
- 0x1D Firebird (Fokkeru)

## Progression Mapping

| Normalized Progress | Maximum Difficulty |
|---------------------|--------------------|
| 0%–20%              | 1                  |
| 20%–40%             | 2                  |
| 40%–60%             | 3                  |
| 60%–80%             | 4                  |
| 80%–100%            | 5                  |

Thresholds are lower-inclusive and upper-exclusive,
except for the final interval.

### Expanding Pool

All enemies with a difficulty less than or equal to
the current maximum difficulty are eligible.

### Sliding Window

Enemies are eligible if their difficulty falls
between the minimum and maximum difficulty.

- Maximum = current difficulty
- Minimum = max(1, maximum - 2)

## Implementation Notes

- Difficulty rankings are provisional and subject
  to adjustment through playtesting.
- Enemy IDs are scoped to their respective sets.
- Existing enemy placement compatibility rules
  must still be respected.
- Generators are generally ranked higher than
  their individual spawned enemies.
- Spell and ability requirements should be handled
  independently of difficulty.
- Difficulty should be based on progression
  placement order rather than physical geography.