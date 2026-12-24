import { useEffect, useState } from "react";
import { joinProject } from "./projects";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;
const JOIN_CODE_RE = /^[A-Z0-9]{6,12}$/;
const MAX_BURST_FAILURES = 3;
const COOLDOWN_SECONDS = 15;

export default function JoinProjectModal({ onClose, onJoined }) {
    const [code, setCode] = useState("");
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const [failures, setFailures] = useState(0);
    const [cooldown, setCooldown] = useState(0);

    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const timer = window.setTimeout(() => setCooldown((sec) => Math.max(0, sec - 1)), 1000);
        return () => window.clearTimeout(timer);
    }, [cooldown]);

    async function submit(event) {
        event.preventDefault();
        if (loading || cooldown > 0) return;

        const normalized = code.trim().toUpperCase();
        if (!normalized) {
            setError("Please enter a join code.");
            return;
        }
        if (!JOIN_CODE_RE.test(normalized)) {
            setError("Join code must be 6 to 12 letters and numbers.");
            return;
        }

        setLoading(true);
        setError(null);
        const { data, error: requestError } = await joinProject(normalized);
        setLoading(false);
        if (requestError) {
            console.error("Join project error:", requestError);
            const nextFailures = failures + 1;
            const rateLimited = /too many|rate limit/i.test(requestError.message || "");
            setFailures(nextFailures);
            if (rateLimited || nextFailures >= MAX_BURST_FAILURES) {
                setCooldown(rateLimited ? 60 : COOLDOWN_SECONDS);
            }
            setError(requestError.message);
            return;
        }
        setFailures(0);
        onJoined?.(data);
    }

    const disabled = loading || cooldown > 0;

    return (
        <div style={styles.overlay} onClick={onClose}>
            <form
                onSubmit={submit}
                style={styles.modal}
                onClick={(event) => event.stopPropagation()}
            >
                <h2 style={styles.title}>Join Project</h2>
                <p style={styles.subtitle}>
                    Enter the join code shared by the project maintainer.
                </p>

                {error && <div style={styles.error}>{error}</div>}

                <label style={styles.label}>
                    Join code
                    <input
                        autoFocus
                        value={code}
                        onChange={(event) =>
                            setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                        }
                        placeholder="e.g. XFJ85U"
                        disabled={loading}
                        maxLength={12}
                        style={styles.input}
                    />
                </label>

                <div style={styles.actions}>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        style={styles.cancelBtn}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={disabled}
                        style={{
                            ...styles.submitBtn,
                            opacity: disabled ? 0.65 : 1,
                            cursor: disabled ? "not-allowed" : "pointer",
                        }}
                    >
                        {loading
                            ? "Joining..."
                            : cooldown > 0
                              ? `Wait ${cooldown}s`
                              : "Join Project"}
                    </button>
                </div>
            </form>
        </div>
    );
}

const styles = {
    overlay: {
        position: "fixed",
        inset: 0,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        zIndex: 1000,
    },
    modal: {
        width: "100%",
        maxWidth: 420,
        backgroundColor: colors.bgSurface,
        borderRadius: 14,
        padding: 24,
        border: `1px solid ${colors.border}`,
        boxShadow: shadows.modal,
    },
    title: {
        margin: 0,
        fontSize: 18,
        fontWeight: 600,
        color: colors.textPrimary,
    },
    subtitle: {
        margin: "6px 0 16px",
        color: colors.textMuted,
        fontSize: 13,
    },
    label: {
        display: "block",
        fontSize: 12.5,
        fontWeight: 500,
        color: colors.textSecondary,
    },
    input: {
        width: "100%",
        boxSizing: "border-box",
        marginTop: 6,
        padding: "9px 11px",
        fontSize: 13.5,
        fontFamily: fonts.mono,
        letterSpacing: "0.05em",
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.primary}`,
        borderRadius: 8,
        outline: "none",
    },
    error: {
        color: colors.danger,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 8,
        padding: "8px 10px",
        margin: "0 0 14px",
        fontSize: 12.5,
    },
    actions: {
        display: "flex",
        justifyContent: "flex-end",
        gap: 8,
        marginTop: 22,
    },
    cancelBtn: {
        padding: "8px 14px",
        fontSize: 13,
        fontWeight: 500,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
    },
    submitBtn: {
        padding: "8px 16px",
        fontSize: 13,
        fontWeight: 600,
        color: colors.brandInk,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.primary}`,
        borderRadius: 8,
        cursor: "pointer",
        boxShadow: shadows.buttonSecondary,
    },
};
