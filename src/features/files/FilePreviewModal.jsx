import { useEffect, useId, useMemo, useState } from "react";
import { formatFileSize } from "./files";
import { renderSafeMarkdown } from "./markdown";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

function getLanguageLabel(fileName) {
    const ext = String(fileName || "").split(".").pop()?.toLowerCase() || "";
    const labels = {
        js: "JavaScript",
        jsx: "React JSX",
        mjs: "JS Module",
        cjs: "CommonJS",
        ts: "TypeScript",
        tsx: "React TSX",
        py: "Python",
        java: "Java",
        c: "C",
        cpp: "C++",
        cc: "C++",
        h: "C/C++ Header",
        hpp: "C++ Header",
        cs: "C#",
        go: "Go",
        rs: "Rust",
        rb: "Ruby",
        php: "PHP",
        sql: "SQL",
        json: "JSON",
        md: "Markdown",
        markdown: "Markdown",
        html: "HTML",
        htm: "HTML",
        css: "CSS",
        scss: "SCSS",
        xml: "XML",
        yml: "YAML",
        yaml: "YAML",
        toml: "TOML",
        sh: "Shell",
        bash: "Bash",
        csv: "CSV",
        txt: "Plain Text",
        log: "Log",
        docx: "Word Document",
        pdf: "PDF",
    };
    return labels[ext] || (ext ? ext.toUpperCase() : "File");
}

export default function FilePreviewModal({
    preview,
    loading,
    loadingName,
    onClose,
    onDownload,
    onOpenExternal,
}) {
    const titleId = useId();
    const [wrapLines, setWrapLines] = useState(false);
    const [copied, setCopied] = useState(false);
    const [mdMode, setMdMode] = useState("rendered");

    const isMarkdown = Boolean(preview?.kind === "text" && /\.(md|markdown)$/i.test(preview?.name || ""));

    useEffect(() => {
        setCopied(false);
        setMdMode("rendered");
    }, [preview?.name, preview?.kind]);

    useEffect(() => {
        if (!preview && !loading) return undefined;
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                onClose?.();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [preview, loading, onClose]);

    const lines = useMemo(() => {
        if (preview?.kind !== "text") return [];
        return String(preview.content ?? "").replace(/\r\n/g, "\n").split("\n");
    }, [preview?.kind, preview?.content]);

    const renderedMarkdownHtml = useMemo(() => {
        if (!isMarkdown) return "";
        return renderSafeMarkdown(preview?.content || "");
    }, [isMarkdown, preview?.content]);

    if (!loading && !preview) return null;

    async function handleCopyText() {
        if (preview?.kind !== "text") return;
        try {
            await navigator.clipboard.writeText(preview.content || "");
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard blocked; ignore silently
        }
    }

    if (loading) {
        return (
            <div style={styles.overlay} onClick={onClose}>
                <div
                    role="dialog"
                    aria-modal="true"
                    style={styles.loadingCard}
                    onClick={(event) => event.stopPropagation()}
                >
                    <div style={styles.spinner} />
                    <div>
                        <strong style={styles.loadingTitle}>Opening preview...</strong>
                        <p style={styles.loadingSub}>{loadingName || "Loading file"}</p>
                    </div>
                </div>
            </div>
        );
    }

    const langLabel = getLanguageLabel(preview.name);
    const isAudio = preview.kind === "media" && /\.(mp3|wav)$/i.test(preview.name);

    return (
        <div style={styles.overlay} onClick={onClose}>
            <style>{`
                .file-preview-prose h1 { font-size: 20px; margin: 0 0 12px; color: ${colors.textPrimary}; border-bottom: 1px solid ${colors.borderSubtle}; padding-bottom: 8px; }
                .file-preview-prose h2 { font-size: 16.5px; margin: 18px 0 8px; color: ${colors.textPrimary}; }
                .file-preview-prose h3, .file-preview-prose h4 { font-size: 14.5px; margin: 14px 0 6px; color: ${colors.textPrimary}; }
                .file-preview-prose p { margin: 0 0 10px; line-height: 1.65; color: ${colors.textSecondary}; font-size: 14px; }
                .file-preview-prose ul, .file-preview-prose ol { margin: 0 0 12px; padding-left: 22px; color: ${colors.textSecondary}; font-size: 14px; line-height: 1.6; }
                .file-preview-prose code { font-family: ${fonts.mono}; font-size: 12.5px; background: ${colors.bgSubtle}; border: 1px solid ${colors.borderSubtle}; border-radius: 5px; padding: 1px 5px; color: ${colors.textPrimary}; }
                .file-preview-prose pre { background: ${colors.bgSubtle}; border: 1px solid ${colors.border}; border-radius: 10px; padding: 12px 14px; overflow-x: auto; margin: 0 0 12px; }
                .file-preview-prose pre code { background: none; border: 0; padding: 0; }
                .file-preview-prose blockquote { margin: 0 0 12px; padding: 6px 14px; border-left: 3px solid ${colors.borderStrong}; color: ${colors.textMuted}; background: ${colors.bgSubtle}; border-radius: 0 8px 8px 0; }
                .file-preview-prose a { color: ${colors.textPrimary}; text-decoration: underline; }
                .file-preview-prose hr { border: 0; border-top: 1px solid ${colors.border}; margin: 14px 0; }
                .file-preview-btn:hover { background-color: ${colors.bgHover} !important; border-color: ${colors.borderStrong} !important; }
                .file-preview-close:hover { background-color: ${colors.bgHover} !important; color: ${colors.textPrimary} !important; }
            `}</style>

            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                style={{
                    ...styles.modal,
                    maxWidth: preview.kind === "pdf" ? 940 : 860,
                }}
                onClick={(event) => event.stopPropagation()}
            >
                {/* Header */}
                <header style={styles.header}>
                    <div style={styles.headerLeft}>
                        <strong id={titleId} style={styles.fileName} title={preview.name}>
                            {preview.name}
                        </strong>
                        <div style={styles.badges}>
                            <span style={styles.badge}>{langLabel}</span>
                            {preview.size > 0 && (
                                <span style={styles.badge}>{formatFileSize(preview.size)}</span>
                            )}
                            {preview.kind === "text" && (
                                <span style={styles.badge}>
                                    {lines.length} {lines.length === 1 ? "line" : "lines"}
                                </span>
                            )}
                        </div>
                    </div>

                    <div style={styles.headerActions}>
                        {isMarkdown && (
                            <div style={styles.segmented}>
                                <button
                                    type="button"
                                    onClick={() => setMdMode("rendered")}
                                    style={{
                                        ...styles.segBtn,
                                        ...(mdMode === "rendered" ? styles.segBtnActive : {}),
                                    }}
                                >
                                    Rendered
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setMdMode("raw")}
                                    style={{
                                        ...styles.segBtn,
                                        ...(mdMode === "raw" ? styles.segBtnActive : {}),
                                    }}
                                >
                                    Raw
                                </button>
                            </div>
                        )}

                        {preview.kind === "text" && (!isMarkdown || mdMode === "raw") && (
                            <button
                                type="button"
                                onClick={() => setWrapLines((w) => !w)}
                                className="file-preview-btn"
                                style={{
                                    ...styles.actionBtn,
                                    ...(wrapLines ? styles.actionBtnActive : {}),
                                }}
                            >
                                {wrapLines ? "Wrap: On" : "Wrap: Off"}
                            </button>
                        )}

                        {preview.kind === "text" && (
                            <button
                                type="button"
                                onClick={handleCopyText}
                                className="file-preview-btn"
                                style={{
                                    ...styles.actionBtn,
                                    ...(copied ? styles.actionBtnSuccess : {}),
                                }}
                            >
                                {copied ? "Copied ✓" : "Copy"}
                            </button>
                        )}

                        {(preview.kind === "pdf" || preview.kind === "image") && onOpenExternal && (
                            <button
                                type="button"
                                onClick={onOpenExternal}
                                className="file-preview-btn"
                                style={styles.actionBtn}
                            >
                                New Tab ↗
                            </button>
                        )}

                        {onDownload && (
                            <button
                                type="button"
                                onClick={onDownload}
                                className="file-preview-btn"
                                style={styles.actionBtn}
                            >
                                Download
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={onClose}
                            className="file-preview-close"
                            style={styles.closeBtn}
                            aria-label="Close preview"
                        >
                            ×
                        </button>
                    </div>
                </header>

                {/* Preview Body */}
                <div style={styles.body}>
                    {preview.kind === "text" && isMarkdown && mdMode === "rendered" ? (
                        <article
                            className="file-preview-prose"
                            style={styles.proseWrap}
                            dangerouslySetInnerHTML={{ __html: renderedMarkdownHtml }}
                        />
                    ) : preview.kind === "text" ? (
                        <div style={styles.codeScroll}>
                            <table style={styles.codeTable}>
                                <tbody>
                                    {lines.map((line, index) => (
                                        <tr key={index}>
                                            <td style={styles.lineNum} aria-hidden="true">
                                                {index + 1}
                                            </td>
                                            <td
                                                style={{
                                                    ...styles.codeCell,
                                                    whiteSpace: wrapLines ? "pre-wrap" : "pre",
                                                    wordBreak: wrapLines ? "break-word" : "normal",
                                                }}
                                            >
                                                {line || " "}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : preview.kind === "docx" ? (
                        <article
                            className="file-preview-prose"
                            style={styles.proseWrap}
                            dangerouslySetInnerHTML={{ __html: preview.html }}
                        />
                    ) : preview.kind === "image" ? (
                        <div style={styles.mediaCenter}>
                            <img
                                src={preview.url}
                                alt={preview.name}
                                style={styles.previewImg}
                            />
                        </div>
                    ) : preview.kind === "pdf" ? (
                        <iframe
                            src={preview.url}
                            title={preview.name}
                            style={styles.pdfFrame}
                        />
                    ) : preview.kind === "media" ? (
                        <div style={styles.mediaCenter}>
                            {isAudio ? (
                                <audio controls src={preview.url} style={{ width: "100%", maxWidth: 520 }} />
                            ) : (
                                <video controls src={preview.url} style={styles.previewVideo} />
                            )}
                        </div>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

const styles = {
    overlay: {
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        fontFamily: fonts.sans,
    },
    loadingCard: {
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "18px 22px",
        borderRadius: 14,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        boxShadow: shadows.modal,
    },
    spinner: {
        width: 22,
        height: 22,
        border: `2.5px solid ${colors.border}`,
        borderTopColor: colors.primary,
        borderRadius: "50%",
        animation: "filesSpin 0.8s linear infinite",
        flexShrink: 0,
    },
    loadingTitle: {
        display: "block",
        fontSize: 14,
        color: colors.textPrimary,
    },
    loadingSub: {
        margin: "3px 0 0",
        fontSize: 12.5,
        color: colors.textMuted,
    },
    modal: {
        width: "100%",
        maxHeight: "88vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        boxShadow: shadows.modal,
        overflow: "hidden",
    },
    header: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 16px",
        backgroundColor: colors.bgSubtle,
        borderBottom: `1px solid ${colors.border}`,
        flexWrap: "wrap",
        flexShrink: 0,
    },
    headerLeft: {
        display: "flex",
        alignItems: "center",
        gap: 10,
        minWidth: 0,
        flex: 1,
        flexWrap: "wrap",
    },
    fileName: {
        fontSize: 14.5,
        fontWeight: 600,
        color: colors.textPrimary,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        maxWidth: 320,
    },
    badges: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
    },
    badge: {
        fontSize: 11,
        fontWeight: 600,
        padding: "2px 8px",
        borderRadius: 999,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        color: colors.textSecondary,
    },
    headerActions: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
    },
    segmented: {
        display: "inline-flex",
        padding: 2,
        borderRadius: 8,
        backgroundColor: colors.bgHover,
        border: `1px solid ${colors.border}`,
    },
    segBtn: {
        border: 0,
        background: "transparent",
        padding: "4px 9px",
        borderRadius: 6,
        fontSize: 11.5,
        fontWeight: 600,
        color: colors.textMuted,
        cursor: "pointer",
        fontFamily: fonts.sans,
    },
    segBtnActive: {
        backgroundColor: colors.bgSurface,
        color: colors.textPrimary,
        boxShadow: shadows.card,
    },
    actionBtn: {
        minHeight: 30,
        padding: "4px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    actionBtnActive: {
        backgroundColor: colors.primarySoft,
        borderColor: colors.borderStrong,
        color: colors.textPrimary,
    },
    actionBtnSuccess: {
        backgroundColor: colors.successBg,
        borderColor: colors.successBorder,
        color: colors.success,
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 8,
        border: 0,
        background: "transparent",
        color: colors.textMuted,
        fontSize: 22,
        lineHeight: 1,
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
    },
    body: {
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        backgroundColor: colors.bgSurface,
    },
    codeScroll: {
        width: "100%",
        overflowX: "auto",
        padding: "10px 0",
    },
    codeTable: {
        width: "100%",
        borderCollapse: "collapse",
        fontFamily: fonts.mono,
        fontSize: 12.5,
        lineHeight: 1.6,
    },
    lineNum: {
        width: 1,
        minWidth: 44,
        padding: "0 12px",
        textAlign: "right",
        verticalAlign: "top",
        color: colors.textPlaceholder,
        userSelect: "none",
        borderRight: `1px solid ${colors.borderSubtle}`,
    },
    codeCell: {
        padding: "0 16px",
        color: colors.textPrimary,
        verticalAlign: "top",
    },
    proseWrap: {
        padding: "22px 26px",
        maxWidth: 740,
        margin: "0 auto",
    },
    mediaCenter: {
        padding: 24,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 280,
        backgroundColor: colors.bgSubtle,
    },
    previewImg: {
        maxWidth: "100%",
        maxHeight: "70vh",
        borderRadius: 10,
        border: `1px solid ${colors.border}`,
        objectFit: "contain",
        backgroundColor: colors.bgSurface,
    },
    previewVideo: {
        maxWidth: "100%",
        maxHeight: "70vh",
        borderRadius: 10,
        backgroundColor: "#000000",
    },
    pdfFrame: {
        width: "100%",
        height: "74vh",
        border: 0,
        display: "block",
        backgroundColor: colors.bgSubtle,
    },
};
