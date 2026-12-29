import { useEffect, useId } from "react";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

export default function JoinMethodModal({ onSelectScan, onSelectCode, onClose }) {
    const titleId = useId();

    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                onClose?.();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [onClose]);

    return (
        <div
            style={styles.overlay}
            onClick={onClose}
            role="presentation"
        >
            <style>{`
                @keyframes joinChoiceFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes joinChoicePop {
                    from { opacity: 0; transform: translateY(6px) scale(0.96); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .join-choice-close:hover {
                    background-color: ${colors.danger} !important;
                    border-color: ${colors.danger} !important;
                    color: #FFFFFF !important;
                    box-shadow: 0 2px 8px rgba(197, 48, 48, 0.28);
                    transform: scale(1.04);
                }
                .join-choice-close:active {
                    transform: scale(0.97);
                }
                .join-choice-btn:hover {
                    background-color: ${colors.primary} !important;
                    border-color: ${colors.primary} !important;
                    color: #FFFFFF !important;
                    box-shadow: 0 4px 12px rgba(20, 21, 24, 0.18);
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
                    <div>
                        <h2 id={titleId} style={styles.title}>
                            Join Project
                        </h2>
                        <p style={styles.subtitle}>
                            Choose how you want to join a workspace
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="join-choice-close"
                        style={styles.closeBtn}
                        aria-label="Close"
                        title="Close (Esc)"
                    >
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                <div style={styles.optionsGrid}>
                    <button
                        type="button"
                        onClick={onSelectScan}
                        className="join-choice-btn"
                        style={styles.optionBtn}
                    >
                        <svg
                            width="24"
                            height="24"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                            <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                            <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                            <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                            <line x1="7" y1="12" x2="17" y2="12" />
                        </svg>
                        <span style={styles.optionLabel}>Scan QR</span>
                        <span style={styles.optionHint}>Camera or QR image</span>
                    </button>

                    <button
                        type="button"
                        onClick={onSelectCode}
                        className="join-choice-btn"
                        style={styles.optionBtn}
                    >
                        <svg
                            width="24"
                            height="24"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <line x1="4" y1="9" x2="20" y2="9" />
                            <line x1="4" y1="15" x2="20" y2="15" />
                            <line x1="10" y1="3" x2="8" y2="21" />
                            <line x1="16" y1="3" x2="14" y2="21" />
                        </svg>
                        <span style={styles.optionLabel}>Join Code</span>
                        <span style={styles.optionHint}>Type or paste code</span>
                    </button>
                </div>
            </section>
        </div>
    );
}

const styles = {
    overlay: {
        position: "fixed",
        inset: 0,
        zIndex: 1100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        animation: "joinChoiceFade 130ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 420,
        padding: "24px 26px 26px",
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "joinChoicePop 150ms cubic-bezier(0.16, 1, 0.3, 1)",
    },
    header: {
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 16,
        marginBottom: 20,
    },
    title: {
        margin: 0,
        fontSize: 18,
        fontWeight: 700,
        color: colors.textPrimary,
        letterSpacing: "-0.02em",
    },
    subtitle: {
        margin: "4px 0 0",
        fontSize: 13,
        color: colors.textMuted,
        lineHeight: 1.4,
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
    optionsGrid: {
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 12,
    },
    optionBtn: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minHeight: 118,
        padding: "18px 16px",
        borderRadius: 12,
        border: `1px solid ${colors.borderStrong}`,
        backgroundColor: colors.bgSubtle,
        color: colors.textPrimary,
        fontFamily: fonts.sans,
        textAlign: "center",
        cursor: "pointer",
        transition: "all 140ms ease",
    },
    optionLabel: {
        fontSize: 14.5,
        fontWeight: 700,
        letterSpacing: "-0.01em",
    },
    optionHint: {
        fontSize: 12,
        opacity: 0.72,
    },
};
