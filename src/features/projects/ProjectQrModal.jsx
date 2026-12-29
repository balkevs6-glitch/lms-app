import { useEffect, useId } from "react";
import ArtisticQrCode from "./ArtisticQrCode";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

export default function ProjectQrModal({ project, onClose }) {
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

    if (!project?.join_code) return null;

    return (
        <div
            style={styles.overlay}
            onClick={onClose}
            role="presentation"
        >
            <style>{`
                @keyframes qrModalFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes qrModalPop {
                    from { opacity: 0; transform: translateY(8px) scale(0.97); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .qr-modal-close:hover {
                    background-color: ${colors.danger} !important;
                    border-color: ${colors.danger} !important;
                    color: #FFFFFF !important;
                    box-shadow: 0 2px 8px rgba(197, 48, 48, 0.28);
                    transform: scale(1.04);
                }
                .qr-modal-close:active {
                    transform: scale(0.97);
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
                    <div style={{ minWidth: 0 }}>
                        <h2 id={titleId} style={styles.title}>
                            {project.name}
                        </h2>
                        <p style={styles.subtitle}>
                            Scan this QR code to share the project join code
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="qr-modal-close"
                        style={styles.closeBtn}
                        aria-label="Exit QR modal"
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

                <ArtisticQrCode
                    value={project.join_code}
                    label={project.name}
                    size={212}
                />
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
        animation: "qrModalFade 140ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 448,
        maxHeight: "90vh",
        overflowY: "auto",
        padding: 22,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "qrModalPop 160ms cubic-bezier(0.16, 1, 0.3, 1)",
    },
    header: {
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 6,
    },
    title: {
        margin: 0,
        fontSize: 16.5,
        fontWeight: 700,
        color: colors.textPrimary,
        letterSpacing: "-0.02em",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    subtitle: {
        margin: "2px 0 0",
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
};
