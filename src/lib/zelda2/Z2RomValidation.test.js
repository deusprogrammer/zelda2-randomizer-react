import { createHash } from "crypto";
import { readFileSync } from "fs";
import { validateVanillaRom, SUPPORTED_ROM_SHA256S } from "./Z2RomValidation";

const originalCrypto = global.crypto;
beforeEach(() => {
    Object.defineProperty(global, "crypto", { configurable: true, value: {} });
    Object.defineProperty(crypto, "subtle", { configurable: true, value: {
        digest: jest.fn(async (algorithm, bytes) => {
            expect(algorithm).toBe("SHA-256");
            return Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer;
        })
    } });
});
afterEach(() => {
    Object.defineProperty(global, "crypto", { configurable: true, value: originalCrypto });
});

test("rejects unsupported full-file hashes", async () => {
    await expect(validateVanillaRom(new Uint8Array([1, 2, 3]))).rejects.toThrow("Unsupported ROM revision");
    expect(crypto.subtle.digest).toHaveBeenCalledTimes(1);
});

test.each(SUPPORTED_ROM_SHA256S)("accepts supported digest %s", async hash => {
    crypto.subtle.digest.mockResolvedValueOnce(Uint8Array.from(
        hash.match(/../g), byte => parseInt(byte, 16)).buffer);
    await expect(validateVanillaRom(new Uint8Array([1]))).resolves.toBeUndefined();
});

test("fails explicitly when Web Crypto is unavailable", async () => {
    Object.defineProperty(crypto, "subtle", { configurable: true, value: undefined });
    await expect(validateVanillaRom(new Uint8Array([1]))).rejects.toThrow("requires Web Crypto");
});

(process.env.Z2_TEST_ROM ? test : test.skip)("accepts the known-good ROM and rejects one-byte corruption and header changes", async () => {
    const bytes = Uint8Array.from(readFileSync(process.env.Z2_TEST_ROM));
    await expect(validateVanillaRom(bytes)).resolves.toBeUndefined();
    const corrupt = bytes.slice();
    corrupt[100] ^= 1;
    await expect(validateVanillaRom(corrupt)).rejects.toThrow("Unsupported ROM revision");
    const header = bytes.slice();
    header[15] ^= 1;
    await expect(validateVanillaRom(header)).rejects.toThrow("Unsupported ROM revision");
    await expect(validateVanillaRom(bytes.subarray(16))).rejects.toThrow("Unsupported ROM revision");
});
