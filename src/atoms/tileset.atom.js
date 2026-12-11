import { atom } from "jotai";

// The tileset open in the tile editor: { chr, id, name, dirty }. chr is edited in place.
export const tileEditorSessionAtom = atom(null);
