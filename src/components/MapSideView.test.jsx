import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MapSideView from "./MapSideView";

jest.mock("./MapSideViewDisplay", () => ({ steps }) => <div data-testid="rendered-step">{steps}</div>);
jest.mock("./MapSideViewExitData", () => () => null);

const level = {
    mapSetNumber: 0,
    header: { objectSet: 0, _metadata: { objectSet: { offset: 1 } } },
    enemyData: { enemies: [] },
    levelElements: [
        { yPosition: 14, advanceCursor: 1, objectNumber: 0, _offset: 10 },
        { yPosition: 13, advanceCursor: 0, objectNumber: 15, _offset: 12 },
        { yPosition: 13, advanceCursor: 3, objectNumber: 0, _offset: 14 }
    ]
};
const viewer = (map = level) => <MemoryRouter><MapSideView map={map} /></MemoryRouter>;
const expectStep = step => {
    expect(screen.getByTestId("rendered-step")).toHaveTextContent(String(step));
    const rows = within(screen.getByRole("table", { name: "Level commands" })).getAllByRole("row").slice(1);
    expect(rows.filter(row => row.getAttribute("aria-current") === "step")).toEqual([rows[step < 0 ? 3 : step]]);
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("animation renders the highlighted command once per tick, then the complete room, and loops", () => {
    render(viewer());
    expectStep(-1);
    fireEvent.click(screen.getByRole("button", { name: "Animate", exact: true }));
    expectStep(0);
    for (const step of [1, 2, -1, 0]) {
        act(() => jest.advanceTimersByTime(1000));
        expectStep(step);
    }
});

test("stopping pauses the current command; resuming and selecting a row stay synchronized", () => {
    render(viewer());
    fireEvent.click(screen.getByRole("button", { name: "Animate", exact: true }));
    act(() => jest.advanceTimersByTime(1000));
    fireEvent.click(screen.getByRole("button", { name: "Stop Animation" }));
    act(() => jest.advanceTimersByTime(5000));
    expectStep(1);
    fireEvent.click(screen.getByRole("button", { name: "Animate", exact: true }));
    act(() => jest.advanceTimersByTime(1000));
    expectStep(2);
    const row = within(screen.getByRole("table", { name: "Level commands" })).getAllByRole("row")[1];
    fireEvent.click(row);
    act(() => jest.advanceTimersByTime(3000));
    expectStep(0);
    expect(screen.getByRole("button", { name: "Animate", exact: true })).toBeEnabled();
    fireEvent.click(screen.getByText("Done", { exact: true }));
    expectStep(-1);
});

test("manual previous/next/complete controls handle the full command range", () => {
    render(viewer());
    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expectStep(2);
    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expectStep(1);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expectStep(2);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expectStep(-1);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expectStep(0);
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Show complete room" }));
    expectStep(-1);
});

test("navigation resets and stops animation, and unmounting clears the timer", () => {
    const view = render(viewer());
    fireEvent.click(screen.getByRole("button", { name: "Animate", exact: true }));
    view.rerender(viewer({ ...level }));
    expectStep(-1);
    expect(screen.getByRole("button", { name: "Animate", exact: true })).toBeEnabled();
    act(() => jest.advanceTimersByTime(3000));
    expectStep(-1);
    fireEvent.click(screen.getByRole("button", { name: "Animate", exact: true }));
    expect(jest.getTimerCount()).toBe(1);
    view.unmount();
    expect(jest.getTimerCount()).toBe(0);
});

test("rooms without commands keep the complete preview and cannot start a timer", () => {
    render(viewer({ ...level, levelElements: [] }));
    expect(screen.getByRole("status")).toHaveTextContent("Complete room");
    for (const name of ["Animate", "Previous step", "Next step"]) {
        expect(screen.getByRole("button", { name, exact: true })).toBeDisabled();
    }
    expect(jest.getTimerCount()).toBe(0);
});
