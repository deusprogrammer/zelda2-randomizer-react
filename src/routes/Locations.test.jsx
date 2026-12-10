import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "jotai";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { romAtom } from "../atoms/rom.atom";
import { getLocationAnalysis } from "../lib/zelda2/Z2LocationAnalysis";
import Locations from "./Locations";

jest.mock("../lib/zelda2/Z2LocationAnalysis", () => ({
    getLocationAnalysis: jest.fn(), LOCATION_ASSUMPTIONS: ["Read-only validation; Fairy can cross Saria's water."]
}));

const rom = { rawBytes: new Uint8Array([1]) };
let run;
const renderPage = (path = "/locations/LIFE_TOWN_N", loaded = rom) => render(
    <Provider initialValues={[[romAtom, loaded]]}>
        <MemoryRouter initialEntries={[path]}><Routes>
            <Route path="/locations/:locationId" element={<Locations />} />
            <Route path="/locations" element={<Locations />} />
        </Routes></MemoryRouter>
    </Provider>
);

beforeEach(() => {
    jest.clearAllMocks();
    const entry = { id: "LIFE_TOWN_N", mapSet: 4, mapNumber: 8, entrance: "RIGHT" };
    const other = { id: "BROKEN" };
    run = { catalog: [entry, other, { id: "JUMP_CAVE_N" }],
        results: new Map([[entry.id, { entry, rooms: [6, 7, 8], warnings: [], partial: true,
            semantics: { entry: [], spell: [], ability: [], completion: [] },
            rows: [{ kind: "link", label: "LIFE_TOWN_S", actual: ["FAIRY"], comparison: "stricter",
                expected: ["FAIRY | JUMP | BAGU_SAUCE"], semantic: [["BAGU_SAUCE"]], arrival: "RIGHT" }] }],
        [other.id, { entry: other, error: "Missing side-view room 9." }]]),
        analyze: jest.fn(() => Promise.resolve()), analyzeAll: jest.fn(() => Promise.resolve()),
        subscribe: jest.fn(() => jest.fn()) };
    getLocationAnalysis.mockReturnValue(run);
});

test("no ROM offers an upload link and does not start analysis", () => {
    renderPage("/locations", null);
    expect(screen.getByText(/load a vanilla rom/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "home page" })).toHaveAttribute("href", "/");
    expect(getLocationAnalysis).not.toHaveBeenCalled();
});

test("shows physical and scripted requirements separately, with source-room links and read-only scope", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Location traversal" })).toBeInTheDocument();
    expect(screen.getByText(/Generation continues to use its existing requirements/)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText('["FAIRY"]')).toBeInTheDocument();
    expect(within(table).getByText('["FAIRY | JUMP | BAGU_SAUCE"]')).toBeInTheDocument();
    expect(within(table).getByText('[["BAGU_SAUCE"]]')).toBeInTheDocument();
    expect(screen.getByText(/Partial physical comparison/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "6" })).toHaveAttribute("href", "/maps/4/6");
    expect(run.analyze).toHaveBeenCalledWith("LIFE_TOWN_N");
    expect(screen.getByRole("button", { name: "Analyze all locations" })).toBeEnabled();
});

test("location selection navigates and displays explicit analysis failures", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "BROKEN" } });
    expect(run.analyze).toHaveBeenLastCalledWith("BROKEN");
    expect(screen.getAllByRole("alert").some(alert => alert.textContent.includes("Location analysis failed: Missing side-view room 9."))).toBe(true);
});

test("unknown locations and unfinished analysis are distinguishable", () => {
    const view = renderPage("/locations/UNKNOWN");
    expect(screen.getAllByRole("alert").some(alert => alert.textContent.includes('Unknown location "UNKNOWN"'))).toBe(true);
    expect(run.analyze).not.toHaveBeenCalled();
    view.unmount();
    renderPage("/locations/JUMP_CAVE_N");
    expect(screen.getByText("Analyzing location rooms...")).toBeInTheDocument();
    expect(run.analyze).toHaveBeenCalledWith("JUMP_CAVE_N");
});

test("all-location analysis is user initiated", async () => {
    renderPage();
    expect(run.analyzeAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Analyze all locations" }));
    expect(run.analyzeAll).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "Analyze all locations" })).toBeEnabled());
});
