export const VANILLA_ROM_SHA256 = "9fca03064a5113e6a92f550d9f42bac9ac1ae248a84df1f653d7cd7f76a1803d";

export const validateVanillaRom = async bytes => {
    if (typeof crypto === "undefined" || !crypto.subtle) {
        throw new Error("ROM verification requires Web Crypto. Open this site using HTTPS or localhost.");
    }
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (hash !== VANILLA_ROM_SHA256) {
        throw new Error(`Unsupported ROM revision. Please select the supported US vanilla Zelda II ROM (SHA-256 ${VANILLA_ROM_SHA256}).`);
    }
};
