import { useEffect, useState } from "react";
import { useAtom } from "jotai";
import { Link, useParams } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import { formatRequirementSets } from "../lib/zelda2/Z2Traversal";
import { PALACE_ASSUMPTIONS, PALACES, toLocationRequirements } from "../lib/zelda2/Z2PalaceGraph";
import { getPalaceAnalysis } from "../lib/zelda2/Z2PalaceAnalysis";
import locations from "../lib/zelda2/templates/z2-location.meta";
import ReextractTraversal from "../components/ReextractTraversal";

const BASE = process.env.PUBLIC_URL;

const Requirements = ({ value }) => value ? <code>{JSON.stringify(value)}</code> : <span className="map-hint">Unreachable</span>;

const RoomLink = ({ mapSet, mapNumber }) => <Link to={`${BASE}/maps/${mapSet}/${mapNumber}`}>{mapNumber}</Link>;

function PalaceResult({ palace, result }) {
    const { graph, reduction, elapsed } = result;
    const meta = locations[palace.id];
    const asMeta = toLocationRequirements(reduction, meta);
    const keys = graph.items.filter(item => item.kind === "key");
    const minor = graph.items.filter(item => item.kind === "minor");
    const targets = [
        ...reduction.items.map(item => ({ ...item, label: item.name, expected: meta?.itemRequirements })),
        ...(reduction.completion ? [{ ...reduction.completion, label: `Completion (${reduction.completion.name})`,
            expected: meta?.completionRequirements }] : [])
    ];
    const roomEdges = graph.edges.filter(edge => edge.room !== null);

    return <>
        <dl className="palace-summary">
            <div><dt>Rooms</dt><dd>{result.rooms.length}</dd></div>
            <div><dt>Keys</dt><dd>{reduction.keys}</dd></div>
            <div><dt>Locked doors</dt><dd>{reduction.doors}</dd></div>
            <div><dt>Door states searched</dt><dd>{reduction.maxStates}</dd></div>
            <div><dt>Analyzed in</dt><dd>{(elapsed / 1000).toFixed(1)} s</dd></div>
        </dl>

        <h3>Requirements</h3>
        <p className="map-hint">Guaranteed requirements work in any door-opening order. Lucky requirements only work if the
            player spends keys on the right doors.</p>
        <div className="table-scroll">
            <table className="traversal-table">
                <thead><tr><th>Target</th><th>Room</th><th>Guaranteed</th><th>Lucky door order</th><th>Location meta</th></tr></thead>
                <tbody>
                    {targets.map(target => <tr key={target.node}>
                        <td>{target.label}</td>
                        <td><RoomLink mapSet={palace.mapSet} mapNumber={target.mapNumber} /></td>
                        <td><Requirements value={target.requirements} /></td>
                        <td>{target.keySensitive ? <Requirements value={formatRequirementSets(target.possible)} /> :
                            <span className="map-hint">Same</span>}</td>
                        <td>{target.expected ? <code>{JSON.stringify(target.expected)}</code> : "—"}</td>
                    </tr>)}
                </tbody>
            </table>
        </div>
        <p className="map-hint">As location requirements (literals the traversal cannot see, such as THUNDER or REFLECT, are
            kept from the meta):</p>
        <pre className="palace-meta-preview">{JSON.stringify(asMeta, null, 2)}</pre>

        <h3>Keys and doors</h3>
        <p>Keys in rooms: {keys.length ? keys.map((key, index) => <span key={key.node}>{index > 0 && ", "}
            <RoomLink mapSet={palace.mapSet} mapNumber={key.mapNumber} />{key.name === "BOSS_KEY" && " (boss)"}</span>) : "none"}</p>
        <p>Locked doors in rooms: {graph.doors.length ? graph.doors.map((room, index) => <span key={room}>{index > 0 && ", "}
            <RoomLink mapSet={palace.mapSet} mapNumber={room} /></span>) : "none"}</p>
        {minor.length > 0 && <p className="map-hint">Minor items: {minor.map(item => `${item.name} (${item.mapNumber})`).join(", ")}</p>}

        {graph.warnings.length > 0 && <>
            <h3>Warnings</h3>
            <ul className="palace-warnings">{graph.warnings.map(text => <li key={text}>{text}</li>)}</ul>
        </>}

        <h3>Rooms</h3>
        <p className="palace-rooms">{result.rooms.map(room => <RoomLink key={room} mapSet={palace.mapSet} mapNumber={room} />)}</p>

        <details className="traversal-assumptions">
            <summary>Room connections ({roomEdges.length})</summary>
            <div className="table-scroll">
                <table className="traversal-table">
                    <thead><tr><th>Room</th><th>From</th><th>To</th><th>Requirements</th></tr></thead>
                    <tbody>{roomEdges.map(edge => <tr key={`${edge.from}->${edge.to}`}>
                        <td><RoomLink mapSet={palace.mapSet} mapNumber={edge.room} /></td>
                        <td>{edge.from.split(":")[1]}</td>
                        <td>{edge.to.split(":")[1]}</td>
                        <td><code>{JSON.stringify(formatRequirementSets(edge.sets))}</code></td>
                    </tr>)}</tbody>
                </table>
            </div>
        </details>
        <details className="traversal-assumptions">
            <summary>Assumptions ({PALACE_ASSUMPTIONS.length})</summary>
            <ul>{PALACE_ASSUMPTIONS.map(text => <li key={text}>{text}</li>)}</ul>
        </details>
    </>;
}

export default function Palaces() {
    const [romData] = useAtom(romAtom);
    const { palaceId = PALACES[0].id } = useParams();
    const palace = PALACES.find(candidate => candidate.id === palaceId.toUpperCase());
    const [, setTick] = useState(0);

    // The analysis is shared with the randomizer and keeps running when this page is left.
    const run = romData ? getPalaceAnalysis(romData) : null;
    useEffect(() => {
        if (!run) return undefined;
        if (palace) run.prioritize(palace.id);
        return run.subscribe(() => setTick(tick => tick + 1));
    }, [run, palace]);

    const result = run && palace ? run.results.get(palace.id) : null;
    const rooms = run && palace ? run.rooms(palace.id) : [];
    const done = run && palace ? run.palaceProgress(palace.id) : null;

    if (!romData) {
        return <section className="map-panel"><p>Load a ROM on the <Link to={`${BASE}/`}>home page</Link> to analyze palaces.</p></section>;
    }

    return (
        <section className="map-panel palace-page" aria-label="Palace traversal">
            <h2>Palace traversal</h2>
            <ReextractTraversal romData={romData} onComplete={() => setTick(value => value + 1)} />
            <p className="map-hint">Each palace is reduced to what is needed to reach its item and complete it, from the room
                traversal analysis and the room exits. Requirements use the overworld syntax: <code>|</code> means or,
                {" "}<code>&amp;</code> means and.</p>
            <nav className="palace-tabs" aria-label="Palaces">
                {PALACES.map(candidate => <Link key={candidate.id} to={`${BASE}/palaces/${candidate.id}`}
                    className={candidate.id === palace?.id ? "active" : undefined}
                    aria-current={candidate.id === palace?.id ? "page" : undefined}>{candidate.id}</Link>)}
            </nav>
            {!palace ? <p role="alert">Unknown palace “{palaceId}”.</p> : <>
                <h3 className="palace-title">{palace.name} <span className="map-hint">map set {palace.mapSet}, entrance room
                    {" "}<RoomLink mapSet={palace.mapSet} mapNumber={palace.entrance} /></span></h3>
                {!result && <p role="status">{done === null ? "Waiting for the current palace to finish…" :
                    <>Analyzing rooms… {done}/{rooms.length} <progress value={done} max={rooms.length} /></>}</p>}
                {result?.error && <p role="alert" className="graphics-error">Palace analysis failed: {result.error}</p>}
                {result && !result.error && <PalaceResult palace={palace} result={result} />}
            </>}
        </section>
    );
}
