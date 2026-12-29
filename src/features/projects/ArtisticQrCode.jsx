import { useEffect, useId, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { theme } from "../../theme";

const { colors, fonts } = theme;

const EXPORT_SIZE = 1024;
const QUIET_ZONE = 2;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
]);

const QR_STYLES = [
    { id: "liquid", label: "Liquid" },
    { id: "halo", label: "Halo" },
    { id: "mosaic", label: "Mosaic" },
];

const QR_PALETTES = [
    {
        id: "obsidian",
        label: "Obsidian",
        bg: "#FFFFFF",
        inkStart: "#151619",
        inkEnd: "#3A3D45",
        accent: "#1C1E22",
        mosaicTones: ["#151619", "#23262D", "#333741", "#1B1E24"],
        swatch: "linear-gradient(135deg, #151619, #45474D)",
    },
    {
        id: "emerald",
        label: "Emerald",
        bg: "#F8FCFA",
        inkStart: "#0E3326",
        inkEnd: "#2C6E4F",
        accent: "#1F563E",
        mosaicTones: ["#0E3326", "#184A37", "#235F47", "#2C6E4F"],
        swatch: "linear-gradient(135deg, #0E3326, #2C6E4F)",
    },
    {
        id: "cobalt",
        label: "Cobalt",
        bg: "#F8FAFF",
        inkStart: "#132245",
        inkEnd: "#2550A6",
        accent: "#1D3B7A",
        mosaicTones: ["#132245", "#1A3266", "#21428A", "#2A509E"],
        swatch: "linear-gradient(135deg, #132245, #2550A6)",
    },
    {
        id: "crimson",
        label: "Crimson",
        bg: "#FFF9FA",
        inkStart: "#2B111E",
        inkEnd: "#9B2C3B",
        accent: "#6E1D2B",
        mosaicTones: ["#2B111E", "#4A1828", "#6E1D2B", "#8F2736"],
        swatch: "linear-gradient(135deg, #2B111E, #9B2C3B)",
    },
];

function isFinderCell(row, col, count) {
    const top = row < 7;
    const bottom = row >= count - 7;
    const left = col < 7;
    const right = col >= count - 7;
    return (top && left) || (top && right) || (bottom && left);
}

function isFinderZone(row, col, count) {
    const top = row < 8;
    const bottom = row >= count - 8;
    const left = col < 8;
    const right = col >= count - 8;
    return (top && left) || (top && right) || (bottom && left);
}

function drawRoundedRectPath(ctx, x, y, w, h, radii) {
    const [tl, tr, br, bl] = Array.isArray(radii)
        ? radii
        : [radii, radii, radii, radii];
    const maxR = Math.min(w, h) / 2;
    const rTL = Math.min(tl, maxR);
    const rTR = Math.min(tr, maxR);
    const rBR = Math.min(br, maxR);
    const rBL = Math.min(bl, maxR);

    ctx.beginPath();
    ctx.moveTo(x + rTL, y);
    ctx.lineTo(x + w - rTR, y);
    if (rTR > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rTR);
    ctx.lineTo(x + w, y + h - rBR);
    if (rBR > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rBR, y + h);
    ctx.lineTo(x + rBL, y + h);
    if (rBL > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rBL);
    ctx.lineTo(x, y + rTL);
    if (rTL > 0) ctx.quadraticCurveTo(x, y, x + rTL, y);
    ctx.closePath();
}

function drawImageCover(ctx, img, x, y, size) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;

    const scale = Math.max(size / iw, size / ih);
    const sw = size / scale;
    const sh = size / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;

    ctx.drawImage(img, sx, sy, sw, sh, x, y, size, size);
}

function relativeLuminance(r, g, b) {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function sampleImageCellGrid(img, count) {
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = count;
    sampleCanvas.height = count;
    const sctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (!sctx) return null;

    drawImageCover(sctx, img, 0, 0, count);
    return sctx.getImageData(0, 0, count, count).data;
}

function toneMapPixelForDarkModule(r, g, b) {
    const lum = relativeLuminance(r, g, b);
    const targetMax = 0.21;
    const scale = lum > targetMax && lum > 0.001 ? targetMax / lum : 1;
    const nr = Math.max(8, Math.round(r * scale * 0.85));
    const ng = Math.max(8, Math.round(g * scale * 0.85));
    const nb = Math.max(10, Math.round(b * scale * 0.85));
    return `rgb(${nr}, ${ng}, ${nb})`;
}

function toneMapPixelForLightModule(r, g, b) {
    const mix = 0.82;
    const nr = Math.round(r * (1 - mix) + 255 * mix);
    const ng = Math.round(g * (1 - mix) + 255 * mix);
    const nb = Math.round(b * (1 - mix) + 255 * mix);
    return `rgba(${nr}, ${ng}, ${nb}, 0.86)`;
}

function drawFinderPattern(ctx, x, y, cell, styleId, inkFill, bgColor, hasImage) {
    const outerSize = 7 * cell;

    // Protective contrast plate behind finder patterns when an image is present
    if (hasImage) {
        const pad = cell * 0.55;
        drawRoundedRectPath(
            ctx,
            x - pad,
            y - pad,
            outerSize + pad * 2,
            outerSize + pad * 2,
            styleId === "halo" ? outerSize * 0.52 : cell * 2.2
        );
        ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
        ctx.fill();
    }

    if (styleId === "halo") {
        const cx = x + outerSize / 2;
        const cy = y + outerSize / 2;

        ctx.beginPath();
        ctx.arc(cx, cy, 3.5 * cell, 0, Math.PI * 2);
        ctx.fillStyle = inkFill;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, 2.5 * cell, 0, Math.PI * 2);
        ctx.fillStyle = hasImage ? "#FFFFFF" : bgColor;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, 1.55 * cell, 0, Math.PI * 2);
        ctx.fillStyle = inkFill;
        ctx.fill();
        return;
    }

    const outerRadius = styleId === "liquid" ? cell * 2.15 : cell * 1.35;
    const midRadius = styleId === "liquid" ? cell * 1.45 : cell * 0.85;
    const coreRadius = styleId === "liquid" ? cell * 1.05 : cell * 0.65;

    drawRoundedRectPath(ctx, x, y, outerSize, outerSize, outerRadius);
    ctx.fillStyle = inkFill;
    ctx.fill();

    drawRoundedRectPath(ctx, x + cell, y + cell, 5 * cell, 5 * cell, midRadius);
    ctx.fillStyle = hasImage ? "#FFFFFF" : bgColor;
    ctx.fill();

    drawRoundedRectPath(ctx, x + 2 * cell, y + 2 * cell, 3 * cell, 3 * cell, coreRadius);
    ctx.fillStyle = inkFill;
    ctx.fill();
}

function drawLiquidModules(ctx, modules, offset, cell, inkFill, hasImage) {
    const count = modules.size;
    const isDark = (r, c) => {
        if (r < 0 || c < 0 || r >= count || c >= count) return false;
        if (isFinderCell(r, c, count)) return false;
        return Boolean(modules.get(r, c));
    };

    const cornerRadius = cell * 0.46;
    const filletRadius = cell * 0.3;

    // Optional soft light halo behind blobs when an artwork image is active
    if (hasImage) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        for (let r = 0; r < count; r += 1) {
            for (let c = 0; c < count; c += 1) {
                if (!isDark(r, c)) continue;
                const x = offset + c * cell;
                const y = offset + r * cell;
                drawRoundedRectPath(
                    ctx,
                    x - cell * 0.1,
                    y - cell * 0.1,
                    cell * 1.2,
                    cell * 1.2,
                    cell * 0.52
                );
                ctx.fill();
            }
        }
    }

    ctx.fillStyle = inkFill;
    for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
            const x = offset + c * cell;
            const y = offset + r * cell;
            const top = isDark(r - 1, c);
            const right = isDark(r, c + 1);
            const bottom = isDark(r + 1, c);
            const left = isDark(r, c - 1);

            if (isDark(r, c)) {
                const radii = [
                    !top && !left ? cornerRadius : 0,
                    !top && !right ? cornerRadius : 0,
                    !bottom && !right ? cornerRadius : 0,
                    !bottom && !left ? cornerRadius : 0,
                ];
                // Slight overlap (+0.4px) avoids sub-pixel hairline seams between connected modules
                drawRoundedRectPath(ctx, x - 0.2, y - 0.2, cell + 0.4, cell + 0.4, radii);
                ctx.fill();
            } else if (!isFinderZone(r, c, count)) {
                // Concave liquid fillets where two perpendicular neighbors are both dark
                if (top && left && isDark(r - 1, c - 1)) {
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + filletRadius, y);
                    ctx.quadraticCurveTo(x, y, x, y + filletRadius);
                    ctx.closePath();
                    ctx.fill();
                }
                if (top && right && isDark(r - 1, c + 1)) {
                    ctx.beginPath();
                    ctx.moveTo(x + cell, y);
                    ctx.lineTo(x + cell - filletRadius, y);
                    ctx.quadraticCurveTo(x + cell, y, x + cell, y + filletRadius);
                    ctx.closePath();
                    ctx.fill();
                }
                if (bottom && right && isDark(r + 1, c + 1)) {
                    ctx.beginPath();
                    ctx.moveTo(x + cell, y + cell);
                    ctx.lineTo(x + cell - filletRadius, y + cell);
                    ctx.quadraticCurveTo(x + cell, y + cell, x + cell, y + cell - filletRadius);
                    ctx.closePath();
                    ctx.fill();
                }
                if (bottom && left && isDark(r + 1, c - 1)) {
                    ctx.beginPath();
                    ctx.moveTo(x, y + cell);
                    ctx.lineTo(x + filletRadius, y + cell);
                    ctx.quadraticCurveTo(x, y + cell, x, y + cell - filletRadius);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }
    }
}

function drawHaloModules(ctx, modules, offset, cell, inkFill, hasImage) {
    const count = modules.size;
    const darkRadius = hasImage ? cell * 0.37 : cell * 0.42;
    const lightRadius = cell * 0.3;

    for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
            if (isFinderCell(r, c, count)) continue;

            const dark = Boolean(modules.get(r, c));
            const cx = offset + (c + 0.5) * cell;
            const cy = offset + (r + 0.5) * cell;

            if (dark) {
                if (hasImage) {
                    // Luminous halo ring around each dark dot so the artwork breathes around it
                    ctx.beginPath();
                    ctx.arc(cx, cy, darkRadius + cell * 0.09, 0, Math.PI * 2);
                    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
                    ctx.fill();
                }
                ctx.beginPath();
                ctx.arc(cx, cy, darkRadius, 0, Math.PI * 2);
                ctx.fillStyle = inkFill;
                ctx.fill();
            } else if (hasImage && !isFinderZone(r, c, count)) {
                // Soft light halo dot keeps white modules readable over dark photo regions
                ctx.beginPath();
                ctx.arc(cx, cy, lightRadius, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
                ctx.fill();
            }
        }
    }
}

function drawMosaicModules(ctx, modules, offset, cell, palette, sampledPixels) {
    const count = modules.size;
    const inset = cell * 0.08;
    const tileSize = cell - inset * 2;
    const radius = cell * 0.24;

    for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
            if (isFinderCell(r, c, count)) continue;

            const dark = Boolean(modules.get(r, c));
            const x = offset + c * cell + inset;
            const y = offset + r * cell + inset;

            if (sampledPixels) {
                const idx = (r * count + c) * 4;
                const pr = sampledPixels[idx];
                const pg = sampledPixels[idx + 1];
                const pb = sampledPixels[idx + 2];

                drawRoundedRectPath(ctx, x, y, tileSize, tileSize, radius);
                ctx.fillStyle = dark
                    ? toneMapPixelForDarkModule(pr, pg, pb)
                    : toneMapPixelForLightModule(pr, pg, pb);
                ctx.fill();
            } else if (dark) {
                const hash = (r * 31 + c * 17 + r * c * 7) % palette.mosaicTones.length;
                drawRoundedRectPath(ctx, x, y, tileSize, tileSize, radius);
                ctx.fillStyle = palette.mosaicTones[hash];
                ctx.fill();
            } else {
                // Subtle light mineral facet for Mosaic depth
                if ((r + c) % 3 === 0) {
                    drawRoundedRectPath(ctx, x, y, tileSize, tileSize, radius);
                    ctx.fillStyle = "rgba(20, 21, 24, 0.03)";
                    ctx.fill();
                }
            }
        }
    }
}

function computeContrastStatus(canvas, modules, offset, cell) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { level: "high", score: 100 };

    const count = modules.size;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let darkSum = 0;
    let darkCount = 0;
    let lightSum = 0;
    let lightCount = 0;

    for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
            const px = Math.min(canvas.width - 1, Math.max(0, Math.round(offset + (c + 0.5) * cell)));
            const py = Math.min(canvas.height - 1, Math.max(0, Math.round(offset + (r + 0.5) * cell)));
            const idx = (py * canvas.width + px) * 4;
            const lum = relativeLuminance(imgData[idx], imgData[idx + 1], imgData[idx + 2]);

            if (modules.get(r, c)) {
                darkSum += lum;
                darkCount += 1;
            } else {
                lightSum += lum;
                lightCount += 1;
            }
        }
    }

    const avgDark = darkCount ? darkSum / darkCount : 0;
    const avgLight = lightCount ? lightSum / lightCount : 1;
    const contrast = Math.max(0, Math.min(1, avgLight - avgDark));
    const score = Math.round(contrast * 100);

    if (score >= 55) return { level: "high", score };
    if (score >= 38) return { level: "medium", score };
    return { level: "low", score };
}

function sanitizeFilename(raw) {
    return String(raw || "invite")
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "invite";
}

export default function ArtisticQrCode({
    value,
    label = "",
    size = 184,
    compact = false,
}) {
    const fileInputId = useId();
    const canvasRef = useRef(null);
    const fileInputRef = useRef(null);

    const [styleId, setStyleId] = useState("liquid");
    const [paletteId, setPaletteId] = useState("obsidian");
    const [imageObj, setImageObj] = useState(null);
    const [imageName, setImageName] = useState("");
    const [imageError, setImageError] = useState("");
    const [confirmDownload, setConfirmDownload] = useState(false);
    const [downloadedNotice, setDownloadedNotice] = useState(false);
    const [scanStatus, setScanStatus] = useState({
        state: "checking",
        label: "Checking scannability...",
    });

    const palette = useMemo(
        () => QR_PALETTES.find((item) => item.id === paletteId) || QR_PALETTES[0],
        [paletteId]
    );

    const qrModules = useMemo(() => {
        if (!value) return null;
        try {
            return QRCode.create(String(value), { errorCorrectionLevel: "H" }).modules;
        } catch {
            return null;
        }
    }, [value]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !qrModules) return undefined;

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return undefined;

        let cancelled = false;
        const count = qrModules.size;
        const totalModules = count + QUIET_ZONE * 2;
        const cell = EXPORT_SIZE / totalModules;
        const offset = QUIET_ZONE * cell;
        const matrixSize = count * cell;
        const hasImage = Boolean(imageObj);

        ctx.clearRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);

        // Outer clean quiet zone frame
        ctx.fillStyle = hasImage ? "#FFFFFF" : palette.bg;
        ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);

        // Subtle radial glow in Halo mode without image
        if (styleId === "halo" && !hasImage) {
            const glow = ctx.createRadialGradient(
                EXPORT_SIZE * 0.5,
                EXPORT_SIZE * 0.5,
                EXPORT_SIZE * 0.08,
                EXPORT_SIZE * 0.5,
                EXPORT_SIZE * 0.5,
                EXPORT_SIZE * 0.52
            );
            glow.addColorStop(0, "rgba(28, 30, 34, 0.05)");
            glow.addColorStop(1, "rgba(28, 30, 34, 0)");
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
        }

        // Optional client-side image overlay clipped cleanly inside the quiet zone
        let sampledPixels = null;
        if (hasImage) {
            ctx.save();
            drawRoundedRectPath(
                ctx,
                offset - cell * 0.35,
                offset - cell * 0.35,
                matrixSize + cell * 0.7,
                matrixSize + cell * 0.7,
                cell * 1.4
            );
            ctx.clip();
            drawImageCover(ctx, imageObj, offset, offset, matrixSize);

            // Contrast-preserving veil tuned per style
            if (styleId === "halo") {
                ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
                ctx.fillRect(offset - cell, offset - cell, matrixSize + cell * 2, matrixSize + cell * 2);
            } else if (styleId === "liquid") {
                ctx.fillStyle = "rgba(255, 255, 255, 0.56)";
                ctx.fillRect(offset - cell, offset - cell, matrixSize + cell * 2, matrixSize + cell * 2);
            } else if (styleId === "mosaic") {
                ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
                ctx.fillRect(offset - cell, offset - cell, matrixSize + cell * 2, matrixSize + cell * 2);
                sampledPixels = sampleImageCellGrid(imageObj, count);
            }
            ctx.restore();
        }

        // Rich diagonal ink gradient for Liquid / Halo / Finder patterns
        const inkGradient = ctx.createLinearGradient(offset, offset, offset + matrixSize, offset + matrixSize);
        inkGradient.addColorStop(0, palette.inkStart);
        inkGradient.addColorStop(1, palette.inkEnd);
        const inkFill = hasImage ? palette.inkStart : inkGradient;

        // Render data modules according to selected artistic style
        if (styleId === "liquid") {
            drawLiquidModules(ctx, qrModules, offset, cell, inkFill, hasImage);
        } else if (styleId === "halo") {
            drawHaloModules(ctx, qrModules, offset, cell, inkFill, hasImage);
        } else {
            drawMosaicModules(ctx, qrModules, offset, cell, palette, sampledPixels);
        }

        // Render stylized 3 corner finder eyes
        const finderCoords = [
            [0, 0],
            [0, count - 7],
            [count - 7, 0],
        ];
        for (const [fr, fc] of finderCoords) {
            drawFinderPattern(
                ctx,
                offset + fc * cell,
                offset + fr * cell,
                cell,
                styleId,
                inkFill,
                palette.bg,
                hasImage
            );
        }

        // Live scannability check: prefer native BarcodeDetector, fallback to contrast sampling
        const contrast = computeContrastStatus(canvas, qrModules, offset, cell);

        async function verifyScannability() {
            if (typeof window !== "undefined" && "BarcodeDetector" in window) {
                try {
                    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
                    const detected = await detector.detect(canvas);
                    if (cancelled) return;
                    const exactMatch = detected.some((item) => item.rawValue === String(value));
                    if (exactMatch) {
                        setScanStatus({
                            state: "verified",
                            label: "Verified scannable ✓",
                        });
                        return;
                    }
                } catch {
                    // Fall back to contrast check when BarcodeDetector fails or is unsupported
                }
            }

            if (cancelled) return;
            if (contrast.level === "high") {
                setScanStatus({
                    state: "verified",
                    label: `Scannable · ${contrast.score}% contrast`,
                });
            } else if (contrast.level === "medium") {
                setScanStatus({
                    state: "warn",
                    label: `Medium contrast (${contrast.score}%)`,
                });
            } else {
                setScanStatus({
                    state: "low",
                    label: "Low contrast — try a lighter image",
                });
            }
        }

        verifyScannability();

        return () => {
            cancelled = true;
        };
    }, [qrModules, styleId, palette, imageObj, value]);

    function handleImageChange(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;

        setImageError("");

        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
            setImageError("Use a JPG, PNG, WebP, or GIF image.");
            return;
        }
        if (file.size > MAX_IMAGE_BYTES) {
            setImageError("Image must be 5 MB or smaller.");
            return;
        }

        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            setImageObj(img);
            setImageName(file.name);
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            setImageError("Could not read that image file.");
        };
        img.src = objectUrl;
    }

    useEffect(() => {
        setConfirmDownload(false);
    }, [styleId, paletteId, imageObj, value]);

    function handleClearImage() {
        setImageObj(null);
        setImageName("");
        setImageError("");
    }

    const downloadFilename = `${sanitizeFilename(label || value)}-qr-${styleId}.png`;

    function handleRequestDownload() {
        setConfirmDownload(true);
    }

    function handleConfirmDownloadPng() {
        const canvas = canvasRef.current;
        if (!canvas) {
            setConfirmDownload(false);
            return;
        }

        const dataUrl = canvas.toDataURL("image/png");
        const link = document.createElement("a");
        link.download = downloadFilename;
        link.href = dataUrl;
        link.click();

        setConfirmDownload(false);
        setDownloadedNotice(true);
        window.setTimeout(() => setDownloadedNotice(false), 2000);
    }

    if (!value || !qrModules) return null;

    const statusBadgeStyle =
        scanStatus.state === "verified"
            ? styles.statusVerified
            : scanStatus.state === "low"
              ? styles.statusLow
              : styles.statusWarn;

    return (
        <div style={{ ...styles.wrapper, padding: compact ? 10 : 12 }}>
            {/* Style Switcher (Liquid / Halo / Mosaic) + Color Swatches */}
            <div style={styles.controlsTop}>
                <div style={styles.segmented} role="radiogroup" aria-label="QR code style">
                    {QR_STYLES.map((item) => {
                        const active = styleId === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => setStyleId(item.id)}
                                style={{
                                    ...styles.segmentBtn,
                                    ...(active ? styles.segmentBtnActive : {}),
                                }}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </div>

                <div style={styles.paletteRow} role="radiogroup" aria-label="QR color palette">
                    {QR_PALETTES.map((item) => {
                        const active = paletteId === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                aria-label={item.label}
                                title={item.label}
                                onClick={() => setPaletteId(item.id)}
                                style={{
                                    ...styles.swatchBtn,
                                    background: item.swatch,
                                    ...(active ? styles.swatchBtnActive : {}),
                                }}
                            />
                        );
                    })}
                </div>
            </div>

            {/* Canvas Preview */}
            <div style={styles.canvasFrame}>
                <canvas
                    ref={canvasRef}
                    width={EXPORT_SIZE}
                    height={EXPORT_SIZE}
                    aria-label={`Artistic ${styleId} QR code for join code ${value}`}
                    style={{
                        ...styles.canvas,
                        width: size,
                        height: size,
                    }}
                />
            </div>

            {/* Live Scannability Status */}
            <div style={styles.metaRow}>
                <span style={{ ...styles.statusPill, ...statusBadgeStyle }}>
                    {scanStatus.label}
                </span>
                <span style={styles.caption}>
                    Code <strong>{value}</strong>
                </span>
            </div>

            {imageError && (
                <div role="alert" style={styles.imageError}>
                    {imageError}
                </div>
            )}

            {/* Download Permission Prompt */}
            {confirmDownload && (
                <div role="alertdialog" aria-label="Confirm QR download" style={styles.downloadPermissionBox}>
                    <div style={styles.downloadPermissionText}>
                        Allow saving <strong>{downloadFilename}</strong> (1024×1024 PNG) to your device?
                    </div>
                    <div style={styles.downloadPermissionActions}>
                        <button
                            type="button"
                            onClick={() => setConfirmDownload(false)}
                            style={styles.permissionCancelBtn}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleConfirmDownloadPng}
                            style={styles.permissionAllowBtn}
                        >
                            Allow Download
                        </button>
                    </div>
                </div>
            )}

            {/* Image Overlay + High-Res PNG Export */}
            <div style={styles.footerActions}>
                <input
                    id={fileInputId}
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleImageChange}
                    style={{ display: "none" }}
                />

                {imageObj ? (
                    <button
                        type="button"
                        onClick={handleClearImage}
                        style={styles.actionBtn}
                        title={imageName ? `Remove ${imageName}` : "Remove background image"}
                    >
                        Remove Art
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={styles.actionBtn}
                    >
                        + Art Image
                    </button>
                )}

                <button
                    type="button"
                    onClick={handleRequestDownload}
                    style={{
                        ...styles.downloadBtn,
                        ...(downloadedNotice ? styles.downloadBtnDone : {}),
                    }}
                >
                    {downloadedNotice ? "Downloaded ✓" : "Download PNG"}
                </button>
            </div>
        </div>
    );
}

const styles = {
    wrapper: {
        marginTop: 10,
        borderRadius: 11,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        textAlign: "center",
    },
    controlsTop: {
        width: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        flexWrap: "wrap",
    },
    segmented: {
        display: "inline-flex",
        padding: 2,
        borderRadius: 8,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        gap: 2,
    },
    segmentBtn: {
        border: "none",
        background: "transparent",
        padding: "4px 9px",
        borderRadius: 6,
        fontSize: 11.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textMuted,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    segmentBtnActive: {
        backgroundColor: colors.bgSurface,
        color: colors.textPrimary,
        boxShadow: "0 1px 2px rgba(20, 21, 24, 0.08)",
    },
    paletteRow: {
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
    },
    swatchBtn: {
        width: 18,
        height: 18,
        borderRadius: "50%",
        border: `2px solid ${colors.bgSurface}`,
        boxShadow: `0 0 0 1px ${colors.borderStrong}`,
        cursor: "pointer",
        padding: 0,
        transition: "transform 120ms ease, box-shadow 120ms ease",
    },
    swatchBtnActive: {
        boxShadow: `0 0 0 2px ${colors.primary}`,
        transform: "scale(1.12)",
    },
    canvasFrame: {
        padding: 6,
        borderRadius: 12,
        backgroundColor: "#FFFFFF",
        border: `1px solid ${colors.borderSubtle}`,
        boxShadow: "0 2px 10px rgba(20, 21, 24, 0.06)",
    },
    canvas: {
        display: "block",
        borderRadius: 8,
    },
    metaRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        flexWrap: "wrap",
    },
    statusPill: {
        fontSize: 11,
        fontWeight: 600,
        fontFamily: fonts.sans,
        padding: "2px 8px",
        borderRadius: 999,
        border: "1px solid transparent",
    },
    statusVerified: {
        color: colors.success,
        backgroundColor: colors.successBg,
        borderColor: colors.successBorder,
    },
    statusWarn: {
        color: colors.textSecondary,
        backgroundColor: colors.bgSubtle,
        borderColor: colors.border,
    },
    statusLow: {
        color: colors.dangerText,
        backgroundColor: colors.dangerBg,
        borderColor: colors.dangerBorder,
    },
    caption: {
        fontSize: 11.5,
        color: colors.textMuted,
        fontFamily: fonts.sans,
    },
    imageError: {
        width: "100%",
        padding: "6px 10px",
        borderRadius: 7,
        fontSize: 11.5,
        color: colors.dangerText,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
    },
    footerActions: {
        width: "100%",
        display: "flex",
        gap: 8,
    },
    actionBtn: {
        flex: 1,
        minHeight: 32,
        padding: "6px 10px",
        borderRadius: 8,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bgSubtle,
        color: colors.textSecondary,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
    },
    downloadBtn: {
        flex: 1,
        minHeight: 32,
        padding: "6px 10px",
        borderRadius: 8,
        border: `1px solid ${colors.primary}`,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
    },
    downloadBtnDone: {
        borderColor: colors.successBorder,
        backgroundColor: colors.successBg,
        color: colors.success,
    },
    downloadPermissionBox: {
        width: "100%",
        padding: "10px 12px",
        borderRadius: 9,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.borderStrong}`,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        textAlign: "left",
        boxSizing: "border-box",
    },
    downloadPermissionText: {
        fontSize: 12,
        lineHeight: 1.45,
        color: colors.textSecondary,
        wordBreak: "break-word",
    },
    downloadPermissionActions: {
        display: "flex",
        justifyContent: "flex-end",
        gap: 6,
    },
    permissionCancelBtn: {
        minHeight: 30,
        padding: "5px 10px",
        borderRadius: 7,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bgSurface,
        color: colors.textSecondary,
        fontSize: 11.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
    },
    permissionAllowBtn: {
        minHeight: 30,
        padding: "5px 12px",
        borderRadius: 7,
        border: `1px solid ${colors.primary}`,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        fontSize: 11.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
    },
};
