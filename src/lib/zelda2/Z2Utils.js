const { hexExtractor, extractElements, hexArrayExtractor, littleEndianConvert, extractFields } = require("../memory/HexTools");
const { getSideViewTileCode, getSideViewFloorMask, getSideViewExtraLayer } = require("./Z2Graphics");
const { readEnemyList, readStrongEnemyList } = require("./Z2Enemies");
const { LARGE_OBJECT_SETS, SMALL_OBJECTS, ENEMY_MAPPINGS } = require("./Z2Data");
const { 
    toFileAddr,
    WEST_HYRULE_LOCATION_MAPPINGS, 
    WEST_HYRULE_MAP_VANILLA_OFFSET, 
    WEST_HYRULE_MAP_RANDO_OFFSET, 
    EAST_HYRULE_MAP_VANILLA_OFFSET, 
    EAST_HYRULE_MAP_RANDO_OFFSET, 
    EAST_HYRULE_LOCATION_MAPPINGS, 
    WEST_HYRULE_OVERWORLD_SPRITE_MAPPING, 
    EAST_HYRULE_OVERWORLD_SPRITE_MAPPING,
    LEVEL_HEADER_MAPPING,
    MAP_POINTER_BANK_OFFSETS1,
    MAP_POINTER_BANK_OFFSETS2,
    LEVEL_OBJECT,
    LEVEL_OBJECT_3B,
    LEVEL_EXITS_BANK_OFFSETS1,
    LEVEL_EXITS_BANK_OFFSETS2,
    LEVEL_EXITS_MAPPING,
    DEATH_MOUNTAIN_LOCATION_MAPPINGS,
    MAZE_ISLAND_LOCATION_MAPPINGS,
    DEATH_MOUNTAIN_MAP_VANILLA_OFFSET,
    DEATH_MOUNTAIN_MAP_RANDO_OFFSET,
    MAZE_ISLAND_MAP_VANILLA_OFFSET,
    MAZE_ISLAND_MAP_RANDO_OFFSET,
    MAZE_ISLAND_OVERWORLD_SPRITE_MAPPING,
    DEATH_MOUNTAIN_OVERWORLD_SPRITE_MAPPING,
    TEXT_DATA_OFFSET,
    TEXT_DATA_LENGTH,
    BACKMAP_POINTER_BANK_OFFSETS,
    WEST_HYRULE_OVERWORLD_EXTENDED_SPRITE_MAPPING,
    EAST_HYRULE_OVERWORLD_EXTENDED_SPRITE_MAPPING,
    DEATH_MOUNTAIN_OVERWORLD_EXTENDED_SPRITE_MAPPING,
    MAZE_ISLAND_OVERWORLD_EXTENDED_SPRITE_MAPPING,
    ENEMY_HEADER_MAPPING,
    ENEMY_DATA_MAPPING} = require("./Z2MemoryMappings");

export const WIDTH_OF_SCREEN  = 16;
export const HEIGHT_OF_SCREEN = 16;

export const ITEM_MAP      = ["candle", "glove", "raft", "boots", "recorder", "cross", "hammer", "magic key", "key", "", "50p bag", "100p bag", "200p bag", "500p bag", "magic container", "heart container", "blue jar", "red jar", "1up", "child", "trophy", "medicine"];

export const OVERWORLD_SPRITE_SYMBOLS = [
    {name: "Town", c: "T", color: "white", backgroundColor: "red"},
    {name: "Cave", c: " ", color: "white", backgroundColor: "black"},
    {name: "Palace", c: "P", color: "white", backgroundColor: "red"},
    {name: "Bridge", c: "=", color: "black", backgroundColor: "yellow"},
    {name: "Desert", c: " ", color: "white", backgroundColor: "sandybrown"},
    {name: "Grass", c: " ", color: "white", backgroundColor: "lightgreen"},
    {name: "Forest", c: " ", color: "white", backgroundColor: "green"},
    {name: "Swamp", c: "~", color: "white", backgroundColor: "purple"},
    {name: "Cemetary", c: "+", color: "white", backgroundColor: "purple"},
    {name: "Road", c: " ", color: "white", backgroundColor: "peachpuff"},
    {name: "Lava", c: " ", color: "white", backgroundColor: "crimson"},
    {name: "Mountains", c: "^", color: "white", backgroundColor: "brown"},
    {name: "Water", c: "~", color: "white", backgroundColor: "blue"},
    {name: "Shallow Water", c: "~", color: "white", backgroundColor: "lightblue"},
    {name: "Boulder", c: "O", color: "white", backgroundColor: "brown"},
    {name: "Spider", c: "*", color: "white", backgroundColor: "red"}
]

export const OVERWORLD_SPRITE_SYMBOLS_ASCII = [
    "T",
    "C",
    "P",
    "=",
    ".",
    ",",
    ":",
    "s",
    "+",
    " ",
    ">",
    "^",
    "~",
    "~",
    "O",
    "*"
]

export const Z2_TO_STR_CHARACTER_MAP = 
{
    0x32: '*', 
    0x34: '?', 
    0x36: '!', 
    0x9C: ',', 
    0xCE: '/', 
    0xCF: '.', 
    0xF7: 'l', 
    0xF8: 't', 
    0xF9: 'm', 
    0xFC: 'x', 
    0xFD: '\n', 
    0xFE: '\n', 
    0xF4: ' ', 
    0xF5: ' '
};


const STR_TO_Z2_CHARACTER_MAP = {
    '*': 0x32,
    '?': 0x34,
    '!': 0x36,
    ',': 0x9C,
    '/': 0xCE,
    '.': 0xCF,
    '0': 0xD0,
    '1': 0xD1,
    '2': 0xD2,
    '3': 0xD3,
    '4': 0xD4,
    '5': 0xD5,
    '6': 0xD6,
    '7': 0xD7,
    '8': 0xD8,
    '9': 0xD9,
    'A': 0xDA,
    'B': 0xDB,
    'C': 0xDC,
    'D': 0xDD,
    'E': 0xDE,
    'F': 0xDF,
    'G': 0xE0,
    'H': 0xE1,
    'I': 0xE2,
    'J': 0xE3,
    'K': 0xE4,
    'L': 0xE5,
    'M': 0xE6,
    'N': 0xE7,
    'O': 0xE8,
    'P': 0xE9,
    'Q': 0xEA,
    'R': 0xEB,
    'S': 0xEC,
    'T': 0xED,
    'U': 0xEE,
    'V': 0xEF,
    'W': 0xF0,
    'X': 0xF1,
    'Y': 0xF2,
    'Z': 0xF3,
    ' ': 0xF4,
    'l': 0xF7,
    '†': 0xF8,
    'm': 0xF9,
    'x': 0xFC,
    '\n': 0xFD,
    '\0': 0xFF
}

export const DRAWING_OP = {
    0xD: "CHANGE FLOOR LEVEL",
    0xE: "SKIP",
    0xF: "EXTRA OBJECT"
}

export const SUB_OP_MAP = {
    F: "FLOOR",
    C: "CEILING",
    W: "WALL"
}

export const printSpriteMap = (mapObject) => {
    if (typeof process !== 'undefined') {
        let i = 0;
        for (let sprite of mapObject) {
            for (let j = 0; j < sprite.length + 1; j++) {
                if (i++ % 64 === 0) {
                    console.log();
                }
        
                let c = OVERWORLD_SPRITE_SYMBOLS_ASCII[sprite.type];
                process.stdout.write(c ? c : ' ');
            }
        }
        console.log();
    }
}

export const readUint16 = (buffer, offset) => {
    let bytes = buffer.slice(offset, offset + 2);
    return littleEndianConvert(bytes);
}

export const printDebugMap = (mapObject) => {
    if (typeof process !== 'undefined') {
        let legend = {};
        Object.keys(mapObject).forEach((key, index) => {
            legend[key] = index;
        })

        console.box("Legend");
        console.table(legend);

        console.log();
        for (let y = 0; y < 82; y++) {
            for (let x = 0; x < 82; x++) {
                let found = Object.keys(mapObject).find(key => {
                    return mapObject[key].x === x && mapObject[key].y - 29 === y
                });
        
                if (Object.keys(mapObject).includes(found)) {
                    process.stdout.write(legend[found].toString().padStart(2, "0"));
                } else {
                    process.stdout.write("  ");
                }
            }
            console.log("\n");
        }
        console.log();
    }
}

export const extractWestHyruleMapLocations = (buffer) => {
    return hexExtractor(WEST_HYRULE_LOCATION_MAPPINGS, buffer)[0];
}

export const extractEastHyruleMapLocations = (buffer) => {
    return hexExtractor(EAST_HYRULE_LOCATION_MAPPINGS, buffer)[0];
}

export const extractDeathMountainMapLocations = (buffer) => {
    return hexExtractor(DEATH_MOUNTAIN_LOCATION_MAPPINGS, buffer)[0];
}

export const extractMazeIslandMapLocations = (buffer) => {
    return hexExtractor(MAZE_ISLAND_LOCATION_MAPPINGS, buffer)[0];
}

export const extractWestHyruleSpriteMap = (buffer, mode) => {
    let spriteMapping = WEST_HYRULE_OVERWORLD_SPRITE_MAPPING;
    let offset = WEST_HYRULE_MAP_VANILLA_OFFSET;
    if (mode === "RANDO") {
        offset = WEST_HYRULE_MAP_RANDO_OFFSET;
        spriteMapping = WEST_HYRULE_OVERWORLD_EXTENDED_SPRITE_MAPPING
    }
    return extractElements(spriteMapping, buffer, offset);
}

export const extractEastHyruleSpriteMap = (buffer, mode) => {
    let spriteMapping = EAST_HYRULE_OVERWORLD_SPRITE_MAPPING;
    let offset = EAST_HYRULE_MAP_VANILLA_OFFSET;
    if (mode === "RANDO") {
        offset = EAST_HYRULE_MAP_RANDO_OFFSET;
        spriteMapping = EAST_HYRULE_OVERWORLD_EXTENDED_SPRITE_MAPPING
    }
    return extractElements(spriteMapping, buffer, offset);
}

export const extractDeathMountainSpriteMap = (buffer, mode) => {
    let spriteMapping = DEATH_MOUNTAIN_OVERWORLD_SPRITE_MAPPING;
    let offset = DEATH_MOUNTAIN_MAP_VANILLA_OFFSET;
    if (mode === "RANDO") {
        offset = DEATH_MOUNTAIN_MAP_RANDO_OFFSET;
        spriteMapping = DEATH_MOUNTAIN_OVERWORLD_EXTENDED_SPRITE_MAPPING;
    }
    return extractElements(spriteMapping, buffer, offset);
}

export const extractMazeIslandSpriteMap = (buffer, mode) => {
    let spriteMapping = MAZE_ISLAND_OVERWORLD_SPRITE_MAPPING;
    let offset = MAZE_ISLAND_MAP_VANILLA_OFFSET;
    if (mode === "RANDO") {
        offset = MAZE_ISLAND_MAP_RANDO_OFFSET;
        spriteMapping = MAZE_ISLAND_OVERWORLD_EXTENDED_SPRITE_MAPPING;
    }
    return extractElements(spriteMapping, buffer, offset);
}

export const extractSideViewMapData = (buffer) => {
    let mapSets = [];
    for (let bank = 0; bank < 5; bank++) {
        let maps = [];
        let offset = MAP_POINTER_BANK_OFFSETS1[bank];
        for (let i = 0; i < 63; i++, offset += 0x2) {
            let mapPointer = readUint16(buffer, offset);
            mapPointer = toFileAddr(mapPointer, bank + 1);

            let header = extractFields(LEVEL_HEADER_MAPPING, buffer, mapPointer);
            let levelElements = [];
            let read = 0x4;
            while (read < header.sizeOfLevel) {
                let levelObject = extractFields(LEVEL_OBJECT, buffer, mapPointer + read);
                if (levelObject.objectNumber === 0xF && levelObject.yPosition < 13) {
                    levelObject = extractFields(LEVEL_OBJECT_3B, buffer, mapPointer + read);
                    read += 3;
                } else {
                    read += 2;
                }
                levelElements.push(levelObject);
            }
            maps.push({header, levelElements, mapSetNumber: mapSets.length, offset: mapPointer});
        }

        mapSets.push(maps);

        if (bank === 2 || bank === 4) {
            continue;
        }
        
        maps = [];
        offset = MAP_POINTER_BANK_OFFSETS2[bank];
        for (let i = 0; i < 63; i++, offset += 0x2) {
            let mapPointer = readUint16(buffer, offset);
            mapPointer = toFileAddr(mapPointer, bank + 1);
            
            let header = extractFields(LEVEL_HEADER_MAPPING, buffer, mapPointer);
            let levelElements = [];
            let read = 0x4;
            while (read < header.sizeOfLevel) {
                let levelObject = extractFields(LEVEL_OBJECT, buffer, mapPointer + read);
                if (levelObject.objectNumber === 0xF && levelObject.yPosition < 0xd) {
                    levelObject = extractFields(LEVEL_OBJECT_3B, buffer, mapPointer + read);
                    read += 3;
                } else {
                    read += 2;
                }
                levelElements.push(levelObject);
            }
            maps.push({header, levelElements, mapSetNumber: mapSets.length, offset: mapPointer});
        }

        mapSets.push(maps);
    }

    return mapSets;
}

export const extractMapEnemyData = (buffer) => {
    const invalid = [];
    const mapEnemies = Array.from({length: 8}, (_, mapSetNumber) =>
        Array.from({length: 63}, (_, mapNumber) => {
            const weakList = readEnemyList(buffer, mapSetNumber, mapNumber);
            const {offset, size, invalidReason} = weakList;
            const readRecords = (start, length) => {
                const records = [];
                for (let read = 1; read < length; read += 2) {
                    const enemy = extractFields(ENEMY_DATA_MAPPING, buffer, start + read);
                    enemy.x = (enemy.xUpper << 4) + enemy.xLower;
                    Object.assign(enemy, ENEMY_MAPPINGS[mapSetNumber][enemy.enemyNumber]);
                    records.push(enemy);
                }
                return records;
            };
            let enemies = [];
            let strongEnemies = [];
            if (invalidReason) {
                invalid.push(`${mapSetNumber}:${mapNumber} (${invalidReason})`);
            } else {
                enemies = readRecords(offset, size);
                const strongList = readStrongEnemyList(buffer, mapSetNumber, weakList);
                if (strongList) strongEnemies = readRecords(strongList.offset, strongList.size);
            }
            return {
                header: invalidReason ? {sizeOfEnemy: 0} : extractFields(ENEMY_HEADER_MAPPING, buffer, offset),
                enemies, strongEnemies, mapSetNumber, offset, invalidReason
            };
        })
    );
    if (invalid.length) console.warn(`Ignored invalid enemy lists: ${invalid.join(", ")}`);
    return mapEnemies;
}

export const extractBackMapData = (buffer) => {
    let mapSets = [];
    for (let bank = 0; bank < 5; bank++) {
        let maps = [];
        let offset = BACKMAP_POINTER_BANK_OFFSETS[bank];
        for (let i = 0; i < 7; i++, offset += 0x2) {
            let mapPointer = readUint16(buffer, offset);
            if (mapPointer < 0x8000 || mapPointer >= 0xc000) {
                maps.push(null);
                continue;
            }
            mapPointer = toFileAddr(mapPointer, bank + 1);

            let header = extractFields(LEVEL_HEADER_MAPPING, buffer, mapPointer);
            let levelElements = [];
            let read = 0x4;
            while (read < header.sizeOfLevel) {
                let levelObject = extractFields(LEVEL_OBJECT, buffer, mapPointer + read);
                if (levelObject.objectNumber === 0xF && levelObject.yPosition < 13) {
                    levelObject = extractFields(LEVEL_OBJECT_3B, buffer, mapPointer + read);
                    read += 3;
                } else {
                    read += 2;
                }
                levelElements.push(levelObject);
            }
            maps.push({header, levelElements, mapSetNumber: [0, 2, 4, 5, 7][bank], offset: mapPointer});
        }

        mapSets.push(maps);
    }

    return mapSets;
}

export const extractLevelExits = (buffer) => {
    let mapSets = [];
    for (let bank = 0; bank < 5; bank++) {
        let offset = LEVEL_EXITS_BANK_OFFSETS1[bank];
        let newBank = hexArrayExtractor(LEVEL_EXITS_MAPPING, buffer, 63, offset);

        if (bank < 2) {
            newBank = newBank.map((levelEntry, mapNumber) => {
                if (mapNumber < 29) {
                    return {...levelEntry, editable: true};
                } else {
                    return {...newBank[0], editable: true};
                }
            });
        }

        mapSets.push(newBank);

        if (bank === 2 || bank === 4) {
            continue;
        }
        
        offset = LEVEL_EXITS_BANK_OFFSETS2[bank];
        newBank = hexArrayExtractor(LEVEL_EXITS_MAPPING, buffer, 63, offset);

        if (bank < 2) {
            newBank = newBank.map((levelEntry, mapNumber) => {
                if (mapNumber < 29) {
                    return {...levelEntry, editable: true};
                } else {
                    return {...newBank[0], editable: true};
                }
            });
        }

        mapSets.push(newBank);
    }

    return mapSets;
}

export const combineLevelData = (sideViewMapSets, levelExits, enemyData) => {
    return sideViewMapSets.map((sideViewMapSet, i) => {
        return createLevelData(sideViewMapSet, levelExits[i], enemyData[i]);
    });
}

export const createLevelData = (sideViewMapSet, levelExits, enemyData) => {
    return sideViewMapSet.map((sideViewMap, i) => {
        let exits = levelExits[i];
        let enemies = enemyData[i];
        return {
            ...sideViewMap,
            enemyData: enemies,
            exits
        };
    });
}

export const z2BytesToString = (bytes) => {
    let text = "";
    for (let offset = 0; offset < bytes.length && bytes[offset] !== 0xFF; offset++) {
        let h = bytes[offset];
        let c = "";
        if (h >= 0xD0 && h <= 0xD9) {
            c = h - 0xD0;
        } else if (h >= 0xDA && h <= 0xF3) {
            c = String.fromCharCode('A'.charCodeAt(0) + (h - 0xDA));
        }else {
            c = Z2_TO_STR_CHARACTER_MAP[h];
        }

        text += c;
    }

    return text;
}

export const stringToZ2Bytes = (s) => {
    let bytes = [];
    for (let i = 0; i < s.length; i++) {
        bytes.push(STR_TO_Z2_CHARACTER_MAP[s.charAt(i)]);
    }
    return bytes;
}

export const extractTextData = (buffer) => {
    let texts = [];
    let text = "";
    let startingOffset = TEXT_DATA_OFFSET;
    for (let offset = TEXT_DATA_OFFSET; offset < TEXT_DATA_OFFSET + TEXT_DATA_LENGTH; offset++) {
        if (buffer[offset] === 0xFF) {
            texts.push({text, offset: startingOffset, size: offset - startingOffset});
            text = "";
            startingOffset = offset + 1;
            continue;
        }

        let h = buffer[offset];
        let c = "";
        if (h >= 0xD0 && h <= 0xD9) {
            c = h - 0xD0;
        } else if (h >= 0xDA && h <= 0xF3) {
            c = String.fromCharCode('A'.charCodeAt(0) + (h - 0xDA));
        }else {
            c = Z2_TO_STR_CHARACTER_MAP[h];
        }

        text += c;
    }

    return texts;
}

export const extractTextDataFromOffset = (rom, offset) => {
    let text = "";
    for (; rom[offset] !== 0xFF; offset++) {
        let h = rom[offset];
        let c = "";
        if (h >= 0xD0 && h <= 0xD9) {
            c = h - 0xD0;
        } else if (h >= 0xDA && h <= 0xF3) {
            c = String.fromCharCode('A'.charCodeAt(0) + (h - 0xDA));
        }else {
            c = Z2_TO_STR_CHARACTER_MAP[h];
        }

        text += c;
    }
    return text;
}

export const debugMap = (mapSets, mapSetNumber, mapNumber) => {
    let mapSet = mapSets[mapSetNumber];
    let level = mapSet[mapNumber];
    console.box("MAP " + mapSetNumber + "-" + mapNumber);
    console.box("HEADER");
    console.table(level.header);
    console.box("METADATA");
    console.table({mapSetNumber: level.mapSetNumber});
    console.box("DATA");
    console.log("OFFSET: 0x" + level.offset.toString(16));
    console.table(level.levelElements.map((element) => {
        let {objectNumber, yPosition} = element;
        let originalObjectNumber = objectNumber;
        let object = "unknown";
        let size = 1;
        if (yPosition === 0xD) {
            object = "CHANGE FLOOR POSITION";
        } else if (yPosition === 0xE) {
            object = "SKIP";
        } else if (yPosition === 0xF) {
            object = "Extra Object";
        } else {
            if (objectNumber === 0xF && yPosition < 13) {
                object = "Collectible Object";
            } else if (objectNumber > 0xF) {
                size = objectNumber & 0b00001111;
                objectNumber = objectNumber >> 4;
                let {name, type, width, height} = LARGE_OBJECT_SETS[mapSetNumber][level.header.objectSet][objectNumber];
                object = `${name} [${type}] ${width}X${height}`;
            } else if (objectNumber <= 0xF) {
                let {name, type, width, height} = SMALL_OBJECTS[mapSetNumber][objectNumber];
                object = `${name} [${type}] ${width}X${height}`;
            }
        }
        return {
            ...element,
            objectNumber: "0x" + originalObjectNumber.toString(16),
            object,
            size
        }
    }));
}

export const debugLevelExits = (mapSets, mapSetNumber, mapNumber) => {
    let mapSet = mapSets[mapSetNumber];
    let level = mapSet[mapNumber];
    console.box("MAP " + mapSetNumber + "-" + mapNumber);
    console.table(level);
}

export const debugMapBank = (banks, mapSetNumber) => {
    let levels = banks[mapSetNumber];
    levels.forEach((mapNumber) => {
        debugMap(banks, mapSetNumber, mapNumber);
    });
}

export const getFloorPosition = (floorLevel) => {
    if (floorLevel >= 0 && floorLevel <= 7) {
        return [floorLevel + 2, 'F'];
    } else if (floorLevel > 7 && floorLevel <= 14) {
        return [floorLevel - 6, 'C'];
    } else {
        return [15, 'W'];
    }
}

export const SIDE_VIEW_WIDTH = 64;
export const SIDE_VIEW_HEIGHT = 13;

const FLOOR_MASKS = [
    0xc1, 0x83, 0xc1, 0x87, 0xc1, 0x8f, 0xc1, 0x9f,
    0xc1, 0xbf, 0xc1, 0x7f, 0xc3, 0xff, 0xc7, 0xff,
    0xe0, 0x03, 0xf0, 0x03, 0xf8, 0x03, 0xfc, 0x03,
    0xfe, 0x83, 0xff, 0xc3, 0xff, 0xe3, 0xff, 0xff
];

export const drawMap = (level, backMaps, steps = -1, graphics) =>
    drawSideViewScene(level, backMaps, steps, graphics);

export const getSideViewFallExits = (level, mapBuffer) => {
    // $CF60 indexes the same four connection bytes by Link's screen for falls.
    const slots = ["leftExit", "downExit", "upExit", "rightExit"];
    // The 2-tile elevator always fills its shaft, so the open shaft bottom is not a pit.
    const shaft = new Set();
    mapBuffer.forEach((block, index) => {
        if (block?.name === "elevator") [0, 1].forEach(offset => shaft.add(index % 64 + offset));
    });
    return slots.slice(0, level.header.widthOfLevelInScreens + 1).flatMap((slot, screen) => {
        const exit = level.exits[slot];
        if (exit.mapNumber === 63 || (exit.mapNumber === 0 && exit.xCoord === 0)) return [];
        for (let x = screen * 16; x < (screen + 1) * 16; x++) {
            if (shaft.has(x)) continue;
            let block = mapBuffer[12 * 64 + x];
            while (block && "spriteUnderlay" in block) block = block.spriteUnderlay;
            if (!block || block.clear || block.breakable || block.collapsing) {
                return [{ ...exit, screen, slot }];
            }
        }
        return [];
    });
};

const drawSideViewScene = (level, backMaps, steps, graphics, baseMap, includeExtra = true) => {
    const bank = [0, 0, 1, 1, 2, 3, 3, 4][level.mapSetNumber];
    const largeObjects = LARGE_OBJECT_SETS[level.mapSetNumber][level.header.objectSet || 0];
    const smallObjects = SMALL_OBJECTS[level.mapSetNumber];
    const initialTile = level.header.groundTiles === 0 ? 0x42 : 0x40;
    const map = baseMap || Array.from({ length: SIDE_VIEW_WIDTH * SIDE_VIEW_HEIGHT }, () =>
        initialTile === 0x40 ? null : { name: "", clear: true, tileCode: initialTile });
    const plot = (x, y, block) => {
        if (x < 0 || x >= SIDE_VIEW_WIDTH || y < 0 || y >= SIDE_VIEW_HEIGHT) return;
        const code = graphics ? getSideViewTileCode(graphics, level, block, x, y) : block.tileCode;
        if (block.transparentTileCode !== undefined && code === block.transparentTileCode) return;
        const spriteOnly = code === null && (block.collectable || block.locked || block.name === "elevator");
        map[y * SIDE_VIEW_WIDTH + x] = graphics ? {
            ...block, tileCode: code,
            ...(spriteOnly ? { spriteUnderlay: map[y * SIDE_VIEW_WIDTH + x] || null } : {})
        } : block;
    };
    const rectangle = (x, y, width, height, block, tileAt) => {
        for (let row = 0; row < height; row++) {
            for (let col = 0; col < width; col++) {
                plot(x + col, y + row, {
                    ...block, originX: x, originY: y,
                    ...(tileAt ? tileAt(col, row) : {})
                });
            }
        }
    };
    let cursor = 0;
    const elements = level.levelElements.map(element => {
        cursor = element.yPosition === 0xe ? (element.advanceCursor & 3) * 16 : cursor + element.advanceCursor;
        return { ...element, x: cursor };
    });

    // The engine composes one background, then foreground terrain, then objects.
    if (backMaps && level.header.backMap > 0) {
        const background = backMaps[bank]?.[level.header.backMap - 1];
        if (!background) throw new Error(`Missing side-view background ${bank}:${level.header.backMap}`);
        drawSideViewScene({ ...background, mapSetNumber: level.mapSetNumber }, null, -1, graphics, map, false);
    }

    let floor = level.header.initialFloorPosition;
    let noCeiling = level.header.noCeiling;
    const terrainChanges = elements.filter((element, index) =>
        element.yPosition === 0xd && (steps < 0 || index <= steps));
    let change = 0;
    for (let x = 0; x < SIDE_VIEW_WIDTH; x++) {
        while (change < terrainChanges.length && terrainChanges[change].x <= x) {
            const command = terrainChanges[change++];
            floor = command.objectNumber & 15;
            noCeiling = command.objectNumber & 0x80;
        }
        for (let y = 0; y < SIDE_VIEW_HEIGHT; y++) {
            if (noCeiling && y < 2) continue;
            const half = y < 6 ? 0 : 1;
            const mask = graphics ? getSideViewFloorMask(graphics, floor, half) : FLOOR_MASKS[floor * 2 + half];
            // Each mask is six overlapping 3-bit windows, not six solid/empty bits.
            const terrainIndex = y === 12 ? 8 : (mask >> (5 - y % 6)) & 7;
            const empty = [0, 1, 4, 5].includes(terrainIndex);
            const block = { name: empty ? "" : y < 6 ? "ceiling" : "floor", solid: !empty, clear: empty, terrainIndex };
            const code = graphics ? getSideViewTileCode(graphics, level, block, x, y) : empty ? initialTile : 0;
            const existing = map[y * SIDE_VIEW_WIDTH + x];
            const existingCode = existing?.tileCode ?? 0x40;
            if (y !== 12 && (code === 0x40 || (code === 0x42 && existingCode !== 0x40))) continue;
            plot(x, y, block);
        }
    }
    const selector = ((level.header.reserved1 || 0) << 2) | ((level.header.grass || 0) << 1) | (level.header.bushes || 0);
    const extra = graphics ? getSideViewExtraLayer(graphics, level.header) :
        { row: [0, 9, 10, 2, 0, 0, 0, 0][selector], tileCode: [0x40, 0x83, 0x84, 0x4c, 0x40, 0x40, 0x40, 0x40][selector] };
    if (includeExtra && extra.tileCode !== 0x40) {
        rectangle(0, extra.row, SIDE_VIEW_WIDTH, 1, {
            name: selector === 1 ? "grass" : selector === 2 ? "bushes" : "background trees",
            tileCode: extra.tileCode
        });
    }

    for (const [step, element] of elements.entries()) {
        if (steps >= 0 && step > steps) break;
        let { x, yPosition: y, objectNumber: object, collectableObjectNumber } = element;
        if (y === 0xd || y === 0xe) continue;
        const size = object & 15;
        if (y === 0xf) {
            const special = object >> 4;
            if (bank === 2) {
                if (special === 0 && size <= 9) {
                    if (size < 4) {
                        rectangle(x, 2, 3, 9, { name: "portal wall", transparentTileCode: 0x44 }, (col, row) =>
                            ({ tileAddress: 0x81fc + [0x1a, 0x35, 0x50, 0x6b][size] - col * 9 - row }));
                    } else if (size === 4) {
                        rectangle(x, 9, 2, 3, { name: "fireplace" },
                            (col, row) => ({ tileAddress: 0x82c9 + 5 - col * 3 - row }));
                    } else if (size === 5) {
                        rectangle(x, 9, 5, 2, { name: "fountain" },
                            (col, row) => ({ tileAddress: 0x9c28 + 9 - row * 5 - col }));
                    } else if (size === 6) {
                        rectangle(x, 9, 1, 2, { name: "sign" }, (col, row) => ({ tileCode: row ? 0xe4 : 0xe3 }));
                    } else if (size >= 7) {
                        rectangle(x, 9, 1, 1, { name: "grave decoration", tileAddress: 0x9ca9 + size - 7 });
                    }
                } else if (special === 1) {
                    rectangle(x, 10, size + 1, 1, { name: "bushes", tileCode: 0x45 });
                } else if (special === 2) {
                    rectangle(x, 4, 3, size + 1, { name: "background wall" },
                        col => ({ tileAddress: 0x8337 + 2 - col }));
                } else if (special === 3 || special === 4) {
                    for (let row = 0; row < 3; row++) {
                        rectangle(x + (special === 3 ? row : 0), 2 + row,
                            special === 3 ? size + 1 : ((size - row) & 15) + 1, 1,
                            { name: "indoor ceiling", tileCode: 0x44 });
                    }
                } else if (special === 6 || special === 7) {
                    if (special === 6) {
                        rectangle(x, 10, size + 1, 3, { name: "bridge water" },
                            (col, row) => ({ tileAddress: 0x8363 + 2 - row }));
                    } else {
                        rectangle(x, 11, size + 1, 2, { name: "water" },
                            (col, row) => ({ tileCode: row ? 0x92 : 0x40 }));
                    }
                } else {
                    rectangle(x, 10, 1, 1, { name: "town sprite", tileCode: null });
                }
            } else if ((bank < 2 && special === 2) || (bank >= 3 && special >= 1 && special <= 4)) {
                const top = bank === 3 ? 11 : 10;
                rectangle(x, top, size + 1, 13 - top, { name: "lava" },
                    (col, row) => ({ tileCode: bank < 2 ? (row ? 0x89 : 0x80) : (row ? 0x84 : 0x83) }));
            } else if (bank < 2 && special === 1) {
                for (let row = 0; row < (size === 0 ? 17 : size + 1); row++) {
                    plot(x, (15 + row) & 15, {
                        name: "special column", kind: "large", objectNumber: 16, type: "tall",
                        height: 1, originY: row === 0 ? 15 : -1
                    });
                }
            } else if (bank < 2 && (special === 3 || special === 4)) {
                if (special === 3) {
                    rectangle(x, 9 - size, 1, size + 1, { name: "cactus" },
                        (col, row) => ({ tileCode: row ? 0x47 : 0x46 }));
                } else {
                    rectangle(x, 8, 1, 2, { name: "cactus with stem" },
                        (col, row) => ({ tileCode: row ? 0x49 : 0x48 }));
                }
            } else {
                rectangle(x, 10, 1, 1, { name: special === 5 ? "elevator" : "special object", tileCode: null });
            }
            continue;
        }
        if (object === 0xf) {
            plot(x, y, { name: ITEM_MAP[collectableObjectNumber], collectable: true, tileCode: null });
        } else if (object > 0xf) {
            object >>= 4;
            if (bank === 1 && object === 1) {
                for (let col = x; col < SIDE_VIEW_WIDTH; col++) {
                    const top = (col >> 4) === (x >> 4) ? y : 3;
                    rectangle(col, top, 1, size === 0 ? 17 : size + 1, {
                        name: "palisade", kind: "large", objectNumber: 14, type: "tall", height: 1
                    });
                }
                continue;
            }
            const definition = largeObjects[object];
            const block = { ...definition, kind: "large", objectNumber: object, size };
            if (bank === 2 && object >= 10 && object <= 12) {
                for (let row = y; row < 10; row += 3) rectangle(x, row, 1, 2, block);
                continue;
            }
            const width = definition.type === "wide" ? size + 1 : definition.width;
            let height = definition.type === "tall" ? size + 1 : definition.height;
            if (definition.toGround) height = Math.max(1, (bank === 2 ? 11 : 13) - y);
            const pairedColumn = (bank < 2 && object >= 14) ||
                (bank === 3 && object >= 12 && object <= 14) || (bank === 4 && object === 15);
            if (pairedColumn && size === 0) height = 17;
            rectangle(x, y, width, height, {
                ...block,
                ...(bank === 3 && object === 15 ? { tileCode: 0x40 } : {})
            });
        } else {
            const definition = smallObjects[object];
            if (definition.locked && bank !== 2) y = 8;
            const height = definition.toGround ? (bank === 2 ? 11 : 13) - y : definition.height;
            rectangle(x, y, definition.width, height, { ...definition, kind: "small", objectNumber: object });
        }
    }
    return map;
};

export const getItemType = (item) => {
    let itemType = "SMALL_ITEM";
    if (["CANDLE", "HANDY_GLOVE", "RAFT", "BOOTS", "RECORDER", "CROSS", "HAMMER", "MAGIC_KEY"].includes(item)) {
        itemType = "LARGE_ITEM";
    } else if (item === "BAGU_SAUCE") {
        itemType = "BAGU_SAUCE";
    }

    return itemType;
}

export const createVanillaNodeMapping = (graphData, mapData) => {
    let mapping = {};
    let template = {};
    Object.keys(graphData).forEach((nodeName, i) => {
        mapping[nodeName] = `NODE${i}`;
    });
    Object.keys(graphData).forEach((nodeName, i) => {
        let {x: x1, y: y1, map, connections} = graphData[nodeName];
        
        map = map || 0;
        connections = connections || [];

        let {x, y, mapNumber, mapSet} = mapData[map][nodeName] || {x: 0, y: 0};
        
        if (x1) {
            x = x1;
        }
        if (y1) {
            y = y1;
        }

        connections = connections.map(connection => mapping[connection]);
        template[`NODE${i}`] = {locationKey: nodeName, x, y, continent: map, mapSet, mapNumber, connections};
    });
    return template;
}

export const isExtended = (rom) => {
    return rom[0x808] === 0x7a
}

export const explore = (maps, mapSet, mapNumber, explored = []) => {
    let items = [];
    if (mapNumber === 63 || explored.includes(mapNumber)) {
        return [];
    }

    if (!maps[mapSet] || !maps[mapSet][mapNumber]) {
        return [];
    }

    let currentMap = maps[mapSet][mapNumber];
    let levelExits = currentMap.exits;

    currentMap.levelElements.forEach((levelElement) => {
        let {collectableObjectNumber, _metadata} = levelElement;
        if (collectableObjectNumber !== undefined) {
            items.push({name: ITEM_MAP[collectableObjectNumber], levelElement, number: collectableObjectNumber, mapNumber, mapSet, _metadata: _metadata["collectableObjectNumber"]});
        }
    });

    const {upExit, downExit, leftExit, rightExit} = levelExits;
    explored.push(mapNumber);

    // Explore up
    if (upExit.mapNumber > 0 || upExit.xCoord > 0) {
        items = [...items, ...explore(maps, mapSet, upExit.mapNumber, explored)];
    }
    // Explore down
    if (downExit.mapNumber > 0 || downExit.xCoord > 0) {
        items = [...items, ...explore(maps, mapSet, downExit.mapNumber, explored)];
    }
    // Explore left
    if (leftExit.mapNumber > 0 || leftExit.xCoord > 0) {
        items = [...items, ...explore(maps, mapSet, leftExit.mapNumber, explored)];
    }
    // Explore right
    if (rightExit.mapNumber > 0 || rightExit.xCoord > 0) {
        items = [...items, ...explore(maps, mapSet, rightExit.mapNumber, explored)];
    }

    return items;
}

export const getLocationByKey = (romData, locationKey) => {
    let location = [null, null];
    for (let i in romData.overworld) {
        let map = romData.overworld[i].locations;
        let found = Object.keys(map).find(key => key === locationKey);

        if (found) {
            location = [map[found], parseInt(i)];
            break;
        }
    }

    return location;
}

export const getMapByKey = (romData, locationKey) => {
    let [foundLocation, continent] = getLocationByKey(romData, locationKey);

    let {mapSet, continent: worldNumber, mapNumber} = foundLocation;
    if (mapSet === 0 && worldNumber === 0) {        // Overworld
        mapSet = continent;
    } else if (mapSet === 1 || mapSet === 2) {      // Towns
        mapSet = 4;
    } else if (mapSet > 2) {
        mapSet = mapSet + 2;                        // Palaces
    }

    return romData.sideViewMaps[mapSet][mapNumber];
}