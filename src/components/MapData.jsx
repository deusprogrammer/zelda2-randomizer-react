import { useNavigate } from "react-router";
import { WORLD_INDEX_MAPPINGS, WORLD_MAPPINGS } from "../lib/zelda2/Z2Data";
import HexValue from "./HexValue";

export default ({overworld: {locations, worldNumber}}) => {
    const navigate = useNavigate();

    return (
        <div className="table-scroll" tabIndex={0} aria-label="Scrollable location data">
        <table className="data-table striped row-labeled col-labeled link-rows">
            <tbody>
            <tr>
                <th></th>
                <th>x</th>
                <th>y</th>
                <th>external</th>
                <th>caveSeg</th>
                <th>reserved</th>
                <th>mapSet</th>
                <th>mapNumber</th>
                <th>hPosEnt</th>
                <th>continent</th>
                <th>world</th>
                <th>rightEnt</th>
                <th>passThrough</th>
                <th>fallInto</th>
                <th>ROM Address</th>
            </tr>
            {Object.keys(locations).filter(key => !key.startsWith("_")).map((key) => {
                let {x, y, external, caveSeg, reserved, mapNumber, continent, hPosEnt, mapSet, rightEnt, passThrough, fallInto, _offset, connector, destinationName} = locations[key];
                let mapIndex;
                if (mapSet === 0 && continent === 0) {      // Overworld
                    mapIndex = worldNumber;
                } else if (mapSet === 1 || mapSet === 2) {  // Towns
                    mapIndex = 4;
                } else if (mapSet > 2) {
                    mapIndex = mapSet + 2;                  // Palaces
                }

                return (
                    <tr key={key} onClick={connector ? undefined : () => {navigate(`${process.env.PUBLIC_URL}/maps/${mapIndex}/${mapNumber}${/^P[1-6]$/.test(key) ? `?palace=${key}` : ""}`)}}>
                        <td>{key}</td>
                        <td>{x}</td>
                        <td>{y}</td>
                        <td>{external}</td>
                        <td>{caveSeg}</td>
                        <td>{reserved}</td>
                        <td>{mapIndex}</td>
                        <td>{mapNumber}</td>
                        <td>{hPosEnt}</td>
                        <td>{connector ? destinationName : continent === 0 && mapSet === 0 ? "self" : WORLD_INDEX_MAPPINGS[continent]}</td>
                        <td>{connector ? "Continent connector" : WORLD_MAPPINGS[mapSet]}</td>
                        <td>{rightEnt}</td>
                        <td>{passThrough}</td>
                        <td>{fallInto}</td>
                        <td><HexValue>{_offset}</HexValue></td>
                    </tr>
                )
            })}
            </tbody>
        </table>
        </div>
    )
}