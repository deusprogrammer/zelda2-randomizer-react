import { parse } from "../Z2Parser";
import { validateVanillaRom } from "./Z2RomValidation";

export const VANILLA_ROM_KEY = "vanillaRom";

export const storeVanillaRom = async bytes => {
    await validateVanillaRom(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    localStorage.setItem(VANILLA_ROM_KEY, btoa(binary));
};

export const restoreVanillaRom = async () => {
    const stored = localStorage.getItem(VANILLA_ROM_KEY);
    if (stored === null) return null;
    const binary = atob(stored);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    await validateVanillaRom(bytes);
    const parsed = parse(bytes);
    if (parsed.isExtendedRom) throw new Error("The saved ROM is not a vanilla ROM.");
    return parsed;
};

export const forgetVanillaRom = () => localStorage.removeItem(VANILLA_ROM_KEY);
