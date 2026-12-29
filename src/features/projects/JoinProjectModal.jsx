import { useEffect, useId, useState } from "react";
import {
    extractJoinCodeFromText,
    joinProject,
    previewProjectByCode,
} from "./projects";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;
const JOIN_CODE_RE = /^[A-Z0-9]{6,12}$/;
const MAX_BURST_FAILURES = 3;
const COOLDOWN_SECONDS = 15;

function extractJoinedProjectId(data) {
    const row = Array.isArray(data) ? data[0] : data;
    if (row && typeof row === "object") {
        return row.project_id ?? row.id ?? null;
    }
    return row ?? null;
}

export default function JoinProjectModal({
    existingProjects = [],
    initialCode = "",
    onBack,
    onClose,
    onJoined,
    onOpenProject,
}) {
    const titleId = useId();
    const [code, setCode] = useState(() =>
        String(initialCode || "")
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "")
            .slice(0, 12)
    );
    const [focused, setFocused] = useState(false);
    const [pasted, setPasted] = useState(false);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const [failures, setFailures] = useState(0);
    const [cooldown, setCooldown] = useState(0);

    // Pre-join preview & already-member / success states
    const [preview, setPreview] = useState(null);
    const [alreadyInProject, setAlreadyInProject] = useState(null);
    const [joinedProjectId, setJoinedProjectId] = useState(null);
    const [joinedProjectName, setJoinedProjectName] = useState("");

    useEffect(() => {
        if (cooldown <= 0) return undefined;
        const timer = window.setTimeout(() => setCooldown((sec) => Math.max(0, sec - 1)), 1000);
        return () => window.clearTimeout(timer);
    }, [cooldown]);

    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key === "Escape" && !loading) {
                onClose?.();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [loading, onClose]);

    // Auto-preview when opened with a scanned QR join code
    useEffect(() => {
        const normalized = String(initialCode || "")
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "")
            .slice(0, 12);
        if (!JOIN_CODE_RE.test(normalized)) return undefined;

        const existingMatch = existingProjects.find(
            (item) => item.projects?.join_code?.toUpperCase() === normalized
        );
        if (existingMatch?.projects?.id) {
            setAlreadyInProject({
                id: existingMatch.projects.id,
                name: existingMatch.projects.name,
            });
            return undefined;
        }

        let active = true;
        setLoading(true);
        setError(null);

        previewProjectByCode(normalized).then((previewRes) => {
            if (!active) return;
            setLoading(false);
            if (previewRes.unsupported) return;
            if (previewRes.error) {
                setError(previewRes.error.message || "Could not look up that project.");
                return;
            }
            const found = previewRes.data;
            if (found.already_member) {
                setAlreadyInProject({
                    id: found.id ?? null,
                    name: found.name || "this project",
                });
                return;
            }
            if (found.joins_locked) {
                setError(
                    `"${found.name || "This project"}" is currently locked by its maintainer and not accepting new members.`
                );
                return;
            }
            setPreview({ ...found, code: normalized });
        });

        return () => {
            active = false;
        };
    }, [initialCode]);

    function recordFailure(err) {
        const nextFailures = failures + 1;
        const rateLimited = /too many|rate limit/i.test(err?.message || "");
        setFailures(nextFailures);
        if (rateLimited || nextFailures >= MAX_BURST_FAILURES) {
            setCooldown(rateLimited ? 60 : COOLDOWN_SECONDS);
        }
        setError(err?.message || "Could not join project.");
    }

    async function handlePasteClick() {
        if (loading) return;
        try {
            const text = await navigator.clipboard.readText();
            const extracted = extractJoinCodeFromText(text);
            if (!extracted) {
                setError("Your clipboard does not contain a valid join code.");
                return;
            }
            setCode(extracted);
            setError(null);
            setPreview(null);
            setAlreadyInProject(null);
            setPasted(true);
            window.setTimeout(() => setPasted(false), 1600);
        } catch {
            setError("Clipboard access was blocked. Paste directly into the box instead.");
        }
    }

    function handleInputPaste(event) {
        const text = event.clipboardData?.getData("text");
        if (!text) return;
        const extracted = extractJoinCodeFromText(text);
        if (extracted) {
            event.preventDefault();
            setCode(extracted);
            setError(null);
            setPreview(null);
            setAlreadyInProject(null);
        }
    }

    async function executeJoin(normalizedCode, knownName = "") {
        setLoading(true);
        setError(null);
        const { data, error: requestError } = await joinProject(normalizedCode);
        setLoading(false);

        if (requestError) {
            console.error("Join project error:", requestError);
            if (requestError.alreadyMember) {
                const match = existingProjects.find(
                    (item) =>
                        item.projects?.join_code?.toUpperCase() === normalizedCode
                );
                setAlreadyInProject({
                    id: preview?.id ?? match?.projects?.id ?? null,
                    name: preview?.name ?? match?.projects?.name ?? "this project",
                });
                return;
            }
            recordFailure(requestError);
            return;
        }

        const projectId = extractJoinedProjectId(data) ?? preview?.id ?? null;
        setFailures(0);
        setJoinedProjectName(knownName || preview?.name || "");
        onJoined?.(data);
        if (projectId && onOpenProject) {
            setJoinedProjectId(projectId);
        } else {
            onClose?.();
        }
    }

    async function handleLookupOrJoin(event) {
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

        // Fast client-side check if user is already a maintainer of this code
        const existingMatch = existingProjects.find(
            (item) => item.projects?.join_code?.toUpperCase() === normalized
        );
        if (existingMatch?.projects?.id) {
            setAlreadyInProject({
                id: existingMatch.projects.id,
                name: existingMatch.projects.name,
            });
            return;
        }

        // If preview is already confirmed and open, proceed directly to join
        if (preview && preview.code === normalized) {
            await executeJoin(normalized, preview.name);
            return;
        }

        setLoading(true);
        setError(null);
        const previewRes = await previewProjectByCode(normalized);

        // If the preview RPC is not deployed yet, join directly for zero-downtime compatibility.
        if (previewRes.unsupported) {
            setLoading(false);
            await executeJoin(normalized);
            return;
        }

        setLoading(false);
        if (previewRes.error) {
            recordFailure(previewRes.error);
            return;
        }

        const found = previewRes.data;
        if (found.already_member) {
            setAlreadyInProject({
                id: found.id ?? null,
                name: found.name || "this project",
            });
            return;
        }

        if (found.joins_locked) {
            setError(
                `"${found.name || "This project"}" is currently locked by its maintainer and not accepting new members.`
            );
            return;
        }

        setPreview({
            ...found,
            code: normalized,
        });
    }

    const isCodeReady = JOIN_CODE_RE.test(code);
    const disabled = loading || cooldown > 0 || !code.trim();

    return (
        <div
            style={styles.overlay}
            onClick={() => {
                if (!loading) onClose?.();
            }}
        >
            <style>{`
                @keyframes joinModalFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes joinModalPop {
                    from { opacity: 0; transform: translateY(6px) scale(0.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .join-modal-back:hover:not(:disabled) {
                    background-color: ${colors.bgHover} !important;
                    border-color: ${colors.borderStrong} !important;
                    color: ${colors.textPrimary} !important;
                }
                .join-modal-close:hover:not(:disabled) {
                    background-color: ${colors.danger} !important;
                    border-color: ${colors.danger} !important;
                    color: #FFFFFF !important;
                    box-shadow: 0 2px 8px rgba(197, 48, 48, 0.28);
                    transform: scale(1.04);
                }
                .join-modal-close:active:not(:disabled) {
                    transform: scale(0.97);
                }
                .join-modal-secondary:hover:not(:disabled) {
                    background-color: ${colors.bgSubtle} !important;
                    border-color: ${colors.borderStrong} !important;
                }
                .join-modal-primary:hover:not(:disabled) {
                    background-color: ${colors.primaryHover} !important;
                }
            `}</style>

            {joinedProjectId ? (
                <section
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    style={styles.modal}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div style={styles.headerRow}>
                        <div style={styles.headerLeft}>
                            <div style={styles.successIconWrap} aria-hidden="true">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12" />
                                </svg>
                            </div>
                            <div>
                                <h2 id={titleId} style={styles.title}>You&apos;re In!</h2>
                                <p style={styles.subtitle}>
                                    You joined{" "}
                                    <strong style={{ color: colors.textPrimary }}>
                                        {joinedProjectName || "the project"}
                                    </strong>{" "}
                                    as a contributor. Jump straight in or stay on your dashboard.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="join-modal-close"
                            style={styles.closeBtn}
                            aria-label="Close"
                            title="Close (Esc)"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </button>
                    </div>

                    <div style={styles.actions}>
                        <button
                            type="button"
                            onClick={onClose}
                            className="join-modal-secondary"
                            style={styles.cancelBtn}
                        >
                            Back to Dashboard
                        </button>
                        <button
                            type="button"
                            onClick={() => onOpenProject(joinedProjectId)}
                            className="join-modal-primary"
                            style={styles.submitBtn}
                        >
                            Open Project →
                        </button>
                    </div>
                </section>
            ) : alreadyInProject ? (
                <section
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    style={styles.modal}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div style={styles.headerRow}>
                        <div style={styles.headerLeft}>
                            <div style={styles.iconWrap} aria-hidden="true">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="12" cy="12" r="10" />
                                    <line x1="12" y1="16" x2="12" y2="12" />
                                    <line x1="12" y1="8" x2="12.01" y2="8" />
                                </svg>
                            </div>
                            <div>
                                <h2 id={titleId} style={styles.title}>Already a Member</h2>
                                <p style={styles.subtitle}>
                                    You&apos;re already in{" "}
                                    <strong style={{ color: colors.textPrimary }}>
                                        {alreadyInProject.name}
                                    </strong>
                                    . Open it directly or try a different code.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="join-modal-close"
                            style={styles.closeBtn}
                            aria-label="Close"
                            title="Close (Esc)"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </button>
                    </div>

                    <div style={styles.actions}>
                        <button
                            type="button"
                            onClick={() => {
                                setAlreadyInProject(null);
                                setPreview(null);
                                setCode("");
                            }}
                            className="join-modal-secondary"
                            style={styles.cancelBtn}
                        >
                            Try Another Code
                        </button>
                        {alreadyInProject.id && onOpenProject ? (
                            <button
                                type="button"
                                onClick={() => onOpenProject(alreadyInProject.id)}
                                className="join-modal-primary"
                                style={styles.submitBtn}
                            >
                                Open Project →
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onClose}
                                className="join-modal-primary"
                                style={styles.submitBtn}
                            >
                                Back to Dashboard
                            </button>
                        )}
                    </div>
                </section>
            ) : (
                <form
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    onSubmit={handleLookupOrJoin}
                    style={styles.modal}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div style={styles.headerRow}>
                        <div style={styles.headerLeft}>
                            {onBack && (
                                <button
                                    type="button"
                                    onClick={onBack}
                                    disabled={loading}
                                    className="join-modal-back"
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
                            <div>
                                <h2 id={titleId} style={styles.title}>
                                    {preview ? "Confirm Project" : "Join Project"}
                                </h2>
                                <p style={styles.subtitle}>
                                    {preview
                                        ? "Review the project details below before joining."
                                        : "Paste a join code or a full invite message — we'll extract the code automatically."}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="join-modal-close"
                            style={styles.closeBtn}
                            aria-label="Close"
                            title="Close (Esc)"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </button>
                    </div>

                    {error && <div role="alert" style={styles.error}>{error}</div>}

                    {preview ? (
                        <div style={styles.previewCard}>
                            <div style={styles.previewHeader}>
                                <div style={styles.previewMonogram} aria-hidden="true">
                                    {(preview.name?.[0] || "P").toUpperCase()}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                    <h3 style={styles.previewName}>{preview.name}</h3>
                                    <p style={styles.previewMeta}>
                                        {preview.maintainer_name
                                            ? `Maintained by ${preview.maintainer_name}`
                                            : "Private project"}
                                        {" · "}
                                        {preview.member_count || 1}{" "}
                                        {(preview.member_count || 1) === 1 ? "member" : "members"}
                                    </p>
                                </div>
                            </div>
                            {preview.description && (
                                <p style={styles.previewDesc}>{preview.description}</p>
                            )}
                            <div style={styles.previewFooter}>
                                <span style={styles.previewRoleNote}>
                                    You will join as a <strong>Contributor</strong>
                                </span>
                                <code style={styles.previewCodePill}>{preview.code}</code>
                            </div>
                        </div>
                    ) : (
                        <div style={styles.field}>
                            <div style={styles.labelRow}>
                                <label htmlFor="join-project-code" style={styles.label}>
                                    Join code
                                </label>
                                <span
                                    style={{
                                        ...styles.statusHint,
                                        ...(isCodeReady ? styles.statusHintReady : {}),
                                    }}
                                >
                                    {isCodeReady ? "✓ Ready" : "6–12 letters & numbers"}
                                </span>
                            </div>

                            <div
                                style={{
                                    ...styles.inputShell,
                                    ...(focused ? styles.inputShellFocused : {}),
                                }}
                            >
                                <input
                                    id="join-project-code"
                                    autoFocus
                                    value={code}
                                    onFocus={() => setFocused(true)}
                                    onBlur={() => setFocused(false)}
                                    onPaste={handleInputPaste}
                                    onChange={(event) => {
                                        setCode(
                                            event.target.value
                                                .toUpperCase()
                                                .replace(/[^A-Z0-9]/g, "")
                                        );
                                        if (error) setError(null);
                                        if (preview) setPreview(null);
                                    }}
                                    placeholder="EX: XFJ85U"
                                    disabled={loading}
                                    maxLength={12}
                                    autoComplete="off"
                                    spellCheck={false}
                                    style={styles.input}
                                />
                                {code ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCode("");
                                            setError(null);
                                            setPreview(null);
                                        }}
                                        disabled={loading}
                                        className="join-modal-secondary"
                                        style={styles.inlineBtn}
                                        aria-label="Clear code"
                                    >
                                        Clear
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={handlePasteClick}
                                        disabled={loading}
                                        className="join-modal-secondary"
                                        style={styles.inlineBtn}
                                    >
                                        {pasted ? "Pasted ✓" : "Paste"}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <div style={styles.actions}>
                        {preview ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setPreview(null);
                                    setError(null);
                                }}
                                disabled={loading}
                                className="join-modal-secondary"
                                style={styles.cancelBtn}
                            >
                                ← Change Code
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={loading}
                                className="join-modal-secondary"
                                style={styles.cancelBtn}
                            >
                                Cancel
                            </button>
                        )}
                        <button
                            type="submit"
                            disabled={disabled}
                            className="join-modal-primary"
                            style={{
                                ...styles.submitBtn,
                                opacity: disabled ? 0.55 : 1,
                                cursor: disabled ? "not-allowed" : "pointer",
                            }}
                        >
                            {loading
                                ? preview
                                    ? "Joining..."
                                    : "Checking..."
                                : cooldown > 0
                                  ? `Wait ${cooldown}s`
                                  : preview
                                    ? "Confirm & Join →"
                                    : "Continue"}
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}

const styles = {
    overlay: {
        position: "fixed",
        inset: 0,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 1000,
        animation: "joinModalFade 140ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 444,
        maxHeight: "88vh",
        overflowY: "auto",
        backgroundColor: colors.bgSurface,
        borderRadius: 16,
        padding: 24,
        border: `1px solid ${colors.border}`,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "joinModalPop 160ms cubic-bezier(0.16, 1, 0.3, 1)",
    },
    headerRow: {
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 18,
    },
    headerLeft: {
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
    },
    iconWrap: {
        width: 38,
        height: 38,
        borderRadius: 10,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        color: colors.textPrimary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
    },
    successIconWrap: {
        width: 38,
        height: 38,
        borderRadius: 10,
        backgroundColor: colors.successBg,
        border: `1px solid ${colors.successBorder}`,
        color: colors.success,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 9,
        border: `1px solid ${colors.dangerBorder}`,
        backgroundColor: colors.dangerBg,
        color: colors.danger,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        flexShrink: 0,
        transition: "all 130ms ease",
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
        transition: "all 120ms ease",
    },
    title: {
        margin: 0,
        fontSize: 17.5,
        fontWeight: 600,
        letterSpacing: "-0.015em",
        color: colors.textPrimary,
    },
    subtitle: {
        margin: "4px 0 0",
        color: colors.textMuted,
        fontSize: 13,
        lineHeight: 1.45,
    },
    field: {
        display: "flex",
        flexDirection: "column",
    },
    labelRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 6,
    },
    label: {
        fontSize: 12.5,
        fontWeight: 500,
        color: colors.textSecondary,
    },
    statusHint: {
        fontSize: 11.5,
        color: colors.textPlaceholder,
    },
    statusHintReady: {
        color: colors.success,
        fontWeight: 600,
    },
    inputShell: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "5px 6px 5px 12px",
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.border}`,
        borderRadius: 10,
        transition: "border-color 120ms ease, box-shadow 120ms ease",
    },
    inputShellFocused: {
        borderColor: colors.primary,
        boxShadow: `0 0 0 3px ${colors.primaryRing}`,
    },
    input: {
        flex: 1,
        minWidth: 0,
        minHeight: 34,
        border: "none",
        outline: "none",
        backgroundColor: "transparent",
        fontSize: 16,
        fontWeight: 600,
        fontFamily: fonts.mono,
        letterSpacing: "0.14em",
        color: colors.textPrimary,
    },
    inlineBtn: {
        minHeight: 32,
        padding: "5px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        cursor: "pointer",
        flexShrink: 0,
        transition: "all 120ms ease",
    },
    previewCard: {
        padding: 15,
        borderRadius: 12,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
    },
    previewHeader: {
        display: "flex",
        alignItems: "center",
        gap: 12,
    },
    previewMonogram: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 16,
        fontWeight: 700,
        flexShrink: 0,
    },
    previewName: {
        margin: 0,
        fontSize: 15.5,
        fontWeight: 600,
        color: colors.textPrimary,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    previewMeta: {
        margin: "3px 0 0",
        fontSize: 12,
        color: colors.textMuted,
    },
    previewDesc: {
        margin: "12px 0 0",
        fontSize: 13,
        lineHeight: 1.45,
        color: colors.textSecondary,
    },
    previewFooter: {
        marginTop: 12,
        paddingTop: 10,
        borderTop: `1px solid ${colors.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
    },
    previewRoleNote: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    previewCodePill: {
        fontFamily: fonts.mono,
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: "0.08em",
        padding: "3px 8px",
        borderRadius: 6,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        color: colors.textPrimary,
    },
    error: {
        color: colors.dangerText,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 10,
        padding: "9px 12px",
        margin: "0 0 14px",
        fontSize: 12.5,
        lineHeight: 1.4,
    },
    actions: {
        display: "flex",
        justifyContent: "flex-end",
        gap: 8,
        marginTop: 22,
    },
    cancelBtn: {
        minHeight: 40,
        padding: "8px 15px",
        fontSize: 13.5,
        fontWeight: 500,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 9,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    submitBtn: {
        minHeight: 40,
        padding: "8px 16px",
        fontSize: 13.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: "#FFFFFF",
        backgroundColor: colors.primary,
        border: `1px solid ${colors.primary}`,
        borderRadius: 9,
        cursor: "pointer",
        boxShadow: shadows.buttonPrimary,
        transition: "all 120ms ease",
    },
};
