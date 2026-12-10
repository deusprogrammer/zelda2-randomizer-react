import {BrowserRouter as Router, Routes, Route, Link} from 'react-router-dom';
import {ToastContainer} from 'react-toastify';

import Home from './routes/Home';
import Map from './routes/Map';
import Palaces from './routes/Palaces';
import Locations from './routes/Locations';

import './App.css';
import 'react-toastify/dist/ReactToastify.css';
import CDLViewer from './routes/CDLViewer';
import HexViewer from './routes/HexViewer';
import TerrainGeneratorTest from './routes/TerrainGeneratorTest';

const App = () => {
    return (
        <div className="app-shell">
            <ToastContainer theme="dark" position="bottom-right" />
            <Router>
                <header className="app-header">
                    <Link className="brand" to={`${process.env.PUBLIC_URL}/`}>
                        <span className="brand-mark" aria-hidden="true">Z</span>
                        <span>ZELDA II<span className="brand-subtitle">RANDOMIZER / JS</span></span>
                    </Link>
                </header>
                <main>
                <Routes>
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
                </Routes>
                </main>
                <footer className="app-footer">ROM files and extracted graphics stay in your browser.</footer>
            </Router>
        </div>
    );
}

export default App;
