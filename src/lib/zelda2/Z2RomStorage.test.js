import { parse } from "../Z2Parser";
import { forgetVanillaRom, restoreVanillaRom, storeVanillaRom, VANILLA_ROM_KEY } from "./Z2RomStorage";
import { validateVanillaRom } from "./Z2RomValidation";

jest.mock("../Z2Parser", () => ({ parse: jest.fn() }));
jest.mock("./Z2RomValidation", () => ({ validateVanillaRom: jest.fn() }));

beforeEach(() => {
    localStorage.clear();
    parse.mockReset();
    validateVanillaRom.mockReset().mockResolvedValue(undefined);
    parse.mockImplementation(rawBytes => ({ rawBytes, isExtendedRom: false }));
});
afterEach(() => jest.restoreAllMocks());

test("round-trips an entire ROM including every possible byte without changing the input", async () => {
    const bytes = Uint8Array.from({ length: 0x40010 }, (_, index) => index & 255);
    const original = bytes.slice();
    await storeVanillaRom(bytes);
    const restored = await restoreVanillaRom();
    expect(restored.rawBytes).toEqual(original);
    expect(bytes).toEqual(original);
    expect(localStorage.getItem(VANILLA_ROM_KEY).length).toBeLessThan(400000);
    restored.rawBytes[0] = 123;
    expect((await restoreVanillaRom()).rawBytes).toEqual(original);
});

test("missing and explicitly forgotten ROMs are not restored and other caches are preserved", async () => {
    expect(await restoreVanillaRom()).toBeNull();
    localStorage.setItem("traversal[test]", "{}");
    await storeVanillaRom(new Uint8Array([1, 2, 3]));
    forgetVanillaRom();
    expect(await restoreVanillaRom()).toBeNull();
    expect(localStorage.getItem("traversal[test]")).toBe("{}");
});

test("rejects malformed, unparseable, and extended saved ROMs", async () => {
    localStorage.setItem(VANILLA_ROM_KEY, "!");
    await expect(restoreVanillaRom()).rejects.toThrow();
    localStorage.setItem(VANILLA_ROM_KEY, btoa("invalid"));
    parse.mockImplementationOnce(() => { throw new Error("Invalid ROM"); });
    await expect(restoreVanillaRom()).rejects.toThrow("Invalid ROM");
    parse.mockReturnValueOnce({ isExtendedRom: true });
    await expect(restoreVanillaRom()).rejects.toThrow("not a vanilla ROM");
});

test("storage and quota failures propagate to the UI without replacing the saved original", async () => {
    await storeVanillaRom(new Uint8Array([1, 2, 3]));
    const stored = localStorage.getItem(VANILLA_ROM_KEY);
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    await expect(storeVanillaRom(new Uint8Array([4]))).rejects.toThrow("Quota exceeded");
    expect(localStorage.getItem(VANILLA_ROM_KEY)).toBe(stored);
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    await expect(restoreVanillaRom()).rejects.toThrow("Storage blocked");
    jest.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(() => forgetVanillaRom()).toThrow("Storage blocked");
});

test("hash mismatches neither replace saved data nor reach the parser on restore", async () => {
    localStorage.setItem(VANILLA_ROM_KEY, btoa("saved"));
    validateVanillaRom.mockRejectedValue(new Error("Unsupported ROM revision"));
    await expect(storeVanillaRom(new Uint8Array([4]))).rejects.toThrow("Unsupported ROM revision");
    expect(localStorage.getItem(VANILLA_ROM_KEY)).toBe(btoa("saved"));
    await expect(restoreVanillaRom()).rejects.toThrow("Unsupported ROM revision");
    expect(parse).not.toHaveBeenCalled();
});
