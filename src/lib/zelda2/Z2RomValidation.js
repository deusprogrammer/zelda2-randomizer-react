export const VANILLA_ROM_SHA256 = "9fca03064a5113e6a92f550d9f42bac9ac1ae248a84df1f653d7cd7f76a1803d";
export const ALTERNATE_VANILLA_ROM_SHA256 = "ad8c0fbcf092bf84b48e69fd3964eea4ed91bfe62abc352943d537979782680c";
export const SUPPORTED_ROM_SHA256S = [
    VANILLA_ROM_SHA256,
    ALTERNATE_VANILLA_ROM_SHA256,
];

export const validateVanillaRom = async bytes => {
    if (typeof crypto === "undefined" || !crypto.subtle) {
        throw new Error("ROM verification requires Web Crypto. Open this site using HTTPS or localhost.");
    }
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (!SUPPORTED_ROM_SHA256S.includes(hash)) {
        throw new Error(`Unsupported ROM revision. Please select a supported US vanilla Zelda II ROM (SHA-256 ${SUPPORTED_ROM_SHA256S.join(" or ")}).`);
    }
};
