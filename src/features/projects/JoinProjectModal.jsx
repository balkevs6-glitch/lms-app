import { useState } from "react";
import { joinProject } from "./projects";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

export default function JoinProjectModal({ onClose, onJoined }) {
    const [code, setCode] = useState("");
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);

    async function submit(event) {
        event.preventDefault();
        if (!code.trim()) {
            setError("Please enter a join code.");
            return;
        }
        setLoading(true);
        setError(null);
        const { data, error: requestError } = await joinProject(code);
        setLoading(false);
        if (requestError) {
            console.error("Join project error:", requestError);
            setError(requestError.message);
            return;
        }
        onJoined?.(data);
    }

    return (
        <div style={styles.overlay} onClick={onClose}>
            <form
                onSubmit={submit}
                style={styles.modal}
                onClick={(event) => event.stopPropagation()}
            >
                <h2 style={styles.title}>Join Project</h2>
                <p style={styles.subtitle}>
                    Enter the 6-character code shared by the project maintainer.
                </p>

                {error && <div style={styles.error}>{error}</div>}

                <label style={styles.label}>
                    Join code
                    <input
                        autoFocus
                        value={code}
                        onChange={(event) => setCode(event.target.value.toUpperCase())}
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
                        disabled={loading}
                        style={styles.submitBtn}
                    >
                        {loading ? "Joining..." : "Join Project"}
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
