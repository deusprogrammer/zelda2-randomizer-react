import { useMemo } from "react";

export const useTileAtlas = (graphics, build) => useMemo(() => {
    if (!graphics) return { url: null, error: null };
    try {
        const { width, height, pixels } = build();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Your browser could not create a graphics canvas.");
        const image = context.createImageData(width, height);
        image.data.set(pixels);
        context.putImageData(image, 0, 0);
        return { url: canvas.toDataURL(), error: null };
    } catch (error) {
        console.error("Unable to render ROM graphics:", error);
        return { url: null, error: error.message };
    }
}, [graphics, build]);

export const tileStyle = (url, code) => url && code !== null ? {
    backgroundImage: `url("${url}")`,
    backgroundPosition: `${-(code % 16) * 16}px ${-Math.floor(code / 16) * 16}px`
} : {};

export const GraphicsControls = ({ sprites, onChange, available, error }) => (
    <div className="map-toolbar">
        <label className="toggle-control">
            <input type="checkbox" checked={sprites} disabled={!available} onChange={event => onChange(event.target.checked)} />
            ROM graphics
        </label>
        <span className="muted">{available ? "Tiles extracted locally from your ROM" : "Diagnostic colors (no ROM loaded)"}</span>
        {error && <span role="alert" className="graphics-error">ROM graphics unavailable: {error}. Diagnostic view is still available.</span>}
    </div>
);
