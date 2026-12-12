import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Link } from "react-router-dom";
import { useAtom } from "jotai";
import Markdown from "react-markdown";

import { parse } from "../lib/Z2Parser";
import MapData from "../components/MapData";
import MapDisplay from "../components/MapDisplay";
import PalaceMaps from "../components/PalaceMaps";
import { cleanRomAtom, romAtom } from "../atoms/rom.atom";
import KeyValueTable from "../components/KeyValueTable";
import FileSaver from "file-saver";
import { Z2Randomizer } from "../lib/rando/Z2Randomizer";
import { TerrainGenerator } from "../lib/rando/TerrainGenerator";
import { decorateLocationTerrain, generateOverworld, generateSpecialAreas, OVERWORLD_CLIMATES, OVERWORLD_STYLES } from "../lib/rando/OverworldGenerator";
import { applySpellShuffle, describeSpellShuffle, shuffleSpells, SPELL_ORDER_ATTEMPTS, writeSpellShuffle } from "../lib/rando/SpellShuffle";
import { DEFAULT_FLAGS, formatSeedAndFlags, normalizeRandomizerOptions, parseSeedAndFlags, START_ABILITIES, START_ITEMS, START_SPELLS } from "../lib/rando/Flags";
import { startingInventoryFromFlags, writeStartingLoadout } from "../lib/rando/StartingLoadout";
import { chaosFlags, fullRandomizationFlags } from "../lib/rando/Presets";
import { applyContinentConnections, decorateConnectionSites, prepareConnectionSites, shuffleContinentConnections } from "../lib/rando/ContinentConnections";

import z2LocationMeta from "../lib/zelda2/templates/z2-location.meta";
import z2VanillaTemplate from "../lib/zelda2/templates/z2-vanilla.template";
import { RANDOMIZER_VERSION } from "../constants/RandoConstants";
import TextData from "../components/TextData";
import { toast } from "react-toastify";
import { ROM } from "../lib/rando/ROM";
import z2VanillaMap from "../lib/zelda2/templates/z2-vanilla.map";
import { enemyLevelsFromRom } from "../lib/zelda2/Z2Enemies";
import { enemyTerrainFromRom } from "../lib/zelda2/Z2EnemyTerrain";
import { enemyRoomProgress } from "../lib/zelda2/Z2EnemyProgress";
import { generateEnemyTestRom, TEST_REGIONS } from "../lib/rando/EnemyTestRom";
import { derivePalaceLogic, getPalaceAnalysis } from "../lib/zelda2/Z2PalaceAnalysis";
import { forgetVanillaRom, storeVanillaRom } from "../lib/zelda2/Z2RomStorage";
import { validateVanillaRom } from "../lib/zelda2/Z2RomValidation";
import { isExtended } from "../lib/zelda2/Z2Utils";
import { applyTileset } from "../lib/zelda2/Z2Tiles";
import { listTilesets, loadTileset, SELECTED_TILESET_KEY } from "../lib/zelda2/Z2TilesetStorage";
import TilesetPicker, { IMPORTED_TILESET, VANILLA_TILESET } from "../components/TilesetPicker";

// Subscribes on its own so analysis progress does not re-render the whole (map-heavy) home page.
const PalaceAnalysisStatus = ({ rom }) => {
  const [progress, setProgress] = useState(null);
  useEffect(() => {
    const run = getPalaceAnalysis(rom);
    const update = () => setProgress({ done: run.roomsDone(), total: run.roomsTotal, finished: run.finished });
    update();
    return run.subscribe(update);
  }, [rom]);
  if (!progress) return null;
  return (
    <p className="map-hint" role="status">
      {progress.finished
        ? <>Palace analysis ready. <Link to={`${process.env.PUBLIC_URL}/palaces`}>Details</Link></>
        : <>Analyzing palace rooms… {progress.done}/{progress.total}{" "}
          <progress value={progress.done} max={progress.total} /></>}
    </p>
  );
};

const ITEM_LABELS = {
  CANDLE: "Candle", HANDY_GLOVE: "Handy Glove", RAFT: "Raft", BOOTS: "Boots",
  RECORDER: "Flute", CROSS: "Cross", HAMMER: "Hammer", MAGIC_KEY: "Magic Key",
};
const ABILITY_LABELS = { DOWNSTAB: "Downward thrust", UPSTAB: "Upward thrust" };
const titleCase = (text) => text.charAt(0) + text.slice(1).toLowerCase();
const STARTING_NUMBERS = [
  { key: "startAttack", label: "Attack level", min: 1 },
  { key: "startMagic", label: "Magic level", min: 1 },
  { key: "startLife", label: "Life level", min: 1 },
  { key: "startHeartContainers", label: "Heart containers", min: 1 },
  { key: "startMagicContainers", label: "Magic containers", min: 4 },
];
const STARTING_SETS = [
  { key: "startItems", legend: "Items", values: START_ITEMS, label: (item) => ITEM_LABELS[item] },
  { key: "startSpells", legend: "Spells", values: START_SPELLS, label: titleCase },
  { key: "startAbilities", legend: "Sword techniques", values: START_ABILITIES, label: (ability) => ABILITY_LABELS[ability] },
];

const Home = () => {
  const [rooms, setRooms] = useState({});
  const [seed, setSeed] = useState(0);
  const [cleanRom, setCleanRom] = useAtom(cleanRomAtom);
  const [walkthrough, setWalkthrough] = useState("");
  const [completionStatus, setCompletionStatus] = useState(null);
  const [randomizer, setRandomizer] = useState(null);
  const [walkthroughExpanded, setWalkthroughExpanded] = useState(false);
  const [testEntrances, setTestEntrances] = useState([]);
  const [generatedFileName, setGeneratedFileName] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [options, setOptions] = useState(DEFAULT_FLAGS);
  // Text being typed into the seed & flags field; null shows the value built from the current settings.
  const [seedAndFlagsDraft, setSeedAndFlagsDraft] = useState(null);
  const [seedAndFlagsError, setSeedAndFlagsError] = useState(null);
  const [mode, setMode] = useState("USER");
  const [tilesetChoice, setTilesetChoice] = useState(() => {
    const saved = localStorage.getItem(SELECTED_TILESET_KEY);
    return saved && listTilesets().some(entry => entry.id === saved) ? saved : VANILLA_TILESET;
  });
  const [importedTileset, setImportedTileset] = useState(null);
  const [romData, setRomData] = useAtom(romAtom);
  const { pathname } = useLocation();

  const parseRom = (rom) => {
    setRomData(parse(rom));
  };

  const onFileLoad = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const fr = new FileReader();
    fr.addEventListener("load", async ({ target: { result } }) => {
      try {
        const bytes = new Uint8Array(result);
        if (!isExtended(bytes)) await validateVanillaRom(bytes);
        const parsed = parse(bytes);
        setRomData(parsed);
        setCleanRom(bytes);
        // Palace requirements are derived in the background so they are usually ready before randomizing.
        getPalaceAnalysis(parsed);
        setCompletionStatus(null);
        setWalkthrough("");
        setTestEntrances([]);
        setGeneratedFileName(null);
        if (!parsed.isExtendedRom) {
          try {
            await storeVanillaRom(bytes);
          } catch (error) {
            console.error("Unable to save vanilla ROM:", error);
            toast.error(`ROM loaded, but could not be saved in this browser: ${error.message}`);
          }
        }
      } catch (error) {
        console.error("Unable to load ROM:", error);
        toast.error(error.message);
      }
    });
    fr.addEventListener("error", () => toast.error("Unable to read this ROM file. Please try selecting it again."));
    fr.readAsArrayBuffer(file);
    event.target.value = "";
  };

  const randomizeRom = (generateSeed = false) => {
    let newSeed = seed;
    if (generateSeed) {
      newSeed = Math.trunc(Math.random() * (Math.pow(2, 32) - 1));
      setSeed(newSeed);
    }

    if (!Number.isInteger(newSeed) || newSeed < 0 || newSeed > 0xffffffff) {
      toast.error("Use an integer seed between 0 and 4294967295.");
      return;
    }
    if (options.purpose !== "ENEMY_TEST" && options.continentConnections === "SHUFFLED" &&
        (options.overworld !== "RANDOMIZED" || options.overworldStyle.startsWith("LEGACY_"))) {
      toast.error("Shuffled continent connections require generated maps for all four continents and a non-legacy world style.");
      return;
    }
    let sourceRom = cleanRom;
    try {
      if (tilesetChoice === IMPORTED_TILESET) {
        sourceRom = applyTileset(cleanRom, importedTileset);
      } else if (tilesetChoice !== VANILLA_TILESET) {
        const tileset = loadTileset(tilesetChoice);
        if (!tileset) throw new Error("The selected tileset is no longer saved in this browser.");
        sourceRom = applyTileset(cleanRom, tileset);
      }
    } catch (error) {
      toast.error(`Unable to use the selected tileset: ${error.message}`);
      return;
    }
    setGenerating(true);
    const adventure = options.purpose !== "ENEMY_TEST";
    const shufflePalaceItems = adventure && (options.palaceItems === "SHUFFLED" || options.palaceRooms === "SHUFFLED");
    const shufflePalaceRooms = adventure && options.palaceRooms === "SHUFFLED";
    const generate = ({ locationMeta, fallbacks, palaceItems = null, layoutFallbacks = {}, roomFallbacks = {} }) => new Promise((resolve, reject) => {
      Object.entries(fallbacks).forEach(([palace, reason]) =>
        console.warn(`${palace} uses the hand-written requirements: ${reason}`));
      Object.entries(layoutFallbacks).forEach(([palace, reason]) =>
        console.warn(`${palace} keeps its vanilla keys and items: ${reason}`));
      Object.entries(roomFallbacks).forEach(([palace, reason]) =>
        console.warn(`${palace} keeps its vanilla rooms: ${reason}`));
      if (palaceItems?.shuffled.length) console.log(`Shuffled palace keys and items: ${palaceItems.shuffled.join(", ")}`);
      if (palaceItems?.roomsShuffled?.length) console.log(`Shuffled palace rooms: ${palaceItems.roomsShuffled.join(", ")}`);
      setTimeout(() => {
        try {
          if (options.purpose === "ENEMY_TEST") {
            const { rom, entrances } = generateEnemyTestRom(sourceRom, newSeed);
            parseRom(rom);
            setTestEntrances(entrances);
            setGeneratedFileName(`Z2RA-enemy-test-${newSeed}.nes`);
            setRandomizer(null);
            setCompletionStatus(null);
            setWalkthrough("");
            resolve();
            return;
          }
          // Custom tiles go in before ROM copies sprites out of CHR, so those copies use the new art too.
          const rom = new ROM(new Uint8Array(sourceRom));
          const originalLevels = enemyLevelsFromRom(rom.romData);

          // Generated overworlds and shuffled spells occasionally leave the item logic without a way forward, so
          // those retry with a derived terrain seed and the next spell order. The result stays deterministic for the seed.
          const shuffledSpells = options.spells === "SHUFFLED";
          const shuffleConnections = options.continentConnections === "SHUFFLED";
          const OVERWORLD_ATTEMPTS = shuffledSpells || shuffleConnections ? SPELL_ORDER_ATTEMPTS : options.overworld === "RANDOMIZED" ? 5 : 1;
          let template, maps, randomizer, graph, attemptMeta, spellOrder = null, continentConnections = null, completionResult = null;
          for (let attempt = 0; attempt < OVERWORLD_ATTEMPTS; attempt++) {
            const terrainSeed = (newSeed + attempt * 0x9e3779b1) >>> 0;
            try {
              template = z2VanillaTemplate;
              maps = z2VanillaMap;
              spellOrder = shuffledSpells ? shuffleSpells(newSeed, attempt) : null;
              attemptMeta = spellOrder ? applySpellShuffle(locationMeta, spellOrder) : locationMeta;
              if (shuffleConnections) {
                continentConnections = shuffleContinentConnections(terrainSeed);
                ({ template, locationMeta: attemptMeta } = applyContinentConnections(attemptMeta, continentConnections));
              }
              if (options.overworld === "RANDOMIZED") {
                if (options.overworldStyle.startsWith("LEGACY_")) {
                  ({ template, maps } = new TerrainGenerator(terrainSeed).generateContinents(
                    options.overworldStyle === "LEGACY_ISLANDS" ? "islands" : "cellular"
                  ));
                  const special = generateSpecialAreas(terrainSeed, { sourceTemplate: template });
                  template = special.template;
                  maps[1] = special.maps[1];
                  maps[3] = special.maps[3];
                } else {
                  ({ template, maps } = generateOverworld(terrainSeed, {
                    style: options.overworldStyle,
                    climate: options.overworldClimate,
                    sourceTemplate: template,
                  }));
                  if (continentConnections) prepareConnectionSites(template, maps);
                }
              }
              randomizer = new Z2Randomizer(template, attemptMeta, originalLevels, newSeed, {
                startingInventory: startingInventoryFromFlags(options),
                difficultySmoothing: options.monsters === "RANDOMIZED" && options.difficultySmoothing === "ON",
              });
              graph = randomizer.randomizeLocationsAndItems();
              if (continentConnections) {
                completionResult = randomizer.testRandomizedROM();
                if (!completionResult.success) throw new Error("Shuffled continent connections left progression blocked.");
                decorateConnectionSites(maps, graph, continentConnections);
              }
              break;
            } catch (error) {
              if (attempt === OVERWORLD_ATTEMPTS - 1) throw error;
              console.warn(`Attempt ${attempt + 1} could not be randomized (${error.message}); retrying.`);
            }
          }
          if (spellOrder) console.log("Town spells:", describeSpellShuffle(spellOrder));
          if (options.overworld === "RANDOMIZED" && !options.overworldStyle.startsWith("LEGACY_")) {
            maps = decorateLocationTerrain(maps, graph, attemptMeta, newSeed);
          }

          // Store the randomizer instance for later testing
          setRandomizer(randomizer);

          // Randomize enemies
          let levelData = originalLevels;
          if (options.monsters === "RANDOMIZED") {
            levelData = randomizer.randomizeEnemiesAndPalaces({
              terrain: enemyTerrainFromRom(rom.romData),
              ...(options.difficultySmoothing === "ON" && {
                progress: enemyRoomProgress(graph, attemptMeta, rom.romData, palaceItems?.results),
              }),
            });
          }

          // Patch ROM
          let patchedRom = rom.patchRom(graph, maps, levelData, palaceItems, continentConnections);
          if (spellOrder) writeSpellShuffle(patchedRom, spellOrder);
          writeStartingLoadout(patchedRom, options, spellOrder);

          // Reparse ROM to display in admin tools
          parseRom(patchedRom);
          setTestEntrances([]);
          setGeneratedFileName(`Z2RA${newSeed}.nes`);

          // Automatically test ROM completability
          try {
            const testResult = completionResult ?? randomizer.testRandomizedROM();
            setCompletionStatus(testResult);
            setWalkthrough(testResult.walkthrough);
          } catch (error) {
            console.error("Error testing ROM:", error);
            setCompletionStatus({
              success: false,
              error: "Failed to test ROM completability",
              completedPalaces: 0,
              totalPalaces: 7,
            });
          }

          resolve();
        } catch (e) {
          console.error(e);
          reject(e);
        }
      }, 500);
    });
    toast.promise(
      (adventure
        ? derivePalaceLogic(cleanRom, z2LocationMeta, { shuffleItems: shufflePalaceItems, shuffleRooms: shufflePalaceRooms, seed: newSeed }).then(generate)
        : generate({ locationMeta: z2LocationMeta, fallbacks: {} })
      ).finally(() => setGenerating(false)),
      {
        pending: adventure && !getPalaceAnalysis(cleanRom).finished
          ? "Finishing palace analysis, then randomizing..."
          : "Randomizing ROM...",
        success:
          "Randomization Successful!  Click 'Download Current ROM' to receive your randomized seed.",
        error: {
          render({ data }) {
            return data?.message || "Failed to generate ROM. Please note the seed number.";
          },
        },
      }
    );
  };

  useEffect(() => {
    let mode = localStorage.getItem("mode");

    if (!mode) {
      mode = "USER";
    }

    setMode(mode);

    let rooms = localStorage.getItem("connectionData");
    rooms = JSON.parse(rooms);
    setRooms(JSON.stringify(rooms, null, 5));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const setOption = (field, value) => {
    let optionsCopy = { ...options };
    optionsCopy[field] = value;
    if (field === "continentConnections" && value === "SHUFFLED") {
      optionsCopy.overworld = "RANDOMIZED";
      if (optionsCopy.overworldStyle.startsWith("LEGACY_")) optionsCopy.overworldStyle = "CONTINENT";
    } else if ((field === "overworld" && value === "VANILLA") ||
        (field === "overworldStyle" && value.startsWith("LEGACY_"))) {
      optionsCopy.continentConnections = "VANILLA";
    }
    setOptions(normalizeRandomizerOptions(optionsCopy));
  };

  const chooseTileset = (value) => {
    setTilesetChoice(value);
    if (value === IMPORTED_TILESET || value === VANILLA_TILESET) localStorage.removeItem(SELECTED_TILESET_KEY);
    else localStorage.setItem(SELECTED_TILESET_KEY, value);
  };

  const toggleSetOption = (field, values, value) => {
    const current = options[field];
    setOption(field, values.filter((entry) => entry === value ? !current.includes(entry) : current.includes(entry)));
  };

  const applyPreset = (flags, name) => {
    setOptions(normalizeRandomizerOptions(flags));
    setSeedAndFlagsDraft(null);
    setSeedAndFlagsError(null);
    toast.success(`${name}: ${flags.overworldStyle.toLowerCase()} world, ${flags.overworldClimate.toLowerCase()} climate.`);
  };

  const seedAndFlags = formatSeedAndFlags(Number.isInteger(seed) ? seed : 0, options);

  const onSeedAndFlagsChange = (value) => {
    setSeedAndFlagsDraft(value);
    try {
      const parsed = parseSeedAndFlags(value);
      setSeed(parsed.seed);
      if (parsed.flags) setOptions(normalizeRandomizerOptions(parsed.flags));
      setSeedAndFlagsError(null);
    } catch (error) {
      setSeedAndFlagsError(error.message);
    }
  };

  if (!romData) {
    return (
      <div className="home-page">
        <section className="hero">
          <div className="hero-copy">
            <h1>Zelda II Randomizer</h1>
            <p>Randomize maps, items, enemies, spells and palaces using your own ROM. Share a seed and flags to reproduce the same settings.</p>
            <div className="feature-tags"><span>Seeded randomization</span><span>Generated maps</span><span>ROM map previews</span></div>
          </div>
          <div className="upload-panel">
            <h2>Load a ROM</h2>
            <p>Select your US Zelda II ROM to configure the randomizer.</p>
            <label htmlFor="rom-file" className="file-label">Choose a ROM file</label>
            <input id="rom-file" type="file" accept=".nes" onChange={onFileLoad} />
            <p className="privacy-note">Processed on your device. Your ROM is never uploaded. The vanilla ROM is saved in this browser
              and restored on your next visit. Close ROM removes the saved copy. Map graphics are extracted directly from your file.</p>
            <span className="version-badge">RC / {RANDOMIZER_VERSION}</span>
          </div>
        </section>
        <div className="about-panel">
          <h2>What is Zelda 2 Randomizer JS?</h2>
          <p>
            Zelda 2 Randomizer JS is a web based alternative randomizer
            for...well...Zelda 2. Our goal is to make a one stop shop for all
            things Zelda 2 randomizer including a seed bank that can spit out
            generated randomized roms and even act as a scoreboard.
          </p>
          <h2>Features</h2>
          <ul>
            <li>One pass deterministic randomization</li>
          </ul>
          <h2>Current Support</h2>
          <ul>
            <li>Vanilla overworld location shuffling</li>
            <li>Item shuffling</li>
            <li>Enemy Shuffling</li>
            <li>Random Terrain</li>
            <li>Palace key and room shuffling (experimental)</li>
            <li>Generated Death Mountain and Maze Island</li>
            <li>Town spell shuffling</li>
            <li>Starting inventory and shareable seed &amp; flags strings</li>
            <li>Full randomization and Chaos! presets</li>
            <li>Shuffled continent connections (experimental)</li>
          </ul>
          <h2>Coming Soon</h2>
          <ul>
            <li>Encounter shuffling</li>
            <li>XP shuffling</li>
            <li>Drop shuffling</li>
          </ul>
          <h2>FAQ</h2>
          <h3>Why Make a New One?</h3>
          <p>
            Aside from the above reasons, I wanted to explore alternative
            randomization strategies and map rendering that I think will be much
            faster and more efficient than the current randomizer. But mainly I
            wanted to make a randomizer you don't need to download onto your
            computer.
          </p>
          <h3>Why doesn't X work?</h3>
          <p>
            This is still very much a work in progress. We still have many bugs
            to squash, but the randomizer is spitting out winnable seeds for the
            most part with albeit limited randomization.
          </p>
          <h3>What's up with all the spoilers?</h3>
          <p>
            These are currently in place only to aid in troubleshooting. These
            tools are not meant to be a cheating device for the other
            randomizer. So don't be a cheater...the only person you are lying to
            is yourself. This feature will be locked down to administrators at a
            later date to allow for tournament organizers to validate a seed is
            beatable before giving it to the players.
          </p>
        </div>
      </div>
    );
  } else {
    return (
      <div className="home-page">
        <div className="page-heading">
          <h1>Randomizer settings</h1>
          <p>Set the seed and options, then generate and download your randomized ROM.</p>
        </div>
        <h3>Data</h3>
        <KeyValueTable
          key={romData.isExtendedRom ? "extended" : "vanilla"}
          showHex={false}
          editable={false}
          map={{
            "Randomizer Version": RANDOMIZER_VERSION,
            "ROM Version": romData.isExtendedRom ? "Extended" : "Vanilla",
          }}
        />
        <h3>Seed &amp; flags</h3>
        <div className="data-div flags-panel">
          <label htmlFor="seed-flags-input">
            Share this value, or paste one in, to set the seed and every option below.
          </label>
          <div className="flags-row">
            <input
              id="seed-flags-input"
              className="flags-input"
              spellCheck={false}
              autoComplete="off"
              disabled={generating}
              value={seedAndFlagsDraft ?? seedAndFlags}
              aria-invalid={!!seedAndFlagsError}
              onChange={({ target: { value } }) => onSeedAndFlagsChange(value)}
              onBlur={() => {
                setSeedAndFlagsDraft(null);
                setSeedAndFlagsError(null);
              }}
            />
            <button
              disabled={generating}
              onClick={() => navigator.clipboard.writeText(seedAndFlags)
                .then(() => toast.success("Seed and flags copied."))
                .catch(() => toast.error("Unable to copy. Select the text and copy it instead."))}
            >
              Copy
            </button>
          </div>
          {seedAndFlagsError && <p className="map-hint flags-error" role="alert">{seedAndFlagsError}</p>}
        </div>
        <h3>Options</h3>
        <div className="data-div settings-panel">
          <div className="presets-row">
            <button disabled={generating} onClick={() => applyPreset(fullRandomizationFlags(), "Full randomization")}
              title="Turn every randomization option on, with a random world style and climate">
              Full randomization
            </button>
            <button className="button-chaos" disabled={generating} onClick={() => applyPreset(chaosFlags(), "Chaos")}
              title="Full randomization plus random starting levels, containers, items, spells and techniques">
              Chaos!
            </button>
            <span className="map-hint">Presets change the options only; the seed stays the same.</span>
          </div>
          <div className="settings-sections">
            <div className="settings-mode">
              <label htmlFor="purpose-option">ROM mode</label>
              <select id="purpose-option" value={options.purpose} disabled={generating}
                onChange={({ target: { value } }) => setOption("purpose", value)}>
                <option value="ADVENTURE">Adventure</option>
                <option value="ENEMY_TEST">Enemy test hubs</option>
              </select>
            </div>
            <fieldset className="settings-group">
              <legend>Overworld generation</legend>
              <div className="settings-grid">
                <div>
                  <label htmlFor="overworld-option">Overworld</label>
                  <select
                    id="overworld-option"
                    disabled={generating || options.purpose === "ENEMY_TEST"}
                    value={options.purpose === "ENEMY_TEST" ? "TEST_HUBS" : options.overworld}
                    onChange={({ target: { value } }) => setOption("overworld", value)}
                  >
                    <option value="VANILLA">Vanilla</option>
                    <option value="RANDOMIZED">Randomized</option>
                    {options.purpose === "ENEMY_TEST" && <option value="TEST_HUBS">Compact test hubs</option>}
                  </select>
                </div>
                {options.purpose !== "ENEMY_TEST" && options.overworld === "RANDOMIZED" && (
                  <div>
                    <label htmlFor="overworld-style-option">World style</label>
                    <select
                      id="overworld-style-option"
                      disabled={generating}
                      value={options.overworldStyle}
                      onChange={({ target: { value } }) => setOption("overworldStyle", value)}
                    >
                      {Object.entries(OVERWORLD_STYLES).map(([value, label]) =>
                        <option key={value} value={value}>{label}</option>)}
                      <option value="LEGACY_CELLULAR">Legacy Cellular</option>
                      <option value="LEGACY_ISLANDS">Legacy Islands</option>
                    </select>
                  </div>
                )}
                {options.purpose !== "ENEMY_TEST" && options.overworld === "RANDOMIZED" &&
                  !options.overworldStyle.startsWith("LEGACY_") && (
                  <div>
                    <label htmlFor="overworld-climate-option">Climate</label>
                    <select
                      id="overworld-climate-option"
                      disabled={generating}
                      value={options.overworldClimate}
                      onChange={({ target: { value } }) => setOption("overworldClimate", value)}
                    >
                      {Object.entries(OVERWORLD_CLIMATES).map(([value, label]) =>
                        <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="continent-connections-option">Continent connections</label>
                  <select id="continent-connections-option" disabled={generating || options.purpose === "ENEMY_TEST"}
                    value={options.purpose === "ENEMY_TEST" ? "TEST_LOOP" : options.continentConnections}
                    onChange={({ target: { value } }) => setOption("continentConnections", value)}>
                    <option value="VANILLA">Vanilla</option>
                    <option value="SHUFFLED">Shuffled (experimental)</option>
                    {options.purpose === "ENEMY_TEST" && <option value="TEST_LOOP">Fixed connector test loop</option>}
                  </select>
                </div>
              </div>
              <p className="map-hint">Randomized overworlds include Death Mountain and Maze Island.
                Shuffled connections require a non-legacy world style.</p>
            </fieldset>
            <fieldset className="settings-group">
              <legend>Spells &amp; monsters</legend>
              <div className="settings-grid">
                {options.purpose !== "ENEMY_TEST" && (
                  <div>
                    <label htmlFor="spells-option">Town spells</label>
                    <select
                      id="spells-option"
                      disabled={generating}
                      value={options.spells}
                      onChange={({ target: { value } }) => setOption("spells", value)}
                    >
                      <option value="VANILLA">Vanilla</option>
                      <option value="SHUFFLED">Shuffled</option>
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="monsters-option">Monsters</label>
                  <select
                    id="monsters-option"
                    disabled={generating || options.purpose === "ENEMY_TEST"}
                    value={options.purpose === "ENEMY_TEST" ? "RANDOMIZED" : options.monsters}
                    onChange={({ target: { value } }) => setOption("monsters", value)}
                  >
                    <option value="VANILLA">Vanilla</option>
                    <option value="RANDOMIZED">Randomized</option>
                  </select>
                </div>
                {options.purpose !== "ENEMY_TEST" && (
                  <div>
                    <label htmlFor="difficulty-smoothing-option">Difficulty smoothing</label>
                    <select
                      id="difficulty-smoothing-option"
                      disabled={generating || options.monsters !== "RANDOMIZED"}
                      value={options.difficultySmoothing}
                      onChange={({ target: { value } }) => setOption("difficultySmoothing", value)}
                    >
                      <option value="OFF">Off</option>
                      <option value="ON">On</option>
                    </select>
                  </div>
                )}
              </div>
            </fieldset>
            {options.purpose !== "ENEMY_TEST" && (
              <fieldset className="settings-group">
                <legend>Palaces</legend>
                <p className="map-hint">Palace logic is always derived from your ROM.</p>
                {cleanRom && <PalaceAnalysisStatus rom={cleanRom} />}
                <div className="settings-grid">
                  <div>
                    <label htmlFor="palace-rooms-option">Palace rooms</label>
                    <select
                      id="palace-rooms-option"
                      disabled={generating}
                      value={options.palaceRooms}
                      onChange={({ target: { value } }) => setOption("palaceRooms", value)}
                    >
                      <option value="VANILLA">Vanilla</option>
                      <option value="SHUFFLED">Shuffled (experimental)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="palace-items-option">Palace keys</label>
                    <select
                      id="palace-items-option"
                      disabled={generating || options.palaceRooms === "SHUFFLED"}
                      value={options.palaceItems}
                      onChange={({ target: { value } }) => setOption("palaceItems", value)}
                    >
                      <option value="VANILLA">Vanilla</option>
                      <option value="SHUFFLED">Shuffled</option>
                    </select>
                  </div>
                </div>
                {options.palaceRooms === "SHUFFLED" && <p className="map-hint">
                  Rooms are pooled between palaces sharing a map set (1/2/5, 3/4/6, Great Palace). Shuffled rooms
                  always get their keys placed anew.
                </p>}
              </fieldset>
            )}
            {options.purpose === "ENEMY_TEST" && <p className="map-hint">
              Test only: four compact entrance hubs, original interiors and local cave links, a fixed continent loop, randomized enemies,
              no item/location shuffle. New saves start at 8/8/8 with full containers, equipment, spells and
              sword techniques. All crystals are already placed, and container pickups cannot exceed eight.
              Use a fresh save file, not an existing save or save state.
            </p>}
          </div>
        </div>
        {options.purpose !== "ENEMY_TEST" && <>
          <h3>Starting inventory</h3>
          <div className="data-div settings-panel">
            <div className="settings-grid">
              {STARTING_NUMBERS.map(({ key, label, min }) => (
                <div key={key}>
                  <label htmlFor={`${key}-option`}>{label}</label>
                  <select
                    id={`${key}-option`}
                    disabled={generating}
                    value={options[key]}
                    onChange={({ target: { value } }) => setOption(key, Number(value))}
                  >
                    {Array.from({ length: 9 - min }, (_, i) => min + i).map((value) =>
                      <option key={value} value={value}>{value}</option>)}
                  </select>
                </div>
              ))}
            </div>
            {STARTING_SETS.map(({ key, legend, values, label }) => (
              <fieldset key={key} className="flag-group" disabled={generating}>
                <legend>{legend}</legend>
                {values.map((value) => (
                  <label key={value} className="toggle-control">
                    <input
                      type="checkbox"
                      checked={options[key].includes(value)}
                      onChange={() => toggleSetOption(key, values, value)}
                    />
                    {label(value)}
                  </label>
                ))}
              </fieldset>
            ))}
            <p className="map-hint">
              Starting gear is left out of the item pool and counts for the logic. Container pickups stop at eight,
              and heart containers that would go past eight become 500-point bags.
            </p>
          </div>
        </>}
        <h3>Randomize</h3>
        <div className="data-div">
          <label htmlFor="tileset-option">Graphics</label>
          <TilesetPicker
            value={tilesetChoice}
            onChange={chooseTileset}
            imported={importedTileset}
            onImport={setImportedTileset}
            disabled={generating}
          />
          <label htmlFor="seed-input">Adventure seed</label>
          <input
            id="seed-input"
            type="number"
            disabled={generating}
            value={seed}
            onChange={({ target: { value } }) => {
              setSeed(parseInt(value));
            }}
          />
          <button
            disabled={generating}
            onClick={() => {
              setSeed(Math.trunc(Math.random() * (Math.pow(2, 32) - 1)));
            }}
          >
            Generate Seed
          </button>
          <button
            className="button-primary"
            disabled={generating}
            onClick={() => {
              randomizeRom(false);
            }}
          >
            {generating ? "Generating ROM..." : options.purpose === "ENEMY_TEST" ? "Generate Enemy Test ROM" : "Randomize ROM"}
          </button>
          {testEntrances.length > 0 && <section aria-label="Enemy test guide">
            <h3>Enemy test ROM ready</h3>
            <p>Create a new emulator save. Link starts in North Castle; all entrances are spaced
              three tiles apart around it. The connectors just north of the castle form a two-way loop:
              West (cave) to Death Mountain (raft) to East (bridge) to Maze Island (cave) to West.
              On each map, the onward connector is directly left of the arrival connector. Each connector
              has one mountain tile directly above it. Towns and protected objects/bosses
              are not shuffled. This is a testing ROM, not a progression-completable adventure.</p>
            {TEST_REGIONS.map((region, continent) => <details key={region}>
              <summary>{region} entrance guide</summary>
              <ul>{testEntrances.filter(entry => entry.continent === continent)
                .sort((a, b) => a.y - b.y || a.x - b.x)
                .map(({locationKey, x, y, connector, transport, destination}) => <li key={locationKey}>
                  {locationKey}: ({x}, {y}){connector && ` - ${transport.toLowerCase().replace("_", " ")} to ${TEST_REGIONS[destination]}`}
                </li>)}</ul>
            </details>)}
          </section>}
          {completionStatus && (
            <div
              style={{
                margin: "10px 0",
                padding: "10px",
                borderRadius: "5px",
                backgroundColor: completionStatus.success
                  ? "#d4edda"
                  : "#f8d7da",
                color: completionStatus.success ? "#155724" : "#721c24",
                border: `1px solid ${
                  completionStatus.success ? "#c3e6cb" : "#f5c6cb"
                }`,
              }}
            >
              <strong>
                {completionStatus.success
                  ? "✅ ROM is Completable!"
                  : "⚠️ ROM has Issues"}
              </strong>
              <br />
              Palaces Completable: {completionStatus.completedPalaces}/
              {completionStatus.totalPalaces}
              {completionStatus.stats && (
                <div style={{ fontSize: "0.9em", marginTop: "5px" }}>
                  Items: {completionStatus.stats.itemsCollected} | Spells:{" "}
                  {completionStatus.stats.spellsLearned} | Abilities:{" "}
                  {completionStatus.stats.abilitiesGained} | Steps:{" "}
                  {completionStatus.stats.steps}
                </div>
              )}
            </div>
          )}
          <br />
          <button
            disabled={generating}
            onClick={() => {
              let file = new File([romData.rawBytes], generatedFileName || "Z2RA-current.nes", {
                type: "application/octet-stream",
              });
              FileSaver.saveAs(file);
            }}
          >
            Download Current ROM
          </button>
          <br />
          <button
            disabled={generating}
            onClick={() => {
              try {
                forgetVanillaRom();
              } catch (error) {
                console.error("Unable to remove saved ROM:", error);
                toast.error(`Unable to remove saved ROM: ${error.message}`);
                return;
              }
              setRomData(null);
              setCleanRom(null);
              setWalkthrough("");
              setCompletionStatus(null);
              setTestEntrances([]);
              setGeneratedFileName(null);
            }}
          >
            Close ROM
          </button>
          <p className="privacy-note">Vanilla ROMs are saved only in this browser and restored on your next visit.
            Close ROM removes the saved copy. Generated ROMs are not saved.</p>
        </div>

        {mode === "ADMIN" ? (
          <>
            <h2>Debugging Tools</h2>
            <h3>Tools</h3>
            <div
              className="data-div"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <Link to={`${process.env.PUBLIC_URL}/cdl`}>
                <button>CDL Viewer</button>
              </Link>
              <Link to={`${process.env.PUBLIC_URL}/hex`}>
                <button>Hex Viewer</button>
              </Link>
              <Link to={`${process.env.PUBLIC_URL}/palaces`}>
                <button>Palace Traversal</button>
              </Link>
              <Link to={`${process.env.PUBLIC_URL}/locations`}>
                <button>Location Traversal</button>
              </Link>
              <Link to={`${process.env.PUBLIC_URL}/terrain`}>
                <button>Terrain Generator Test</button>
              </Link>
              {walkthrough && (
                <>
                  <button
                    onClick={() => setWalkthroughExpanded(!walkthroughExpanded)}
                    style={{
                      marginBottom: "10px",
                    }}
                  >
                    {walkthroughExpanded
                      ? "Hide Test Results"
                      : "Show Test Results"}
                  </button>
                  {walkthroughExpanded && (
                    <div
                      className="walkthrough-container data-div"
                      style={{ textAlign: "left" }}
                    >
                      <Markdown>{walkthrough}</Markdown>
                    </div>
                  )}
                </>
              )}
            </div>

            <h3>West Hyrule</h3>
            <h4>Data</h4>
            <MapData overworld={romData.overworld[0]} continent={0} />
            <h4>Map</h4>
            <MapDisplay
              id="map-0"
              maps={romData.sideViewMaps}
              overworld={romData.overworld[0]}
            />

            <h3>Death Mountain</h3>
            <h4>Data</h4>
            <MapData overworld={romData.overworld[1]} continent={1} />
            <h4>Map</h4>
            <MapDisplay
              id="map-1"
              maps={romData.sideViewMaps}
              overworld={romData.overworld[1]}
            />

            <h3>East Hyrule</h3>
            <h4>Data</h4>
            <MapData overworld={romData.overworld[2]} continent={2} />
            <h4>Map</h4>
            <MapDisplay
              id="map-2"
              maps={romData.sideViewMaps}
              overworld={romData.overworld[2]}
            />

            <h3>Maze Island</h3>
            <h4>Data</h4>
            <MapData overworld={romData.overworld[3]} continent={3} />
            <h4>Map</h4>
            <MapDisplay
              id="map-3"
              maps={romData.sideViewMaps}
              overworld={romData.overworld[3]}
            />

            <h3>Palaces</h3>
            <PalaceMaps romData={romData} />

            <h3>Text Data</h3>
            <TextData textData={romData.textData} />

            <h3>Room Data</h3>
            <pre>{rooms}</pre>
          </>
        ) : null}
      </div>
    );
  }
};

export default Home;
