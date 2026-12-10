import { useState } from "react";
import { clearTraversalCache } from "../lib/zelda2/Z2TraversalCache";
import { forgetPalaceAnalysis, getPalaceAnalysis } from "../lib/zelda2/Z2PalaceAnalysis";
import { forgetLocationAnalysis, getLocationAnalysis } from "../lib/zelda2/Z2LocationAnalysis";

export default function ReextractTraversal({ romData, onComplete }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    if (localStorage.getItem("mode") !== "ADMIN") return null;
    return <>
        <button disabled={busy} onClick={async () => {
            setBusy(true);
            setError(null);
            try {
                await Promise.all([getPalaceAnalysis(romData).promise, getLocationAnalysis(romData).settled()]);
                await clearTraversalCache(romData.rawBytes);
                forgetPalaceAnalysis(romData.rawBytes);
                forgetLocationAnalysis(romData.rawBytes);
                const palaceRun = getPalaceAnalysis(romData);
                const locationRun = getLocationAnalysis(romData);
                await Promise.all([palaceRun.promise, locationRun.analyzeAll()]);
                onComplete();
            } catch (failure) {
                console.error("Unable to re-extract traversal requirements:", failure);
                setError(failure.message);
            } finally { setBusy(false); }
        }}>{busy ? "Re-extracting traversal..." : "Re-extract traversal requirements"}</button>
        {error && <p role="alert">Unable to re-extract traversal: {error}</p>}
    </>;
}
