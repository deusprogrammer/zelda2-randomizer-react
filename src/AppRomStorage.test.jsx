import { render, screen } from "@testing-library/react";
import { Provider } from "jotai";
import App from "./App";
import { restoreVanillaRom } from "./lib/zelda2/Z2RomStorage";
import { toast } from "react-toastify";

jest.mock("./lib/zelda2/Z2RomStorage", () => ({ restoreVanillaRom: jest.fn() }));
jest.mock("./routes/Home", () => () => <div>Upload a ROM</div>);
jest.mock("./routes/Map", () => () => {
    const { useAtom } = require("jotai");
    const { cleanRomAtom, romAtom } = require("./atoms/rom.atom");
    const [rom] = useAtom(romAtom);
    const [clean] = useAtom(cleanRomAtom);
    return <div>{rom && clean === rom.rawBytes ? "Restored map and clean input" : "Missing ROM"}</div>;
});
jest.mock("./routes/TerrainGeneratorTest", () => () => null);
jest.mock("react-markdown", () => ({ children }) => <div>{children}</div>);
jest.mock("react-toastify", () => ({ ToastContainer: () => null, toast: { error: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState({}, "", "/");
});
afterEach(() => {
    window.history.replaceState({}, "", "/");
    jest.restoreAllMocks();
});

test("restores both ROM atoms before a deep-linked room mounts", async () => {
    window.history.replaceState({}, "", "/maps/0/0");
    restoreVanillaRom.mockReturnValue({ rawBytes: new Uint8Array([1, 2, 3]) });
    render(<Provider><App /></Provider>);
    expect(await screen.findByText("Restored map and clean input")).toBeInTheDocument();
    expect(screen.getByText(/Version 3.0.0-rc/)).toBeInTheDocument();
});

test("reports corrupt or inaccessible storage and leaves file upload available", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    restoreVanillaRom.mockImplementation(() => { throw new Error("Corrupt saved ROM"); });
    render(<Provider><App /></Provider>);
    expect(await screen.findByText("Upload a ROM")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Please select your ROM again"));
    expect(log).toHaveBeenCalled();
});
