import { useState } from "react";
import { createProject } from "./projects";
import { theme } from "../../theme";

const { colors, shadows } = theme;

export default function CreateProjectModal({ onClose, onCreated }) {
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);

    async function submit(event) {
        event.preventDefault();
        const value = name.trim();
        if (!value) {
            setError("Please enter a project name.");
            return;
        }
        setLoading(true);
        setError(null);
        const { data, error: requestError } = await createProject(
            value,
            description.trim() || null
        );
        setLoading(false);
        if (requestError) {
            console.error("Create project error:", requestError);
            setError(requestError.message);
            return;
        }
        onCreated?.(data);
    }

    return (
        <div style={styles.overlay} onClick={onClose}>
            <form
                onSubmit={submit}
                style={styles.modal}
                onClick={(event) => event.stopPropagation()}
            >
                <h2 style={styles.title}>Create Project</h2>
                <p style={styles.subtitle}>
                    Create a project and share its join code with contributors.
                </p>

                {error && <div style={styles.error}>{error}</div>}

                <label style={styles.label}>
                    Project name
                    <input
                        autoFocus
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="e.g. DSA"
                        disabled={loading}
                        maxLength={80}
                        style={styles.input}
                    />
                </label>

                <label style={{ ...styles.label, marginTop: 12 }}>
                    Description <span style={styles.optional}>(optional)</span>
                    <input
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        placeholder="e.g. Data Structures & Algorithms"
                        disabled={loading}
                        maxLength={140}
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
                        {loading ? "Creating..." : "Create Project"}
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
    optional: {
        color: colors.textPlaceholder,
        fontWeight: 400,
    },
    input: {
        width: "100%",
        boxSizing: "border-box",
        marginTop: 6,
        padding: "9px 11px",
        fontSize: 13.5,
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
        boxShadow: shadows.buttonPrimary,
    },
};
