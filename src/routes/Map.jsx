import { useEffect, useState } from 'react';

import { useAtom } from "jotai";
import { useNavigate, useParams, useLocation } from "react-router";
import { Link, Navigate } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import MapSideView from "../components/MapSideView";
import MapTraversal from "../components/MapTraversal";
import { findPalaceRooms, PALACES } from "../lib/zelda2/Z2PalaceGraph";
import { getLocationByKey, getMapByKey } from '../lib/zelda2/Z2Utils';
import { toast } from 'react-toastify';

export default function Map() {
    const [ connectionData, setConnectionData ] = useState({});
    const [ connectionDataTemp, setConnectionDataTemp ] = useState("");
    const [ romData ] = useAtom(romAtom);
    let { mapNumber, mapSet, locationKey } = useParams();
    const { pathname, search } = useLocation();
    const navigate = useNavigate();

    const nextMap = () => {
        console.log("NEXT");
        let nextMapSet = parseInt(mapSet);
        let nextMapNumber = parseInt(mapNumber) + 1;
        if (nextMapNumber > 62) {
            nextMapNumber = 0;
            nextMapSet += 1;

            if (nextMapSet > 7) {
                nextMapSet = 0;
            }
        }

        navigate(`${process.env.PUBLIC_URL}/maps/${nextMapSet}/${nextMapNumber}${search}`);
    }

    const prevMap = () => {
        console.log("PREV");
        let nextMapSet = parseInt(mapSet);
        let nextMapNumber = parseInt(mapNumber) - 1;
        if (nextMapNumber < 0) {
            nextMapNumber = 62;
            nextMapSet -= 1;

            if (nextMapSet < 0) {
                nextMapSet = 7;
            }
        }

        navigate(`${process.env.PUBLIC_URL}/maps/${nextMapSet}/${nextMapNumber}${search}`);
    }

    useEffect(() => {
        let connectionData = JSON.parse(localStorage.getItem("connectionData") || "{}");

        if (!connectionData[`${mapSet}:${mapNumber}`]) {
            connectionData[`${mapSet}:${mapNumber}`] = {
                items: [],
                nodes: ["left", "right", "up", "down"],
                connections: [
                    {
                        from: "left",
                        to: "right",
                        requirements: []
                    },{
                        from: "up",
                        to: "down",
                        requirements: []
                    },{
                        from: "left",
                        to: "up",
                        requirements: []
                    },{
                        from: "left",
                        to: "down",
                        requirements: []
                    },{
                        from: "right",
                        to: "up",
                        requirements: []
                    },{
                        from: "right",
                        to: "down",
                        requirements: []
                    },
                    
                ]
            };
        }

        setConnectionData(connectionData);
        setConnectionDataTemp(JSON.stringify(connectionData[`${mapSet}:${mapNumber}`], null, 5));
    }, [mapSet, mapNumber]);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);

    const storeConnectionData = () => {
        try {
            let copy = {...connectionData};
            copy[`${mapSet}:${mapNumber}`] = JSON.parse(connectionDataTemp);
            localStorage.setItem("connectionData", JSON.stringify(copy));
            setConnectionData(copy);
            toast.success("Room connections saved.");
        } catch (error) {
            console.error("Unable to save room connections:", error);
            toast.error(`Unable to save room connections: ${error.message}`);
        }
    }

    if (!romData || mapNumber === "63") {
        return <Navigate to={`${process.env.PUBLIC_URL}/`} replace />;
    }

    if (mapSet === "6" && mapNumber === "58") {
        console.log("HIIIIII!  I'M DERPY BARBA!");
    }

    let location, map, enemyData;
    if (locationKey) {
        [location] = getLocationByKey(romData, locationKey);
        if (location) {
            map = getMapByKey(romData, locationKey);
            mapSet = map.mapSetNumber;
            mapNumber = location.mapNumber;
            enemyData = map.enemyData;
        }
    } else {
        map = romData.sideViewMaps[mapSet]?.[mapNumber];
        enemyData = map?.enemyData;
    }

    if (!map) {
        return <div role="alert">This room could not be found. <Link to={`${process.env.PUBLIC_URL}/`}>Return to the world map</Link></div>;
    }

    const palace = PALACES.find(candidate => candidate.mapSet === Number(mapSet) &&
        findPalaceRooms(romData.sideViewMaps[candidate.mapSet], candidate.entrance).includes(Number(mapNumber)));

    return (
        <>
            <div className="page-heading">
                <p className="eyebrow">EXPLORE HYRULE</p>
                <h1>Room {mapSet} / {mapNumber}</h1>
                {palace && <p><Link to={`${process.env.PUBLIC_URL}/palaces/${palace.id}`}>Part of {palace.name} ({palace.id}) — palace traversal</Link></p>}
            </div>
            <div style={{textAlign: "center"}}>
                <button onClick={prevMap}>Prev Map</button><button onClick={nextMap}>Next Map</button>
            </div>
            <div className="connection-editor">
                <textarea aria-label="Room connections JSON" onChange={({target: {value}}) => {setConnectionDataTemp(value)}} value={connectionDataTemp} />
                <button onClick={storeConnectionData}>Store</button>
            </div>
            <MapSideView location={location} map={map} enemyData={enemyData} />
            <MapTraversal level={map} mapSet={Number(mapSet)} mapNumber={Number(mapNumber)} />
            {mapSet === "6" && mapNumber === "58" ? <img src={`${process.env.PUBLIC_URL}/derpybarba.png`} className="popup" alt="" /> : null}
        </>
    )
}