import fs from "fs";
import {
    connectionEndpoints, LOCATION_TABLES, TEST_CONNECTIONS, writeContinentConnections,
} from "./Z2ContinentConnections";
import { createTestHubs, generateEnemyTestRom } from "../rando/EnemyTestRom";
import { shuffleContinentConnections } from "../rando/ContinentConnections";
import { ROM } from "../rando/ROM";
import { RANDO_MAP_OFFSETS } from "./Z2MemoryMappings";

// Execute the actual patched/native instructions used by these short routines. PPU and mapper calls
// are stopping points, not simulated successes; unexpected opcodes fail the test.
const cpuFor = rom => {
    const memory = new Uint8Array(65536);
    memory.set(rom.slice(16, 0x4010), 0x8000);
    memory.set(rom.slice(0x1c010, 0x20010), 0xc000);
    const cpu = { memory, a: 0, x: 0, y: 0, c: 0, z: false, n: false };
    const flags = value => {
        const byte = value & 255;
        cpu.z = byte === 0;
        cpu.n = !!(byte & 128);
        return byte;
    };
    cpu.run = (start, stop = -1) => {
        let pc = start, depth = 0, sp = 255;
        const next = () => memory[pc++];
        const word = () => next() | (next() << 8);
        const push = value => { memory[0x100 + sp--] = value; };
        const pop = () => memory[0x100 + ++sp];
        const compare = (a, b) => { cpu.c = Number(a >= b); flags(a - b); };
        const branch = condition => {
            const delta = next();
            if (condition) pc += delta < 128 ? delta : delta - 256;
        };
        const subtract = value => {
            const result = cpu.a - value - (1 - cpu.c);
            cpu.c = Number(result >= 0);
            cpu.a = flags(result);
        };
        for (let steps = 0; steps < 20000; steps++) {
            if (pc === stop) return;
            const address = pc, opcode = next();
            switch (opcode) {
                case 0xa9: cpu.a = flags(next()); break;
                case 0xa5: cpu.a = flags(memory[next()]); break;
                case 0xad: cpu.a = flags(memory[word()]); break;
                case 0xb9: cpu.a = flags(memory[word() + cpu.y]); break;
                case 0xbd: cpu.a = flags(memory[word() + cpu.x]); break;
                case 0xb1: {
                    const pointer = next();
                    cpu.a = flags(memory[(memory[pointer] | (memory[(pointer + 1) & 255] << 8)) + cpu.y]);
                    break;
                }
                case 0xa2: cpu.x = flags(next()); break;
                case 0xae: cpu.x = flags(memory[word()]); break;
                case 0xa0: cpu.y = flags(next()); break;
                case 0xac: cpu.y = flags(memory[word()]); break;
                case 0x85: memory[next()] = cpu.a; break;
                case 0x8d: memory[word()] = cpu.a; break;
                case 0x8e: memory[word()] = cpu.x; break;
                case 0x91: {
                    const pointer = next();
                    memory[(memory[pointer] | (memory[(pointer + 1) & 255] << 8)) + cpu.y] = cpu.a;
                    break;
                }
                case 0x29: cpu.a = flags(cpu.a & next()); break;
                case 0x09: cpu.a = flags(cpu.a | next()); break;
                case 0x0d: cpu.a = flags(cpu.a | memory[word()]); break;
                case 0x0a: {
                    cpu.c = cpu.a >> 7;
                    cpu.a = flags(cpu.a << 1);
                    break;
                }
                case 0x4a: {
                    cpu.c = cpu.a & 1;
                    cpu.a = flags(cpu.a >> 1);
                    break;
                }
                case 0x2a: {
                    const carry = cpu.c;
                    cpu.c = cpu.a >> 7;
                    cpu.a = flags((cpu.a << 1) | carry);
                    break;
                }
                case 0x18: cpu.c = 0; break;
                case 0x38: cpu.c = 1; break;
                case 0x69: {
                    const result = cpu.a + next() + cpu.c;
                    cpu.c = Number(result > 255);
                    cpu.a = flags(result);
                    break;
                }
                case 0xe9: subtract(next()); break;
                case 0xe5: subtract(memory[next()]); break;
                case 0xc9: compare(cpu.a, next()); break;
                case 0xe0: compare(cpu.x, next()); break;
                case 0xd0: branch(!cpu.z); break;
                case 0xf0: branch(cpu.z); break;
                case 0x90: branch(!cpu.c); break;
                case 0xb0: branch(!!cpu.c); break;
                case 0x10: branch(!cpu.n); break;
                case 0xaa: cpu.x = flags(cpu.a); break;
                case 0x8a: cpu.a = flags(cpu.x); break;
                case 0xa8: cpu.y = flags(cpu.a); break;
                case 0x98: cpu.a = flags(cpu.y); break;
                case 0xc8: cpu.y = flags(cpu.y + 1); break;
                case 0xca: cpu.x = flags(cpu.x - 1); break;
                case 0x48: push(cpu.a); break;
                case 0x68: cpu.a = flags(pop()); break;
                case 0xee: {
                    const target = word();
                    memory[target] = flags(memory[target] + 1);
                    break;
                }
                case 0xe6: {
                    const target = next();
                    memory[target] = flags(memory[target] + 1);
                    break;
                }
                case 0x20: {
                    const target = word(), returnAddress = pc - 1;
                    push(returnAddress >> 8);
                    push(returnAddress & 255);
                    depth++;
                    pc = target;
                    break;
                }
                case 0x4c: pc = word(); break;
                case 0xea: break;
                case 0x60:
                    if (!depth--) return;
                    pc = (pop() | (pop() << 8)) + 1;
                    break;
                default: throw new Error(`Unsupported opcode $${opcode.toString(16)} at $${address.toString(16)}`);
            }
        }
        throw new Error("Continent transition did not terminate.");
    };
    return cpu;
};

const romPath = process.env.Z2_TEST_ROM;
const romTest = romPath ? test : test.skip;

romTest("expanded map loader copies the correct continent's complete compressed map into RAM", () => {
    const writer = new ROM(new Uint8Array(fs.readFileSync(romPath)));
    writer.extendMapSize();
    for (let world = 0; world < 4; world++) {
        const cpu = cpuFor(writer.rom);
        const bank = world < 2 ? 1 : 2;
        cpu.memory.set(writer.rom.slice(16 + bank * 0x4000, 16 + (bank + 1) * 0x4000), 0x8000);
        cpu.memory[0x0706] = world;
        cpu.run(0xcdc6, 0xcde4);
        expect(cpu.memory.slice(0x7a00, 0x7f80)).toEqual(
            writer.rom.slice(RANDO_MAP_OFFSETS[world], RANDO_MAP_OFFSETS[world] + 0x580));
    }
});

romTest("native transitions reach the matching endpoint in both directions for every transport and continent pair", () => {
    const original = new Uint8Array(fs.readFileSync(romPath));
    const combinations = new Set();
    for (let seed = 0; seed < 80; seed++) {
        const rom = original.slice(), plan = shuffleContinentConnections(seed);
        const entrances = connectionEndpoints(plan).map((endpoint, i) => ({
            locationKey: endpoint.key, continent: endpoint.world, x: 10 + i * 5, y: 48 + i,
        }));
        const endpoints = writeContinentConnections(rom, plan, entrances);
        for (const endpoint of endpoints) {
            const id = `${endpoint.kind}/${endpoint.world}/${endpoint.destination}`;
            if (combinations.has(id)) continue;
            combinations.add(id);
            const cpu = cpuFor(rom), m = cpu.memory;
            const loadLocations = world => m.set(rom.slice(LOCATION_TABLES[world], LOCATION_TABLES[world] + 0xfc), 0x6a00);
            loadLocations(endpoint.world);
            m[0x0706] = endpoint.world;
            m[0x0787] = 1;
            m[0x73] = endpoint.y;
            m[0x74] = endpoint.x;
            cpu.x = endpoint.slot;
            cpu.run(0x8599);
            expect(m[0x0748]).toBe(endpoint.slot);
            expect(m[0x0736]).toBe(endpoint.kind === "RAFT" ? 0x17 : 1);
            expect(m[0x07ad]).toBe(endpoint.kind === "BRIDGE" ? 1 : 0);
            cpu.y = endpoint.slot;
            cpu.run(0xcb59);
            expect(m[0x0706]).toBe(endpoint.destination);
            expect(m[0x0707]).toBe(0);
            expect(m[0x0709]).toBe(1);
            expect(m[0x0748]).toBe(endpoint.slot);
            // Stop at the real mapper call; its input must select the destination's bank.
            cpu.run(0xcd40, 0xffcc);
            expect(m[0x0769]).toBe(endpoint.destination < 2 ? 1 : 2);
            m[0xffcc] = 0x60;
            cpu.run(0xcd40, 0xcd5f);
            cpu.a = endpoint.destination;
            cpu.run(0xc506, 0xc50c);
            expect(cpu.y).toBe(endpoint.destination % 2 ? 4 : 0);
            cpu.a = endpoint.destination;
            cpu.run(0xcd84, 0xcd8a);
            expect(cpu.y).toBe(endpoint.destination % 2 ? 4 : 0);
            loadLocations(endpoint.destination);
            cpu.run(0xccb3, 0xccf9);
            const partner = endpoints.find(entry => entry.key === endpoint.partner);
            expect([m[0x74], m[0x73]]).toEqual([partner.x, partner.y]);
        }
    }
    expect(combinations.size).toBe(4 * 4 * 3);
    expect(new Uint8Array(fs.readFileSync(romPath))).toEqual(original);
});

romTest("destination-bank patch leaves town and palace banks unchanged", () => {
    const rom = new Uint8Array(fs.readFileSync(romPath));
    writeContinentConnections(rom, TEST_CONNECTIONS, createTestHubs().entrances);
    for (let region = 0; region < 4; region++) {
        for (let world = 1; world <= 5; world++) {
            const cpu = cpuFor(rom);
            cpu.memory[0x0706] = region;
            cpu.memory[0x0707] = world;
            cpu.memory[0xffcc] = 0x60;
            cpu.run(0xcd40, 0xcd5f);
            expect(cpu.memory[0x0769]).toBe([0, 3, 3, 4, 4, 5][world]);
        }
    }
});

romTest("raft gating works on every continent, including Death Mountain, without changing the saved location", () => {
    const { rom } = generateEnemyTestRom(new Uint8Array(fs.readFileSync(romPath)), 1234);
    for (let world = 0; world < 4; world++) {
        const cpu = cpuFor(rom);
        cpu.memory[0x0706] = world;
        cpu.memory[0x0748] = 12;
        cpu.x = 41;
        cpu.run(0x8599);
        expect(cpu.memory[0x0736]).toBe(0);
        expect(cpu.memory[0x0748]).toBe(12);
    }
});

romTest("rejects mismatched ROM routines and missing endpoints before writing any transition bytes", () => {
    const rom = new Uint8Array(fs.readFileSync(romPath));
    const { entrances } = createTestHubs();
    expect(() => writeContinentConnections(rom, TEST_CONNECTIONS, entrances.slice(0, -1))).toThrow(/Missing/);
    rom[0x5a9] = 0;
    const before = rom.slice();
    expect(() => writeContinentConnections(rom, TEST_CONNECTIONS, entrances)).toThrow(/Unrecognized/);
    expect(rom).toEqual(before);
});
