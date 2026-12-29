import { useCallback, useEffect, useId, useRef, useState } from "react";
import jsQR from "jsqr";
import { extractJoinCodeFromText } from "./projects";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

const MAX_QR_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
]);

async function decodeQrFromCanvas(canvas) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || !canvas.width || !canvas.height) return null;

    // 1. Universal pure-JS decoding via jsQR (works in Chrome, Edge, Firefox, Safari)
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
        inversionAttempts: "attemptBoth",
    });
    if (decoded?.data) {
        return decoded.data;
    }

    // 2. Fallback to native BarcodeDetector when available
    if (typeof window !== "undefined" && "BarcodeDetector" in window) {
        try {
            const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
            const results = await detector.detect(canvas);
            if (results?.[0]?.rawValue) {
                return results[0].rawValue;
            }
        } catch {
            // Ignore native detector errors
        }
    }

    return null;
}

export default function QrScannerModal({ onBack, onClose, onCodeScanned }) {
    const titleId = useId();
    const fileInputId = useId();
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const fileInputRef = useRef(null);
    const streamRef = useRef(null);
    const rafRef = useRef(null);
    const lastDecodeAtRef = useRef(0);
    const decodingRef = useRef(false);

    // Phases: "ask" | "requesting" | "scanning" | "denied"
    const [phase, setPhase] = useState("ask");
    const [error, setError] = useState("");
    const [statusNote, setStatusNote] = useState("");

    const stopCamera = useCallback(() => {
        if (rafRef.current) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }
        decodingRef.current = false;
    }, []);

    const handleClose = useCallback(() => {
        stopCamera();
        onClose?.();
    }, [stopCamera, onClose]);

    const handleBack = useCallback(() => {
        stopCamera();
        onBack?.();
    }, [stopCamera, onBack]);

    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                handleClose();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            stopCamera();
        };
    }, [handleClose, stopCamera]);

    const handleDecodedRawText = useCallback(
        (rawText) => {
            const extracted = extractJoinCodeFromText(rawText);
            if (!extracted) {
                setError("QR code found, but it does not contain a valid project join code.");
                return false;
            }
            stopCamera();
            onCodeScanned?.(extracted);
            return true;
        },
        [onCodeScanned, stopCamera]
    );

    // Start frame scanning loop once video element mounts in "scanning" phase
    useEffect(() => {
        if (phase !== "scanning") return undefined;

        const video = videoRef.current;
        const stream = streamRef.current;
        if (!video || !stream) return undefined;

        let active = true;
        video.srcObject = stream;
        video.play().catch(() => {
            if (active) {
                setError("Could not start camera preview. Try again or upload a QR image.");
            }
        });

        async function tick(now) {
            if (!active) return;

            if (
                video.readyState >= 2 &&
                video.videoWidth > 0 &&
                video.videoHeight > 0 &&
                !decodingRef.current &&
                now - lastDecodeAtRef.current >= 110
            ) {
                lastDecodeAtRef.current = now;
                decodingRef.current = true;
                try {
                    const canvas = canvasRef.current;
                    if (canvas) {
                        const targetW = Math.min(video.videoWidth, 640);
                        const scale = targetW / video.videoWidth;
                        const targetH = Math.round(video.videoHeight * scale);
                        if (canvas.width !== targetW || canvas.height !== targetH) {
                            canvas.width = targetW;
                            canvas.height = targetH;
                        }
                        const ctx = canvas.getContext("2d", { willReadFrequently: true });
                        if (ctx) {
                            ctx.drawImage(video, 0, 0, targetW, targetH);
                            const raw = await decodeQrFromCanvas(canvas);
                            if (active && raw) {
                                const accepted = handleDecodedRawText(raw);
                                if (accepted) return;
                            }
                        }
                    }
                } finally {
                    decodingRef.current = false;
                }
            }

            if (active) {
                rafRef.current = window.requestAnimationFrame(tick);
            }
        }

        rafRef.current = window.requestAnimationFrame(tick);

        return () => {
            active = false;
            if (rafRef.current) {
                window.cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
        };
    }, [phase, handleDecodedRawText]);

    async function handleAllowCamera() {
        setError("");
        setStatusNote("");

        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
            setPhase("denied");
            setError(
                "Camera access is not available in this browser or context (HTTPS or localhost is required). You can still upload a QR image below."
            );
            return;
        }

        setPhase("requesting");
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: "environment" } },
                audio: false,
            });
            streamRef.current = stream;
            setPhase("scanning");
        } catch (err) {
            stopCamera();
            setPhase("denied");
            if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
                setError(
                    "Camera permission was denied. Allow camera access in your browser settings and try again, or scan from a QR image."
                );
            } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
                setError("No camera was detected on this device. Upload a QR image instead.");
            } else {
                setError(err?.message || "Unable to access the camera. Try uploading a QR image instead.");
            }
        }
    }

    function handleUploadImage(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;

        setError("");
        setStatusNote("Reading QR image...");

        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
            setStatusNote("");
            setError("Please select a PNG, JPG, WebP, or GIF image.");
            return;
        }
        if (file.size > MAX_QR_IMAGE_BYTES) {
            setStatusNote("");
            setError("Image must be 8 MB or smaller.");
            return;
        }

        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = async () => {
            URL.revokeObjectURL(objectUrl);
            try {
                const maxSide = 1200;
                const iw = img.naturalWidth || img.width;
                const ih = img.naturalHeight || img.height;
                const scale = Math.min(1, maxSide / Math.max(iw, ih));
                const offscreen = document.createElement("canvas");
                offscreen.width = Math.max(1, Math.round(iw * scale));
                offscreen.height = Math.max(1, Math.round(ih * scale));
                const ctx = offscreen.getContext("2d", { willReadFrequently: true });
                if (!ctx) {
                    setStatusNote("");
                    setError("Could not process that image.");
                    return;
                }
                ctx.fillStyle = "#FFFFFF";
                ctx.fillRect(0, 0, offscreen.width, offscreen.height);
                ctx.drawImage(img, 0, 0, offscreen.width, offscreen.height);

                const raw = await decodeQrFromCanvas(offscreen);
                setStatusNote("");
                if (!raw) {
                    setError("No QR code was detected in that image. Try a clearer or higher-contrast QR image.");
                    return;
                }
                handleDecodedRawText(raw);
            } catch {
                setStatusNote("");
                setError("Could not decode that image.");
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            setStatusNote("");
            setError("Could not load that image file.");
        };
        img.src = objectUrl;
    }

    return (
        <div
            style={styles.overlay}
            onClick={handleClose}
            role="presentation"
        >
            <style>{`
                @keyframes scanModalFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes scanModalPop {
                    from { opacity: 0; transform: translateY(8px) scale(0.97); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                @keyframes scanSweep {
                    0% { top: 12%; opacity: 0.35; }
                    50% { top: 84%; opacity: 0.9; }
                    100% { top: 12%; opacity: 0.35; }
                }
                .scan-modal-back:hover {
                    background-color: ${colors.bgHover} !important;
                    border-color: ${colors.borderStrong} !important;
                    color: ${colors.textPrimary} !important;
                }
                .scan-modal-close:hover {
                    background-color: ${colors.danger} !important;
                    border-color: ${colors.danger} !important;
                    color: #FFFFFF !important;
                    box-shadow: 0 2px 8px rgba(197, 48, 48, 0.28);
                    transform: scale(1.04);
                }
                .scan-modal-close:active {
                    transform: scale(0.97);
                }
                .scan-modal-primary:hover:not(:disabled) {
                    background-color: ${colors.primaryHover} !important;
                }
                .scan-modal-secondary:hover:not(:disabled) {
                    background-color: ${colors.bgSubtle} !important;
                    border-color: ${colors.borderStrong} !important;
                }
            `}</style>

            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                style={styles.modal}
                onClick={(event) => event.stopPropagation()}
            >
                <div style={styles.header}>
                    <div style={styles.headerLeft}>
                        {onBack && (
                            <button
                                type="button"
                                onClick={handleBack}
                                className="scan-modal-back"
                                style={styles.backBtn}
                                aria-label="Back"
                                title="Back"
                            >
                                <svg
                                    width="16"
                                    height="16"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <line x1="19" y1="12" x2="5" y2="12" />
                                    <polyline points="12 19 5 12 12 5" />
                                </svg>
                            </button>
                        )}
                        <div style={{ minWidth: 0 }}>
                            <h2 id={titleId} style={styles.title}>
                                Scan Project QR
                            </h2>
                            <p style={styles.subtitle}>
                                Scan a maintainer&apos;s QR code to join a project instantly
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleClose}
                        className="scan-modal-close"
                        style={styles.closeBtn}
                        aria-label="Exit QR scanner"
                        title="Exit (Esc)"
                    >
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                <input
                    id={fileInputId}
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleUploadImage}
                    style={{ display: "none" }}
                />

                {error && (
                    <div role="alert" style={styles.error}>
                        {error}
                    </div>
                )}

                {statusNote && (
                    <div role="status" style={styles.statusBanner}>
                        {statusNote}
                    </div>
                )}

                {/* Phase 1: Explicit User Camera Permission Prompt */}
                {phase === "ask" && (
                    <div style={styles.permissionCard}>
                        <div style={styles.permissionIcon} aria-hidden="true">
                            <svg
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.9"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                <circle cx="12" cy="13" r="4" />
                            </svg>
                        </div>

                        <h3 style={styles.permissionTitle}>Allow Camera Access?</h3>
                        <p style={styles.permissionDesc}>
                            Your browser will ask for permission to use your camera so we can scan QR codes locally. Video is never recorded or uploaded.
                        </p>

                        <div style={styles.permissionActions}>
                            <button
                                type="button"
                                onClick={handleAllowCamera}
                                className="scan-modal-primary"
                                style={styles.primaryBtn}
                            >
                                Allow Camera
                            </button>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="scan-modal-secondary"
                                style={styles.secondaryBtn}
                            >
                                Upload QR Image
                            </button>
                        </div>
                    </div>
                )}

                {/* Phase 2: Waiting for Browser Permission */}
                {phase === "requesting" && (
                    <div style={styles.permissionCard}>
                        <h3 style={styles.permissionTitle}>Waiting for Camera Permission…</h3>
                        <p style={styles.permissionDesc}>
                            Click <strong>Allow</strong> in your browser&apos;s camera permission prompt to start scanning.
                        </p>
                    </div>
                )}

                {/* Phase 3: Permission Denied / Camera Unavailable */}
                {phase === "denied" && (
                    <div style={styles.permissionCard}>
                        <h3 style={styles.permissionTitle}>Camera Unavailable</h3>
                        <p style={styles.permissionDesc}>
                            You can retry camera access after enabling it in your browser settings, or pick a saved QR PNG/screenshot instead.
                        </p>
                        <div style={styles.permissionActions}>
                            <button
                                type="button"
                                onClick={handleAllowCamera}
                                className="scan-modal-primary"
                                style={styles.primaryBtn}
                            >
                                Try Again
                            </button>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="scan-modal-secondary"
                                style={styles.secondaryBtn}
                            >
                                Upload QR Image
                            </button>
                        </div>
                    </div>
                )}

                {/* Phase 4: Live Camera Viewfinder */}
                {phase === "scanning" && (
                    <div style={styles.scannerWrap}>
                        <div style={styles.videoFrame}>
                            <video
                                ref={videoRef}
                                playsInline
                                muted
                                autoPlay
                                style={styles.video}
                            />
                            <div style={styles.reticleOverlay} aria-hidden="true">
                                <div style={styles.reticleBox}>
                                    <span style={{ ...styles.corner, ...styles.cornerTL }} />
                                    <span style={{ ...styles.corner, ...styles.cornerTR }} />
                                    <span style={{ ...styles.corner, ...styles.cornerBL }} />
                                    <span style={{ ...styles.corner, ...styles.cornerBR }} />
                                    <span style={styles.sweepLine} />
                                </div>
                            </div>
                        </div>

                        <canvas ref={canvasRef} style={{ display: "none" }} />

                        <p style={styles.scanHint}>
                            Point your camera at a project QR code — it will be detected automatically.
                        </p>

                        <div style={styles.scanFooterActions}>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="scan-modal-secondary"
                                style={styles.secondaryBtn}
                            >
                                Upload QR Image
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    stopCamera();
                                    setPhase("ask");
                                }}
                                className="scan-modal-secondary"
                                style={styles.secondaryBtn}
                            >
                                Stop Camera
                            </button>
                        </div>
                    </div>
                )}
            </section>
        </div>
    );
}

const styles = {
    overlay: {
        position: "fixed",
        inset: 0,
        zIndex: 1120,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        animation: "scanModalFade 140ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 440,
        maxHeight: "90vh",
        overflowY: "auto",
        padding: 22,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "scanModalPop 160ms cubic-bezier(0.16, 1, 0.3, 1)",
    },
    header: {
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 14,
    },
    headerLeft: {
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        minWidth: 0,
    },
    backBtn: {
        width: 32,
        height: 32,
        borderRadius: 9,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bgSubtle,
        color: colors.textSecondary,
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        transition: "all 130ms ease",
    },
    title: {
        margin: 0,
        fontSize: 16.5,
        fontWeight: 700,
        color: colors.textPrimary,
        letterSpacing: "-0.02em",
    },
    subtitle: {
        margin: "3px 0 0",
        fontSize: 12.5,
        color: colors.textMuted,
        lineHeight: 1.35,
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 9,
        border: `1px solid ${colors.dangerBorder}`,
        backgroundColor: colors.dangerBg,
        color: colors.danger,
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        transition: "all 130ms ease",
    },
    error: {
        marginBottom: 12,
        padding: "9px 12px",
        borderRadius: 9,
        fontSize: 12.5,
        lineHeight: 1.4,
        color: colors.dangerText,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
    },
    statusBanner: {
        marginBottom: 12,
        padding: "8px 12px",
        borderRadius: 9,
        fontSize: 12.5,
        color: colors.textSecondary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
    },
    permissionCard: {
        padding: "20px 16px",
        borderRadius: 12,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        gap: 10,
    },
    permissionIcon: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        color: colors.textPrimary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: shadows.card,
    },
    permissionTitle: {
        margin: "2px 0 0",
        fontSize: 15,
        fontWeight: 700,
        color: colors.textPrimary,
    },
    permissionDesc: {
        margin: 0,
        fontSize: 12.5,
        lineHeight: 1.5,
        color: colors.textMuted,
        maxWidth: 330,
    },
    permissionActions: {
        marginTop: 6,
        width: "100%",
        display: "flex",
        gap: 8,
        flexWrap: "wrap",
    },
    primaryBtn: {
        flex: 1,
        minWidth: 130,
        minHeight: 38,
        padding: "8px 14px",
        borderRadius: 9,
        border: `1px solid ${colors.primary}`,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        fontSize: 13,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        boxShadow: shadows.buttonPrimary,
        transition: "all 120ms ease",
    },
    secondaryBtn: {
        flex: 1,
        minWidth: 130,
        minHeight: 38,
        padding: "8px 14px",
        borderRadius: 9,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bgSurface,
        color: colors.textPrimary,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    scannerWrap: {
        display: "flex",
        flexDirection: "column",
        gap: 10,
    },
    videoFrame: {
        position: "relative",
        width: "100%",
        aspectRatio: "4 / 3",
        borderRadius: 12,
        overflow: "hidden",
        backgroundColor: "#111215",
        border: `1px solid ${colors.borderStrong}`,
    },
    video: {
        width: "100%",
        height: "100%",
        objectFit: "cover",
        display: "block",
    },
    reticleOverlay: {
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
        background: "radial-gradient(circle, rgba(0,0,0,0) 42%, rgba(0,0,0,0.34) 100%)",
    },
    reticleBox: {
        position: "relative",
        width: "62%",
        aspectRatio: "1 / 1",
    },
    corner: {
        position: "absolute",
        width: 22,
        height: 22,
        borderColor: "#FFFFFF",
        borderStyle: "solid",
        borderWidth: 0,
    },
    cornerTL: {
        top: 0,
        left: 0,
        borderTopWidth: 3,
        borderLeftWidth: 3,
        borderTopLeftRadius: 8,
    },
    cornerTR: {
        top: 0,
        right: 0,
        borderTopWidth: 3,
        borderRightWidth: 3,
        borderTopRightRadius: 8,
    },
    cornerBL: {
        bottom: 0,
        left: 0,
        borderBottomWidth: 3,
        borderLeftWidth: 3,
        borderBottomLeftRadius: 8,
    },
    cornerBR: {
        bottom: 0,
        right: 0,
        borderBottomWidth: 3,
        borderRightWidth: 3,
        borderBottomRightRadius: 8,
    },
    sweepLine: {
        position: "absolute",
        left: "6%",
        right: "6%",
        height: 2,
        borderRadius: 999,
        background: "linear-gradient(90deg, transparent, #FFFFFF, transparent)",
        boxShadow: "0 0 8px rgba(255, 255, 255, 0.8)",
        animation: "scanSweep 2.2s ease-in-out infinite",
    },
    scanHint: {
        margin: 0,
        fontSize: 12,
        color: colors.textMuted,
        textAlign: "center",
    },
    scanFooterActions: {
        display: "flex",
        gap: 8,
    },
};
