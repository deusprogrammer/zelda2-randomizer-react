import { useCallback, useEffect, useState } from 'react';
import { Link } from "react-router-dom";

import MapSideViewData from "./MapSideViewData"
import MapSideViewDisplay from "./MapSideViewDisplay"
import MapSideViewExitData from "./MapSideViewExitData"

export default ({location, map, enemyData}) => {
    const [steps, setSteps] = useState(-1);
    const [animating, setAnimating] = useState(false);
    const count = map.levelElements.length;
    const selectStep = useCallback(step => {
        setAnimating(false);
        setSteps(step);
    }, []);

    useEffect(() => {
        setAnimating(false);
        setSteps(-1);
    }, [map]);

    useEffect(() => {
        if (!animating || count === 0) return undefined;
        const timer = setTimeout(() => setSteps(steps < 0 ? 0 : steps + 1 < count ? steps + 1 : -1), 1000);
        return () => clearTimeout(timer);
    }, [animating, steps, count]);

    return (
        <div>
            <h4>Actions</h4>
            <div className="data-div">
                <Link to={`${process.env.PUBLIC_URL}/`}><button>Back to World Map</button></Link>
            </div>
            <section className="room-render-controls" aria-label="Room rendering steps">
                <h4>Room rendering</h4>
                <div className="map-toolbar">
                    <button disabled={count === 0} onClick={() => {
                        if (!animating && steps < 0) setSteps(0);
                        setAnimating(value => !value);
                    }}>{animating ? "Stop Animation" : "Animate"}</button>
                    <button disabled={count === 0 || steps === 0} onClick={() =>
                        selectStep(steps < 0 ? count - 1 : steps - 1)}>Previous step</button>
                    <button disabled={count === 0} onClick={() =>
                        selectStep(steps < 0 ? 0 : steps + 1 < count ? steps + 1 : -1)}>Next step</button>
                    <button disabled={steps < 0 && !animating} onClick={() => selectStep(-1)}>Show complete room</button>
                    <span role="status">{steps < 0 ? "Complete room" : `Command ${steps + 1} of ${count}`}</span>
                </div>
                <p className="map-hint">The background and initial terrain are drawn first. Step through the level commands
                    to see terrain changes and objects appear. Cursor commands move the drawing position without adding
                    tiles. Animation loops through the commands and the complete room; Stop Animation pauses the current step.</p>
            </section>
            <MapSideViewDisplay steps={steps} level={map} enemyData={enemyData} />
            <div className="room-details-scroll">
              <div className="room-details">
                <MapSideViewData location={location} onStepChange={selectStep} selectedStep={steps} level={map} enemyData={enemyData} />
                <MapSideViewExitData level={map} />
              </div>
            </div>
        </div>
    )
}