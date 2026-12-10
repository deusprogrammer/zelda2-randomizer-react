import { useEffect, useState } from "react";
import { useAtom } from "jotai";
import { Link, useNavigate, useParams } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import { getLocationAnalysis, LOCATION_ASSUMPTIONS } from "../lib/zelda2/Z2LocationAnalysis";
import { formatRequirementSets } from "../lib/zelda2/Z2Traversal";
import ReextractTraversal from "../components/ReextractTraversal";

const BASE = process.env.PUBLIC_URL;
const LABELS = { match: "Match", easier: "Physical route is easier", stricter: "Physical model is stricter",
    differs: "Different physical routes", unreachable: "Physically unreachable", semantic: "Scripted condition",
    unsupported: "Not modeled", incomplete: "Incomplete physical model", observed: "Observed (no metadata comparison)" };
const Requirements = ({ value }) => value === undefined ? <span>Not analyzed</span> :
    value === null ? <span>Unreachable</span> : <code>{value.length ? JSON.stringify(value) : "None"}</code>;
const RoomLink = ({ mapSet, room }) => <Link to={`${BASE}/maps/${mapSet}/${room}`}>{room}</Link>;

function LocationResult({ result }) {
    if (result.error) return <p role="alert" className="graphics-error">Location analysis failed: {result.error}</p>;
    if (result.unsupported) return <p role="status">{result.unsupported}</p>;
    const { entry, rows, rooms, warnings, semantics } = result;
    return <>
        <p>Map set {entry.mapSet}; arrival: room <RoomLink mapSet={entry.mapSet} room={entry.mapNumber} />,
            {" "}{entry.entrance}. {result.partial ? "Partial physical comparison; see limitations below." : "Physical comparison."}</p>
        <p className="palace-rooms">Rooms: {rooms.map(room =>
            <RoomLink key={room} mapSet={entry.mapSet} room={room} />)}</p>
        <div className="table-scroll">
            <table className="traversal-table">
                <thead><tr><th>Target</th><th>Physical requirements</th><th>Vanilla metadata</th><th>Comparison</th></tr></thead>
                <tbody>{rows.map((row, index) => <tr key={`${row.kind}:${row.label}:${index}`}>
                    <td>{row.kind}: {row.label}{row.arrival && <div className="map-hint">From {row.arrival}</div>}
                        {row.mapNumber !== undefined && <> (room
                        {" "}<RoomLink mapSet={entry.mapSet} room={row.mapNumber} />)</>}
                        {row.offset !== undefined && <div className="map-hint">ROM slot 0x{row.offset.toString(16)}</div>}</td>
                    <td><Requirements value={row.actual} /></td>
                    <td>{row.expected === undefined ? "No equivalent metadata assertion" :
                        <Requirements value={row.expected} />}</td>
                    <td>{LABELS[row.comparison]}
                        {!!row.semantic?.length && <div className="map-hint">Unmodeled alternatives:
                            {" "}<code>{JSON.stringify(row.semantic)}</code></div>}
                        {row.reason && <div className="map-hint">{row.reason}</div>}
                    </td>
                </tr>)}</tbody>
            </table>
        </div>
        {rows.some(row => row.returns) && <>
            <h4>Independent pickup return probes</h4>
            <p className="map-hint">These start at the pickup, not at the overworld entrance. They do not prove escape
                from every pickup-touch state, or account for persistent broken blocks or spent keys.</p>
            <ul>{rows.filter(row => row.returns).map(row => <li key={`${row.node}:${row.arrival}`}>
                {row.label}: {row.returns.map((back, index) => <span key={back.id}>{index > 0 && "; "}
                    {back.id}: <Requirements value={formatRequirementSets(back.sets)} /></span>)}
            </li>)}</ul>
        </>}
        {(entry.mapSet === 4 || Object.values(semantics).some(value => value.length)) && <>
            <h4>Conditions outside the physical model</h4>
            <p className="map-hint">Town doors, NPCs and scripted changes are not room exits. A stricter physical result
                does not disprove a scripted route or the vanilla metadata.</p>
            <pre className="palace-meta-preview">{JSON.stringify(semantics, null, 2)}</pre>
        </>}
        {warnings.length > 0 && <><h4>Warnings</h4>
            <ul className="palace-warnings">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></>}
    </>;
}

export default function Locations() {
    const [romData] = useAtom(romAtom);
    const navigate = useNavigate();
    const { locationId = "JUMP_CAVE_N" } = useParams();
    const [, setTick] = useState(0);
    const [analyzingAll, setAnalyzingAll] = useState(false);
    const run = romData ? getLocationAnalysis(romData) : null;
    const entry = run?.catalog.find(candidate => candidate.id === locationId);
    useEffect(() => {
        if (!run || !entry) return undefined;
        const unsubscribe = run.subscribe(() => setTick(value => value + 1));
        run.analyze(entry.id);
        return unsubscribe;
    }, [run, entry]);
    const result = run?.results.get(locationId);
    const results = run ? [...run.results.values()] : [];
    const differences = results.filter(report => report.rows?.some(row =>
        ["easier", "stricter", "differs", "unreachable"].includes(row.comparison)));
    const failures = results.filter(report => report.error);
    const limited = results.filter(report => report.partial || report.unsupported);

    if (!romData) return <section className="map-panel"><p>Load a vanilla ROM on the
        {" "}<Link to={`${BASE}/`}>home page</Link> to compare location traversal.</p></section>;

    return <section className="map-panel palace-page" aria-label="Location traversal">
        <h2>Location traversal</h2>
        <ReextractTraversal romData={romData} onComplete={() => setTick(value => value + 1)} />
        <p className="map-hint">Read-only vanilla-ROM validation for caves, item locations, encounters and towns.
            Physical paths are compared directionally with the hand-written location metadata.
            Generation continues to use its existing requirements.</p>
        <nav className="palace-tabs" aria-label="Locations">
            <label htmlFor="traversal-location">Location</label>
            <select id="traversal-location" value={entry?.id || ""} onChange={event =>
                navigate(`${BASE}/locations/${event.target.value}`)}>
                {!entry && <option value="">Unknown location</option>}
                {run.catalog.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.id}</option>)}
            </select>
        </nav>
        <button disabled={analyzingAll || results.length === run.catalog.length} onClick={async () => {
            setAnalyzingAll(true);
            try { await run.analyzeAll(); } finally { setAnalyzingAll(false); }
        }}>Analyze all locations</button>
        <p role="status">{results.length}/{run.catalog.length} analyzed; {differences.length} with physical differences.
            {" "}{limited.length} partial or unsupported; {failures.length} failed.
            {" "}{analyzingAll && "Analysis running."}</p>
        {failures.length > 0 && <div role="alert">
            <p>Some location analyses failed:</p>
            <ul>{failures.map(report => <li key={report.entry.id}><Link to={`${BASE}/locations/${report.entry.id}`}>
                {report.entry.id}</Link>: {report.error}</li>)}</ul>
        </div>}
        {differences.length > 0 && <details><summary>Physical differences (not necessarily metadata errors)</summary>
            <ul>{differences.map(report => <li key={report.entry.id}><Link to={`${BASE}/locations/${report.entry.id}`}>
                {report.entry.id}</Link>{report.partial && " (partial model)"}</li>)}</ul>
        </details>}
        {limited.length > 0 && <details><summary>Partial and unsupported locations</summary>
            <ul>{limited.map(report => <li key={report.entry.id}><Link to={`${BASE}/locations/${report.entry.id}`}>
                {report.entry.id}</Link>: {report.unsupported || "Partial physical model; see this location's conditions and warnings."}</li>)}</ul>
        </details>}
        {!entry ? <p role="alert">Unknown location "{locationId}".</p> : <>
            <h3>{entry.id}</h3>
            {!result ? <p role="status">Analyzing location rooms...</p> : <LocationResult result={result} />}
        </>}
        <details className="traversal-assumptions">
            <summary>Scope and limitations</summary>
            <ul>{LOCATION_ASSUMPTIONS.map(text => <li key={text}>{text}</li>)}</ul>
        </details>
    </section>;
}
