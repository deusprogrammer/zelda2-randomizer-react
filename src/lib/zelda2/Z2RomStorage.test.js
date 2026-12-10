import { parse } from "../Z2Parser";
import { forgetVanillaRom, restoreVanillaRom, storeVanillaRom, VANILLA_ROM_KEY } from "./Z2RomStorage";

jest.mock("../Z2Parser", () => ({ parse: jest.fn() }));

beforeEach(() => {
    localStorage.clear();
    parse.mockReset();
    parse.mockImplementation(rawBytes => ({ rawBytes, isExtendedRom: false }));
});
afterEach(() => jest.restoreAllMocks());

test("round-trips an entire ROM including every possible byte without changing the input", () => {
    const bytes = Uint8Array.from({ length: 0x40010 }, (_, index) => index & 255);
    const original = bytes.slice();
    storeVanillaRom(bytes);
    const restored = restoreVanillaRom();
    expect(restored.rawBytes).toEqual(original);
    expect(bytes).toEqual(original);
    expect(localStorage.getItem(VANILLA_ROM_KEY).length).toBeLessThan(400000);
    restored.rawBytes[0] = 123;
    expect(restoreVanillaRom().rawBytes).toEqual(original);
});

test("missing and explicitly forgotten ROMs are not restored and other caches are preserved", () => {
    expect(restoreVanillaRom()).toBeNull();
    localStorage.setItem("traversal[test]", "{}");
    storeVanillaRom(new Uint8Array([1, 2, 3]));
    forgetVanillaRom();
    expect(restoreVanillaRom()).toBeNull();
    expect(localStorage.getItem("traversal[test]")).toBe("{}");
});

test("rejects malformed, unparseable, and extended saved ROMs", () => {
    localStorage.setItem(VANILLA_ROM_KEY, "!");
    expect(() => restoreVanillaRom()).toThrow();
    localStorage.setItem(VANILLA_ROM_KEY, btoa("invalid"));
    parse.mockImplementationOnce(() => { throw new Error("Invalid ROM"); });
    expect(() => restoreVanillaRom()).toThrow("Invalid ROM");
    parse.mockReturnValueOnce({ isExtendedRom: true });
    expect(() => restoreVanillaRom()).toThrow("not a vanilla ROM");
});

test("storage and quota failures propagate to the UI without replacing the saved original", () => {
    storeVanillaRom(new Uint8Array([1, 2, 3]));
    const stored = localStorage.getItem(VANILLA_ROM_KEY);
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    expect(() => storeVanillaRom(new Uint8Array([4]))).toThrow("Quota exceeded");
    expect(localStorage.getItem(VANILLA_ROM_KEY)).toBe(stored);
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(() => restoreVanillaRom()).toThrow("Storage blocked");
    jest.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(() => forgetVanillaRom()).toThrow("Storage blocked");
});
