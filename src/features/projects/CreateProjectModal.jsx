import { useEffect, useId, useState } from "react";
import QRCode from "qrcode";
import { createProject, getProjectJoinCode } from "./projects";
import { createProjectFolder } from "../files/files";
import { createPost } from "../feed/posts";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;
const NAME_MAX = 80;
const DESC_MAX = 140;

const FOLDER_TEMPLATES = [
    {
        id: "blank",
        label: "Blank",
        hint: "Start empty",
        folders: [],
    },
    {
        id: "code",
        label: "Code Project",
        hint: "src, docs, assets",
        folders: ["src", "docs", "assets"],
    },
    {
        id: "course",
        label: "Course / Lab",
        hint: "lectures, labs, submissions",
        folders: ["lectures", "labs", "submissions"],
    },
    {
        id: "capstone",
        label: "Capstone",
        hint: "proposal, code, presentation",
        folders: ["proposal", "code", "presentation"],
    },
];

function extractCreatedProject(data, fallbackName, fallbackDescription) {
    const row = Array.isArray(data) ? data[0] : data;
    if (row && typeof row === "object") {
        return {
            id: row.id ?? row.project_id ?? null,
            name: row.name || fallbackName,
            description: row.description ?? fallbackDescription,
            joinCode: row.join_code || null,
        };
    }
    return {
        id: row ?? null,
        name: fallbackName,
        description: fallbackDescription,
        joinCode: null,
    };
}

export default function CreateProjectModal({ userId, onClose, onCreated, onOpenProject }) {
    const titleId = useId();
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [templateId, setTemplateId] = useState("code");
    const [postWelcome, setPostWelcome] = useState(true);
    const [focusedField, setFocusedField] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const [loadingStatus, setLoadingStatus] = useState("Creating...");

    // Post-create Invite Kit state
    const [created, setCreated] = useState(null);
    const [setupSummary, setSetupSummary] = useState([]);
    const [setupWarnings, setSetupWarnings] = useState([]);
    const [qrDataUrl, setQrDataUrl] = useState("");
    const [showQr, setShowQr] = useState(false);
    const [copiedCode, setCopiedCode] = useState(false);
    const [copiedInvite, setCopiedInvite] = useState(false);

    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key === "Escape" && !loading) {
                onClose?.();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [loading, onClose]);

    useEffect(() => {
        let active = true;
        if (!created?.joinCode) {
            setQrDataUrl("");
            return undefined;
        }

        QRCode.toDataURL(created.joinCode, {
            width: 148,
            margin: 1,
            color: {
                dark: colors.textPrimary,
                light: colors.bgSurface,
            },
        })
            .then((url) => {
                if (active) setQrDataUrl(url);
            })
            .catch(() => {
                if (active) setQrDataUrl("");
            });

        return () => {
            active = false;
        };
    }, [created?.joinCode]);

    async function submit(event) {
        event.preventDefault();
        if (loading) return;

        const trimmedName = name.trim();
        const trimmedDesc = description.trim();
        if (!trimmedName) {
            setError("Please enter a project name.");
            return;
        }

        setLoading(true);
        setLoadingStatus("Creating project...");
        setError(null);

        const { data, error: requestError } = await createProject(
            trimmedName,
            trimmedDesc || null
        );

        if (requestError) {
            setLoading(false);
            console.error("Create project error:", requestError);
            setError(requestError.message || "Could not create project.");
            return;
        }

        const project = extractCreatedProject(data, trimmedName, trimmedDesc || null);
        const completed = [];
        const warnings = [];

        if (project.id && !project.joinCode) {
            const { data: fetchedCode } = await getProjectJoinCode(project.id);
            if (fetchedCode) {
                project.joinCode = fetchedCode;
            }
        }

        const selectedTemplate =
            FOLDER_TEMPLATES.find((item) => item.id === templateId) || FOLDER_TEMPLATES[0];

        if (project.id && selectedTemplate.folders.length > 0) {
            setLoadingStatus("Setting up starter folders...");
            const folderResults = await Promise.all(
                selectedTemplate.folders.map((folderName) =>
                    createProjectFolder(project.id, "", folderName)
                )
            );
            const createdCount = folderResults.filter((res) => !res.error).length;
            if (createdCount > 0) {
                completed.push(
                    `Created ${createdCount} starter ${createdCount === 1 ? "folder" : "folders"} (${selectedTemplate.folders.join(", ")})`
                );
            }
            if (createdCount < selectedTemplate.folders.length) {
                warnings.push("Some starter folders could not be initialized automatically.");
            }
        }

        if (project.id && postWelcome && userId) {
            setLoadingStatus("Posting welcome update...");
            const welcomeLines = [
                trimmedDesc || `Welcome to ${trimmedName}!`,
                selectedTemplate.folders.length > 0
                    ? `Starter folders ready in Files: ${selectedTemplate.folders.map((f) => `${f}/`).join(", ")}.`
                    : null,
                "Use the Files tab to share and organize code, and jump into Chat for real-time discussion.",
            ].filter(Boolean);

            const { error: postErr } = await createPost(
                project.id,
                userId,
                `Welcome to ${trimmedName}`,
                welcomeLines.join("\n\n")
            );
            if (!postErr) {
                completed.push("Posted welcome guidelines to Feed");
            } else {
                warnings.push("Welcome post could not be published automatically.");
            }
        }

        setLoading(false);
        setSetupSummary(completed);
        setSetupWarnings(warnings);
        setCreated(project);
        onCreated?.(project);
    }

    async function handleCopyCode() {
        if (!created?.joinCode) return;
        try {
            await navigator.clipboard.writeText(created.joinCode);
            setCopiedCode(true);
            window.setTimeout(() => setCopiedCode(false), 2000);
        } catch {
            setError("Could not copy automatically. Select the code and copy it manually.");
        }
    }

    async function handleCopyInviteMessage() {
        if (!created?.joinCode) return;
        const message = `Join "${created.name}" on School Platform — Code: ${created.joinCode}`;
        try {
            await navigator.clipboard.writeText(message);
            setCopiedInvite(true);
            window.setTimeout(() => setCopiedInvite(false), 2200);
        } catch {
            setError("Could not copy invite message automatically.");
        }
    }

    const canSubmit = !loading && name.trim().length > 0;

    return (
        <div
            style={styles.overlay}
            onClick={() => {
                if (!loading) onClose?.();
            }}
        >
            <style>{`
                @keyframes projModalFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes projModalPop {
                    from { opacity: 0; transform: translateY(6px) scale(0.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .proj-modal-close:hover {
                    background-color: ${colors.bgHover} !important;
                    color: ${colors.textPrimary} !important;
                }
                .proj-modal-secondary:hover:not(:disabled) {
                    background-color: ${colors.bgSubtle} !important;
                    border-color: ${colors.borderStrong} !important;
                }
                .proj-modal-primary:hover:not(:disabled) {
                    background-color: ${colors.primaryHover} !important;
                }
                .proj-template-card:hover:not(:disabled) {
                    border-color: ${colors.borderStrong} !important;
                    background-color: ${colors.bgSubtle} !important;
                }
            `}</style>

            {created ? (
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
                                <h2 id={titleId} style={styles.title}>Project Ready</h2>
                                <p style={styles.subtitle}>
                                    <strong style={{ color: colors.textPrimary }}>{created.name}</strong> is live. Share the invite kit below so contributors can join.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="proj-modal-close"
                            style={styles.closeBtn}
                            aria-label="Close"
                        >
                            ×
                        </button>
                    </div>

                    {error && <div role="alert" style={styles.error}>{error}</div>}

                    {setupSummary.length > 0 && (
                        <div style={styles.summaryList}>
                            {setupSummary.map((item) => (
                                <div key={item} style={styles.summaryItem}>
                                    <span style={styles.summaryDot} aria-hidden="true">✓</span>
                                    <span>{item}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {setupWarnings.length > 0 && (
                        <div style={styles.warningNote}>{setupWarnings.join(" ")}</div>
                    )}

                    {created.joinCode ? (
                        <div style={styles.codeCard}>
                            <div style={styles.codeHeaderRow}>
                                <span style={styles.codeLabel}>Invite Kit</span>
                                {qrDataUrl && (
                                    <button
                                        type="button"
                                        onClick={() => setShowQr((prev) => !prev)}
                                        style={styles.qrToggleBtn}
                                    >
                                        {showQr ? "Hide QR" : "Show QR"}
                                    </button>
                                )}
                            </div>

                            <div style={styles.codeRow}>
                                <code style={styles.codeValue}>{created.joinCode}</code>
                                <button
                                    type="button"
                                    onClick={handleCopyCode}
                                    className="proj-modal-secondary"
                                    style={{
                                        ...styles.copyBtn,
                                        ...(copiedCode ? styles.copyBtnSuccess : {}),
                                    }}
                                >
                                    {copiedCode ? "Copied ✓" : "Copy Code"}
                                </button>
                            </div>

                            <div style={styles.shareActionsRow}>
                                <button
                                    type="button"
                                    onClick={handleCopyInviteMessage}
                                    className="proj-modal-secondary"
                                    style={{
                                        ...styles.shareMsgBtn,
                                        ...(copiedInvite ? styles.copyBtnSuccess : {}),
                                    }}
                                >
                                    {copiedInvite ? "Invite Message Copied ✓" : "Copy Invite Message"}
                                </button>
                            </div>

                            {showQr && qrDataUrl && (
                                <div style={styles.qrBox}>
                                    <img
                                        src={qrDataUrl}
                                        alt={`QR code for join code ${created.joinCode}`}
                                        style={styles.qrImg}
                                    />
                                    <span style={styles.qrCaption}>
                                        Scan with any phone camera to grab code <strong>{created.joinCode}</strong>
                                    </span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div style={styles.codeCard}>
                            <p style={{ ...styles.codeHint, margin: 0 }}>
                                Your project is live on the dashboard. Copy its join code anytime from the projects table or Project Members.
                            </p>
                        </div>
                    )}

                    <div style={styles.actions}>
                        <button
                            type="button"
                            onClick={onClose}
                            className="proj-modal-secondary"
                            style={styles.cancelBtn}
                        >
                            Done
                        </button>
                        {created.id && onOpenProject && (
                            <button
                                type="button"
                                onClick={() => onOpenProject(created.id)}
                                className="proj-modal-primary"
                                style={styles.submitBtn}
                            >
                                Open Project →
                            </button>
                        )}
                    </div>
                </section>
            ) : (
                <form
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    onSubmit={submit}
                    style={styles.modal}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div style={styles.headerRow}>
                        <div style={styles.headerLeft}>
                            <div style={styles.iconWrap} aria-hidden="true">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                                    <line x1="12" y1="11" x2="12" y2="17" />
                                    <line x1="9" y1="14" x2="15" y2="14" />
                                </svg>
                            </div>
                            <div>
                                <h2 id={titleId} style={styles.title}>Create Project</h2>
                                <p style={styles.subtitle}>
                                    Bootstrap a private workspace with starter folders and an instant invite kit.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="proj-modal-close"
                            style={styles.closeBtn}
                            aria-label="Close"
                        >
                            ×
                        </button>
                    </div>

                    {error && <div role="alert" style={styles.error}>{error}</div>}

                    <div style={styles.field}>
                        <div style={styles.labelRow}>
                            <label htmlFor="create-project-name" style={styles.label}>
                                Project name
                            </label>
                            <span style={styles.counter}>
                                {name.length}/{NAME_MAX}
                            </span>
                        </div>
                        <input
                            id="create-project-name"
                            autoFocus
                            value={name}
                            onFocus={() => setFocusedField("name")}
                            onBlur={() => setFocusedField(null)}
                            onChange={(event) => {
                                setName(event.target.value);
                                if (error) setError(null);
                            }}
                            placeholder="e.g. DSA Lab — Spring"
                            disabled={loading}
                            maxLength={NAME_MAX}
                            style={{
                                ...styles.input,
                                ...(focusedField === "name" ? styles.inputFocused : {}),
                            }}
                        />
                    </div>

                    <div style={{ ...styles.field, marginTop: 14 }}>
                        <div style={styles.labelRow}>
                            <label htmlFor="create-project-desc" style={styles.label}>
                                Description <span style={styles.optional}>(optional)</span>
                            </label>
                            <span style={styles.counter}>
                                {description.length}/{DESC_MAX}
                            </span>
                        </div>
                        <textarea
                            id="create-project-desc"
                            rows={2}
                            value={description}
                            onFocus={() => setFocusedField("desc")}
                            onBlur={() => setFocusedField(null)}
                            onChange={(event) => setDescription(event.target.value)}
                            placeholder="e.g. Data Structures & Algorithms source files and lab submissions"
                            disabled={loading}
                            maxLength={DESC_MAX}
                            style={{
                                ...styles.textarea,
                                ...(focusedField === "desc" ? styles.inputFocused : {}),
                            }}
                        />
                    </div>

                    {/* Starter Folder Templates */}
                    <div style={{ ...styles.field, marginTop: 16 }}>
                        <div style={styles.labelRow}>
                            <span style={styles.label}>Starter folder template</span>
                            <span style={styles.optional}>Auto-created in Files</span>
                        </div>
                        <div style={styles.templateGrid}>
                            {FOLDER_TEMPLATES.map((tpl) => {
                                const active = templateId === tpl.id;
                                return (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        disabled={loading}
                                        onClick={() => setTemplateId(tpl.id)}
                                        className="proj-template-card"
                                        style={{
                                            ...styles.templateCard,
                                            ...(active ? styles.templateCardActive : {}),
                                        }}
                                        aria-pressed={active}
                                    >
                                        <span style={styles.templateTitle}>{tpl.label}</span>
                                        <span style={styles.templateHint}>{tpl.hint}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Optional Welcome Feed Post */}
                    {userId && (
                        <label style={styles.checkboxRow}>
                            <input
                                type="checkbox"
                                checked={postWelcome}
                                disabled={loading}
                                onChange={(event) => setPostWelcome(event.target.checked)}
                                style={styles.checkbox}
                            />
                            <span style={styles.checkboxCopy}>
                                <strong style={{ color: colors.textPrimary, fontWeight: 500 }}>
                                    Post a welcome update to Feed
                                </strong>
                                <span style={styles.checkboxSub}>
                                    Helps new contributors immediately see the project purpose and folder layout.
                                </span>
                            </span>
                        </label>
                    )}

                    <div style={styles.actions}>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="proj-modal-secondary"
                            style={styles.cancelBtn}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={!canSubmit}
                            className="proj-modal-primary"
                            style={{
                                ...styles.submitBtn,
                                opacity: canSubmit ? 1 : 0.55,
                                cursor: canSubmit ? "pointer" : "not-allowed",
                            }}
                        >
                            {loading ? loadingStatus : "Create Project"}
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
        animation: "projModalFade 140ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 472,
        maxHeight: "90vh",
        overflowY: "auto",
        backgroundColor: colors.bgSurface,
        borderRadius: 16,
        padding: 24,
        border: `1px solid ${colors.border}`,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "projModalPop 160ms cubic-bezier(0.16, 1, 0.3, 1)",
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
        borderRadius: 8,
        border: "none",
        backgroundColor: "transparent",
        color: colors.textMuted,
        fontSize: 22,
        lineHeight: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        flexShrink: 0,
        transition: "background-color 120ms ease, color 120ms ease",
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
    optional: {
        color: colors.textPlaceholder,
        fontSize: 11.5,
        fontWeight: 400,
    },
    counter: {
        fontSize: 11.5,
        color: colors.textPlaceholder,
        fontVariantNumeric: "tabular-nums",
    },
    input: {
        width: "100%",
        minHeight: 42,
        boxSizing: "border-box",
        padding: "10px 12px",
        fontSize: 14,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.border}`,
        borderRadius: 10,
        outline: "none",
        transition: "border-color 120ms ease, box-shadow 120ms ease",
    },
    textarea: {
        width: "100%",
        boxSizing: "border-box",
        padding: "9px 12px",
        fontSize: 13.5,
        lineHeight: 1.45,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.border}`,
        borderRadius: 10,
        outline: "none",
        resize: "vertical",
        minHeight: 62,
        transition: "border-color 120ms ease, box-shadow 120ms ease",
    },
    inputFocused: {
        borderColor: colors.primary,
        boxShadow: `0 0 0 3px ${colors.primaryRing}`,
    },
    templateGrid: {
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 8,
    },
    templateCard: {
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 2,
        padding: "9px 11px",
        borderRadius: 10,
        border: `1.5px solid ${colors.border}`,
        backgroundColor: colors.bgSurface,
        textAlign: "left",
        cursor: "pointer",
        fontFamily: fonts.sans,
        transition: "all 120ms ease",
    },
    templateCardActive: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft,
        boxShadow: `0 0 0 2px ${colors.primaryRing}`,
    },
    templateTitle: {
        fontSize: 13,
        fontWeight: 600,
        color: colors.textPrimary,
    },
    templateHint: {
        fontSize: 11.5,
        color: colors.textMuted,
        lineHeight: 1.35,
    },
    checkboxRow: {
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        marginTop: 14,
        padding: "10px 12px",
        borderRadius: 10,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.borderSubtle}`,
        cursor: "pointer",
    },
    checkbox: {
        marginTop: 2,
        accentColor: colors.primary,
        cursor: "pointer",
    },
    checkboxCopy: {
        display: "flex",
        flexDirection: "column",
        gap: 2,
        fontSize: 12.5,
        lineHeight: 1.35,
    },
    checkboxSub: {
        fontSize: 11.5,
        color: colors.textMuted,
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
    summaryList: {
        display: "grid",
        gap: 6,
        marginBottom: 14,
        padding: "10px 12px",
        borderRadius: 10,
        backgroundColor: colors.successBg,
        border: `1px solid ${colors.successBorder}`,
    },
    summaryItem: {
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        fontSize: 12.5,
        color: colors.success,
        lineHeight: 1.4,
    },
    summaryDot: {
        fontWeight: 700,
        flexShrink: 0,
    },
    warningNote: {
        marginBottom: 12,
        padding: "8px 10px",
        borderRadius: 8,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        color: colors.textMuted,
        fontSize: 12,
    },
    codeCard: {
        padding: 16,
        borderRadius: 12,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
    },
    codeHeaderRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 8,
    },
    codeLabel: {
        fontSize: 11.5,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.05em",
        color: colors.textMuted,
    },
    qrToggleBtn: {
        border: "none",
        background: "transparent",
        padding: 0,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        textDecoration: "underline",
        cursor: "pointer",
    },
    codeRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "10px 12px",
        borderRadius: 10,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
    },
    codeValue: {
        fontFamily: fonts.mono,
        fontSize: 18,
        fontWeight: 700,
        letterSpacing: "0.14em",
        color: colors.textPrimary,
        userSelect: "all",
    },
    copyBtn: {
        minHeight: 36,
        padding: "7px 12px",
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
        flexShrink: 0,
        transition: "all 120ms ease",
    },
    copyBtnSuccess: {
        color: colors.success,
        backgroundColor: colors.successBg,
        borderColor: colors.successBorder,
    },
    shareActionsRow: {
        marginTop: 10,
        display: "flex",
        gap: 8,
    },
    shareMsgBtn: {
        width: "100%",
        minHeight: 36,
        padding: "7px 12px",
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    qrBox: {
        marginTop: 12,
        padding: 12,
        borderRadius: 10,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        textAlign: "center",
    },
    qrImg: {
        width: 148,
        height: 148,
        borderRadius: 6,
        display: "block",
    },
    qrCaption: {
        fontSize: 12,
        color: colors.textMuted,
    },
    codeHint: {
        margin: "10px 0 0",
        fontSize: 12,
        lineHeight: 1.45,
        color: colors.textMuted,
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
