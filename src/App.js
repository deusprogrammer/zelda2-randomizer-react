import {BrowserRouter as Router, Routes, Route, Link, NavLink} from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAtom } from 'jotai';
import {ToastContainer, toast} from 'react-toastify';
import { cleanRomAtom, romAtom } from './atoms/rom.atom';
import { restoreVanillaRom } from './lib/zelda2/Z2RomStorage';
import { RANDOMIZER_VERSION } from './constants/RandoConstants';

import Home from './routes/Home';
import Map from './routes/Map';
import Palaces from './routes/Palaces';
import Locations from './routes/Locations';

import './App.css';
import 'react-toastify/dist/ReactToastify.css';
import CDLViewer from './routes/CDLViewer';
import HexViewer from './routes/HexViewer';
import TerrainGeneratorTest from './routes/TerrainGeneratorTest';
import TileEditor from './routes/TileEditor';
import SpriteEditor from './routes/SpriteEditor';

const App = () => {
    const [romData, setRomData] = useAtom(romAtom);
    const [, setCleanRom] = useAtom(cleanRomAtom);
    const [restoring, setRestoring] = useState(true);

    useEffect(() => {
        if (!restoring) return;
        let cancelled = false;
        const restore = async () => {
            try {
                const saved = romData ? null : await restoreVanillaRom();
                if (saved && !cancelled) {
                    setCleanRom(saved.rawBytes);
                    setRomData(saved);
                }
            } catch (error) {
                if (!cancelled) {
                    console.error("Unable to restore saved ROM:", error);
                    toast.error(`Unable to restore saved ROM: ${error.message}. Please select your ROM again.`);
                }
            }
            if (!cancelled) setRestoring(false);
        };
        restore();
        return () => { cancelled = true; };
    }, [restoring, romData, setCleanRom, setRomData]);

    return (
        <div className="app-shell">
            <ToastContainer theme="dark" position="bottom-right" />
            <Router>
                <header className="app-header">
                    <Link className="brand" to={`${process.env.PUBLIC_URL}/`}>
                        <span className="brand-mark" aria-hidden="true">Z</span>
                        <span>ZELDA II<span className="brand-subtitle">RANDOMIZER / JS</span></span>
                    </Link>
                    <nav className="app-nav" aria-label="Main">
                        <NavLink end to={`${process.env.PUBLIC_URL}/`}>Randomizer</NavLink>
                        <NavLink to={`${process.env.PUBLIC_URL}/tiles`}>Tile Editor</NavLink>
                        <NavLink to={`${process.env.PUBLIC_URL}/sprites`}>Sprite Editor</NavLink>
                    </nav>
                </header>
                <main>
                {restoring ? <p role="status">Restoring saved ROM...</p> : <Routes>
                    <Route path={`${process.env.PUBLIC_URL}/`} element={<Home />} />
                    <Route path={`${process.env.PUBLIC_URL}/maps/:mapSet/:mapNumber`} element={<Map />} />
                    <Route path={`${process.env.PUBLIC_URL}/maps/:locationKey`} element={<Map />} />
                    <Route path={`${process.env.PUBLIC_URL}/palaces`} element={<Palaces />} />
                    <Route path={`${process.env.PUBLIC_URL}/palaces/:palaceId`} element={<Palaces />} />
                    <Route path={`${process.env.PUBLIC_URL}/locations`} element={<Locations />} />
                    <Route path={`${process.env.PUBLIC_URL}/locations/:locationId`} element={<Locations />} />
                    <Route path={`${process.env.PUBLIC_URL}/terrain`} element={<TerrainGeneratorTest />} />
                    <Route path={`${process.env.PUBLIC_URL}/cdl`} element={<CDLViewer />} />
                    <Route path={`${process.env.PUBLIC_URL}/hex`} element={<HexViewer />} />
                    <Route path={`${process.env.PUBLIC_URL}/tiles`} element={<TileEditor />} />
                    <Route path={`${process.env.PUBLIC_URL}/sprites`} element={<SpriteEditor />} />
                </Routes>}
                </main>
                <footer className="app-footer">Version {RANDOMIZER_VERSION} | ROM files and extracted graphics stay in your browser.</footer>
            </Router>
        </div>
    );
}

export default App;
