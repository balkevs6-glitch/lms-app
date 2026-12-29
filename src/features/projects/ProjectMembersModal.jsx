import { useEffect, useId, useMemo, useState } from "react";
import ArtisticQrCode from "./ArtisticQrCode";
import {
    getProjectMemberActivity,
    getProjectMembers,
    leaveProject,
    removeProjectMember,
    rotateProjectJoinCode,
    setProjectJoinsLocked,
    setProjectMemberRole,
} from "./projects";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

function formatJoinedDate(timestamp) {
    if (!timestamp) return null;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}

function formatActivitySummary(activity) {
    if (!activity) return null;
    const parts = [];
    if (activity.posts > 0) {
        parts.push(`${activity.posts} ${activity.posts === 1 ? "post" : "posts"}`);
    }
    if (activity.messages > 0) {
        parts.push(`${activity.messages} ${activity.messages === 1 ? "msg" : "msgs"}`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
}

export default function ProjectMembersModal({
    projectId,
    projectName = "this project",
    currentUserId,
    canManageMembers,
    joinCode = null,
    joinsLocked = false,
    onJoinCodeRotated,
    onJoinsLockedChange,
    onLeftProject,
    onClose,
}) {
    const titleId = useId();
    const [members, setMembers] = useState([]);
    const [activityMap, setActivityMap] = useState(() => new Map());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [searchFocused, setSearchFocused] = useState(false);

    // Inline row confirmation state: { userId, action: "remove" | "promote" | "demote" }
    const [pendingAction, setPendingAction] = useState(null);
    const [busyUserId, setBusyUserId] = useState(null);

    // Maintainer invite controls
    const [activeJoinCode, setActiveJoinCode] = useState(joinCode);
    const [isJoinsLocked, setIsJoinsLocked] = useState(Boolean(joinsLocked));
    const [copiedCode, setCopiedCode] = useState(false);
    const [copiedMessage, setCopiedMessage] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const [confirmRotate, setConfirmRotate] = useState(false);
    const [rotating, setRotating] = useState(false);
    const [togglingLock, setTogglingLock] = useState(false);

    // Self-service Leave Project state
    const [confirmLeave, setConfirmLeave] = useState(false);
    const [leaving, setLeaving] = useState(false);

    useEffect(() => {
        setActiveJoinCode(joinCode);
    }, [joinCode]);

    useEffect(() => {
        setIsJoinsLocked(Boolean(joinsLocked));
    }, [joinsLocked]);

    const busy = Boolean(busyUserId || rotating || togglingLock || leaving);

    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key === "Escape" && !busy) {
                onClose?.();
            }
        }
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [busy, onClose]);

    useEffect(() => {
        let active = true;

        async function loadMembersAndActivity() {
            setLoading(true);
            setError("");
            const [membersRes, activityRes] = await Promise.all([
                getProjectMembers(projectId),
                getProjectMemberActivity(projectId),
            ]);
            if (!active) return;

            if (membersRes.error) {
                console.error("Could not load project members:", membersRes.error);
                setError(membersRes.error.message || "Could not load project members.");
            } else {
                setMembers(membersRes.data || []);
            }
            if (activityRes.data) {
                setActivityMap(activityRes.data);
            }
            setLoading(false);
        }

        loadMembersAndActivity();
        return () => {
            active = false;
        };
    }, [projectId]);

    const sortedMembers = useMemo(() => {
        return [...members].sort((a, b) => {
            const roleWeight = (role) => (role === "maintainer" ? 0 : 1);
            const diff = roleWeight(a.role) - roleWeight(b.role);
            if (diff !== 0) return diff;
            const timeA = a.joined_at ? new Date(a.joined_at).getTime() : 0;
            const timeB = b.joined_at ? new Date(b.joined_at).getTime() : 0;
            return timeA - timeB;
        });
    }, [members]);

    const filteredMembers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return sortedMembers;
        return sortedMembers.filter((membership) => {
            const memberName = (membership.users?.name || "").toLowerCase();
            const role = (membership.role || "").toLowerCase();
            return memberName.includes(q) || role.includes(q);
        });
    }, [sortedMembers, searchQuery]);

    const counts = useMemo(() => {
        let maintainers = 0;
        let contributors = 0;
        for (const item of members) {
            if (item.role === "maintainer") maintainers += 1;
            else contributors += 1;
        }
        return { maintainers, contributors, total: members.length };
    }, [members]);

    const isSoleMaintainerWithOthers =
        canManageMembers && counts.maintainers <= 1 && counts.contributors > 0;

    function flashNotice(text) {
        setNotice(text);
        window.setTimeout(() => {
            setNotice((current) => (current === text ? "" : current));
        }, 3800);
    }

    async function handleCopyCode() {
        if (!activeJoinCode) return;
        try {
            await navigator.clipboard.writeText(activeJoinCode);
            setCopiedCode(true);
            window.setTimeout(() => setCopiedCode(false), 2000);
        } catch {
            setError("Could not copy automatically. Select the join code to copy it manually.");
        }
    }

    async function handleCopyInviteMessage() {
        if (!activeJoinCode) return;
        const message = `Join "${projectName}" on School Platform — Code: ${activeJoinCode}`;
        try {
            await navigator.clipboard.writeText(message);
            setCopiedMessage(true);
            window.setTimeout(() => setCopiedMessage(false), 2200);
        } catch {
            setError("Could not copy invite message automatically.");
        }
    }

    async function handleRotateCode() {
        setRotating(true);
        setError("");
        const { data: nextCode, error: rotateError } = await rotateProjectJoinCode(projectId);
        setRotating(false);
        setConfirmRotate(false);

        if (rotateError || !nextCode) {
            console.error("Could not rotate join code:", rotateError);
            setError(
                rotateError?.message ||
                    "Could not rotate the join code. Run docs/migration_medium_security_hardening.sql in Supabase first."
            );
            return;
        }

        setActiveJoinCode(nextCode);
        onJoinCodeRotated?.(nextCode);
        flashNotice("Join code rotated. Previous codes are now invalid.");
    }

    async function handleToggleJoinsLocked() {
        const nextLocked = !isJoinsLocked;
        setTogglingLock(true);
        setError("");
        const { error: lockError } = await setProjectJoinsLocked(projectId, nextLocked);
        setTogglingLock(false);

        if (lockError) {
            console.error("Could not toggle join lock:", lockError);
            setError(lockError.message || "Could not update join lock status.");
            return;
        }

        setIsJoinsLocked(nextLocked);
        onJoinsLockedChange?.(nextLocked);
        flashNotice(
            nextLocked
                ? "New joins paused. Nobody can join with the invite code until unlocked."
                : "Project reopened for new contributors."
        );
    }

    async function handleConfirmRowAction(membership) {
        const targetId = membership.users?.id;
        if (!targetId || !pendingAction) return;

        setBusyUserId(targetId);
        setError("");

        if (pendingAction.action === "remove") {
            const { error: removeError } = await removeProjectMember(projectId, targetId);
            setBusyUserId(null);
            setPendingAction(null);
            if (removeError) {
                console.error("Could not remove project member:", removeError);
                setError(removeError.message || "Could not remove this member.");
                return;
            }
            setMembers((current) => current.filter((item) => item.users?.id !== targetId));
            flashNotice(`Removed ${membership.users?.name || "member"} from the project.`);
            return;
        }

        const nextRole = pendingAction.action === "promote" ? "maintainer" : "contributor";
        const { error: roleError } = await setProjectMemberRole(projectId, targetId, nextRole);
        setBusyUserId(null);
        setPendingAction(null);

        if (roleError) {
            console.error("Could not update member role:", roleError);
            setError(roleError.message || "Could not update this member's role.");
            return;
        }

        setMembers((current) =>
            current.map((item) =>
                item.users?.id === targetId ? { ...item, role: nextRole } : item
            )
        );
        flashNotice(
            nextRole === "maintainer"
                ? `${membership.users?.name || "Member"} is now a co-maintainer.`
                : `${membership.users?.name || "Member"} was changed to contributor.`
        );
    }

    async function handleLeaveProject() {
        if (isSoleMaintainerWithOthers) return;
        setLeaving(true);
        setError("");
        const { error: leaveError } = await leaveProject(projectId);
        setLeaving(false);

        if (leaveError) {
            console.error("Could not leave project:", leaveError);
            setConfirmLeave(false);
            setError(leaveError.message || "Could not leave this project.");
            return;
        }

        onClose?.();
        onLeftProject?.();
    }

    return (
        <div
            style={styles.overlay}
            onClick={() => {
                if (!busy) onClose?.();
            }}
        >
            <style>{`
                @keyframes membersModalFade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes membersModalPop {
                    from { opacity: 0; transform: translateY(6px) scale(0.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                @keyframes membersPulse {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.45; }
                }
                .members-close-btn:hover {
                    background-color: ${colors.bgHover} !important;
                    color: ${colors.textPrimary} !important;
                }
                .members-secondary-btn:hover:not(:disabled) {
                    background-color: ${colors.bgHover} !important;
                    border-color: ${colors.borderStrong} !important;
                }
                .members-danger-outline:hover:not(:disabled) {
                    background-color: ${colors.dangerHoverBg} !important;
                    border-color: ${colors.danger} !important;
                }
                .members-danger-solid:hover:not(:disabled) {
                    background-color: ${colors.dangerHover} !important;
                }
            `}</style>

            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                style={styles.modal}
                onClick={(event) => event.stopPropagation()}
            >
                {/* Header */}
                <div style={styles.header}>
                    <div style={styles.headerLeft}>
                        <div style={styles.iconWrap} aria-hidden="true">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                                <circle cx="9" cy="7" r="4" />
                                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                            </svg>
                        </div>
                        <div>
                            <h2 id={titleId} style={styles.title}>Project Members</h2>
                            <p style={styles.subtitle}>
                                {loading
                                    ? "Loading workspace access..."
                                    : `${counts.maintainers} ${counts.maintainers === 1 ? "Maintainer" : "Maintainers"} · ${counts.contributors} ${counts.contributors === 1 ? "Contributor" : "Contributors"}`}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={busy}
                        className="members-close-btn"
                        style={styles.closeButton}
                        aria-label="Close"
                    >
                        ×
                    </button>
                </div>

                {/* Maintainer Invite & Access Control Panel */}
                {canManageMembers && activeJoinCode && (
                    <div style={styles.inviteStrip}>
                        <div style={styles.inviteTop}>
                            <div style={styles.inviteTitleGroup}>
                                <span style={styles.inviteLabel}>Invite Access</span>
                                <span
                                    style={{
                                        ...styles.lockPill,
                                        ...(isJoinsLocked ? styles.lockPillPaused : styles.lockPillOpen),
                                    }}
                                >
                                    {isJoinsLocked ? "Joins Paused" : "Open"}
                                </span>
                            </div>

                            {!confirmRotate ? (
                                <div style={styles.inviteTopControls}>
                                    <button
                                        type="button"
                                        onClick={handleToggleJoinsLocked}
                                        disabled={busy}
                                        style={styles.inlineLinkBtn}
                                    >
                                        {togglingLock
                                            ? "Updating..."
                                            : isJoinsLocked
                                              ? "Reopen joins"
                                              : "Pause joins"}
                                    </button>
                                    <span style={styles.dotSep} aria-hidden="true">·</span>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmRotate(true)}
                                        disabled={busy}
                                        style={styles.inlineLinkBtn}
                                    >
                                        Rotate code
                                    </button>
                                </div>
                            ) : (
                                <div style={styles.inlineConfirmRow}>
                                    <span style={styles.confirmPrompt}>Invalidate old code?</span>
                                    <button
                                        type="button"
                                        onClick={handleRotateCode}
                                        disabled={rotating}
                                        className="members-danger-solid"
                                        style={styles.confirmDangerBtn}
                                    >
                                        {rotating ? "Rotating..." : "Confirm"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmRotate(false)}
                                        disabled={rotating}
                                        className="members-secondary-btn"
                                        style={styles.confirmCancelBtn}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            )}
                        </div>

                        <div style={styles.inviteCodeRow}>
                            <code
                                style={{
                                    ...styles.inviteCode,
                                    opacity: isJoinsLocked ? 0.55 : 1,
                                    textDecoration: isJoinsLocked ? "line-through" : "none",
                                }}
                            >
                                {activeJoinCode}
                            </code>
                            <div style={styles.inviteCopyButtons}>
                                <button
                                    type="button"
                                    onClick={handleCopyCode}
                                    disabled={rotating}
                                    className="members-secondary-btn"
                                    style={{
                                        ...styles.copyCodeBtn,
                                        ...(copiedCode ? styles.copyCodeBtnSuccess : {}),
                                    }}
                                >
                                    {copiedCode ? "Copied ✓" : "Copy"}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyInviteMessage}
                                    disabled={rotating}
                                    className="members-secondary-btn"
                                    style={{
                                        ...styles.copyCodeBtn,
                                        ...(copiedMessage ? styles.copyCodeBtnSuccess : {}),
                                    }}
                                >
                                    {copiedMessage ? "Sent Text ✓" : "Copy Invite"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowQr((prev) => !prev)}
                                    disabled={rotating}
                                    className="members-secondary-btn"
                                    style={styles.copyCodeBtn}
                                    aria-expanded={showQr}
                                >
                                    {showQr ? "Hide QR" : "QR"}
                                </button>
                            </div>
                        </div>

                        {showQr && (
                            <ArtisticQrCode
                                value={activeJoinCode}
                                label={projectName}
                                size={172}
                                compact
                            />
                        )}
                    </div>
                )}

                {notice && <div role="status" style={styles.successBanner}>{notice}</div>}
                {error && <div role="alert" style={styles.error}>{error}</div>}

                {/* Filter input when 5+ members */}
                {!loading && members.length >= 5 && (
                    <div style={styles.searchWrap}>
                        <input
                            type="text"
                            value={searchQuery}
                            onFocus={() => setSearchFocused(true)}
                            onBlur={() => setSearchFocused(false)}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            placeholder="Filter members by name or role..."
                            aria-label="Filter project members"
                            style={{
                                ...styles.searchInput,
                                ...(searchFocused ? styles.searchInputFocused : {}),
                            }}
                        />
                    </div>
                )}

                {/* Member List */}
                <div style={styles.body}>
                    {loading ? (
                        <div style={styles.list} aria-busy="true">
                            {[0, 1, 2].map((idx) => (
                                <div key={idx} style={styles.skeletonRow}>
                                    <div style={styles.skeletonAvatar} />
                                    <div style={styles.skeletonLines}>
                                        <div style={{ ...styles.skeletonLine, width: "48%" }} />
                                        <div style={{ ...styles.skeletonLine, width: "34%", height: 10 }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : filteredMembers.length === 0 ? (
                        <div style={styles.emptyBox}>
                            <p style={styles.emptyText}>
                                {searchQuery.trim()
                                    ? "No members match that search."
                                    : "No members found."}
                            </p>
                        </div>
                    ) : (
                        <div style={styles.list}>
                            {filteredMembers.map((membership) => {
                                const member = membership.users;
                                const memberId = member?.id;
                                const name = member?.name || "Unnamed member";
                                const isCurrentUser = Boolean(memberId && memberId === currentUserId);
                                const isMaintainer = membership.role === "maintainer";
                                const joinedLabel = formatJoinedDate(membership.joined_at);
                                const activitySummary = formatActivitySummary(
                                    memberId ? activityMap.get(memberId) : null
                                );

                                const canPromote =
                                    canManageMembers && !isCurrentUser && !isMaintainer;
                                const canDemote =
                                    canManageMembers &&
                                    !isCurrentUser &&
                                    isMaintainer &&
                                    counts.maintainers > 1;
                                const canRemove =
                                    canManageMembers && !isCurrentUser && !isMaintainer;

                                const isPendingForRow = pendingAction?.userId === memberId;
                                const isRowBusy = busyUserId === memberId;

                                return (
                                    <div
                                        key={memberId || `${membership.role}-${membership.joined_at}`}
                                        style={styles.memberRow}
                                    >
                                        {member?.avatar_url ? (
                                            <img src={member.avatar_url} alt="" style={styles.avatar} />
                                        ) : (
                                            <div style={styles.avatarFallback}>
                                                {name[0]?.toUpperCase() || "?"}
                                            </div>
                                        )}

                                        <div style={styles.memberInfo}>
                                            <div style={styles.nameRow}>
                                                <strong style={styles.memberName}>{name}</strong>
                                                {isCurrentUser && (
                                                    <span style={styles.youBadge}>You</span>
                                                )}
                                            </div>
                                            <div style={styles.metaRow}>
                                                <span
                                                    style={{
                                                        ...styles.rolePill,
                                                        ...(isMaintainer
                                                            ? styles.roleMaintainer
                                                            : styles.roleContributor),
                                                    }}
                                                >
                                                    {!isMaintainer && (
                                                        <span style={styles.contributorDot} aria-hidden="true" />
                                                    )}
                                                    {isMaintainer ? "Maintainer" : "Contributor"}
                                                </span>
                                                {joinedLabel && (
                                                    <span style={styles.metaText}>
                                                        Joined {joinedLabel}
                                                    </span>
                                                )}
                                                {activitySummary && (
                                                    <span style={styles.activityPill}>
                                                        {activitySummary}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {(canPromote || canDemote || canRemove) && (
                                            <div style={styles.rowActions}>
                                                {isPendingForRow ? (
                                                    <div style={styles.inlineConfirmRow}>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleConfirmRowAction(membership)}
                                                            disabled={isRowBusy}
                                                            className={
                                                                pendingAction.action === "remove"
                                                                    ? "members-danger-solid"
                                                                    : "members-secondary-btn"
                                                            }
                                                            style={
                                                                pendingAction.action === "remove"
                                                                    ? styles.confirmDangerBtn
                                                                    : styles.confirmPrimaryBtn
                                                            }
                                                        >
                                                            {isRowBusy
                                                                ? "Saving..."
                                                                : pendingAction.action === "remove"
                                                                  ? "Confirm"
                                                                  : pendingAction.action === "promote"
                                                                    ? "Make Maintainer"
                                                                    : "Make Contributor"}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setPendingAction(null)}
                                                            disabled={isRowBusy}
                                                            className="members-secondary-btn"
                                                            style={styles.confirmCancelBtn}
                                                        >
                                                            Cancel
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div style={styles.rowButtonGroup}>
                                                        {canPromote && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setPendingAction({
                                                                        userId: memberId,
                                                                        action: "promote",
                                                                    })
                                                                }
                                                                disabled={busy}
                                                                className="members-secondary-btn"
                                                                style={styles.roleActionBtn}
                                                                title="Promote to co-maintainer"
                                                            >
                                                                Promote
                                                            </button>
                                                        )}
                                                        {canDemote && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setPendingAction({
                                                                        userId: memberId,
                                                                        action: "demote",
                                                                    })
                                                                }
                                                                disabled={busy}
                                                                className="members-secondary-btn"
                                                                style={styles.roleActionBtn}
                                                                title="Demote to contributor"
                                                            >
                                                                Demote
                                                            </button>
                                                        )}
                                                        {canRemove && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setPendingAction({
                                                                        userId: memberId,
                                                                        action: "remove",
                                                                    })
                                                                }
                                                                disabled={busy}
                                                                className="members-danger-outline"
                                                                style={styles.removeButton}
                                                            >
                                                                Remove
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Footer: Self-service Leave Project with last-maintainer guard */}
                {!loading && onLeftProject && (
                    <div style={styles.footer}>
                        {isSoleMaintainerWithOthers ? (
                            <span style={styles.footerGuardText}>
                                Promote a co-maintainer before leaving this project.
                            </span>
                        ) : confirmLeave ? (
                            <div style={styles.footerConfirmRow}>
                                <span style={styles.confirmPrompt}>
                                    Leave {projectName}?
                                </span>
                                <div style={styles.inlineConfirmRow}>
                                    <button
                                        type="button"
                                        onClick={handleLeaveProject}
                                        disabled={leaving}
                                        className="members-danger-solid"
                                        style={styles.confirmDangerBtn}
                                    >
                                        {leaving ? "Leaving..." : "Confirm Leave"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmLeave(false)}
                                        disabled={leaving}
                                        className="members-secondary-btn"
                                        style={styles.confirmCancelBtn}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setConfirmLeave(true)}
                                disabled={busy}
                                className="members-danger-outline"
                                style={styles.leaveFooterBtn}
                            >
                                Leave Project
                            </button>
                        )}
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
        zIndex: 1100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        animation: "membersModalFade 140ms ease-out",
        fontFamily: fonts.sans,
    },
    modal: {
        width: "100%",
        maxWidth: 536,
        maxHeight: "88vh",
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        padding: 24,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 16,
        boxShadow: shadows.modal,
        boxSizing: "border-box",
        animation: "membersModalPop 160ms cubic-bezier(0.16, 1, 0.3, 1)",
    },
    header: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 12,
        marginBottom: 16,
        flexShrink: 0,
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
        fontSize: 12.5,
    },
    closeButton: {
        width: 32,
        height: 32,
        borderRadius: 8,
        border: 0,
        background: "transparent",
        color: colors.textMuted,
        fontSize: 22,
        cursor: "pointer",
        lineHeight: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        transition: "background-color 120ms ease, color 120ms ease",
    },
    inviteStrip: {
        padding: 12,
        marginBottom: 14,
        borderRadius: 12,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        flexShrink: 0,
    },
    inviteTop: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        marginBottom: 8,
        flexWrap: "wrap",
    },
    inviteTitleGroup: {
        display: "flex",
        alignItems: "center",
        gap: 8,
    },
    inviteLabel: {
        fontSize: 11.5,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.05em",
        color: colors.textMuted,
    },
    lockPill: {
        fontSize: 11,
        fontWeight: 600,
        padding: "1px 7px",
        borderRadius: 999,
    },
    lockPillOpen: {
        backgroundColor: colors.successBg,
        border: `1px solid ${colors.successBorder}`,
        color: colors.success,
    },
    lockPillPaused: {
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
        color: colors.dangerText,
    },
    inviteTopControls: {
        display: "flex",
        alignItems: "center",
        gap: 6,
    },
    dotSep: {
        color: colors.textPlaceholder,
        fontSize: 12,
    },
    inlineLinkBtn: {
        border: "none",
        background: "transparent",
        padding: 0,
        fontSize: 12,
        fontWeight: 500,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        textDecoration: "underline",
        cursor: "pointer",
    },
    inviteCodeRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "8px 10px",
        borderRadius: 9,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        flexWrap: "wrap",
    },
    inviteCode: {
        fontFamily: fonts.mono,
        fontSize: 15,
        fontWeight: 700,
        letterSpacing: "0.14em",
        color: colors.textPrimary,
        userSelect: "all",
    },
    inviteCopyButtons: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
    },
    copyCodeBtn: {
        minHeight: 32,
        padding: "5px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        cursor: "pointer",
        flexShrink: 0,
        transition: "all 120ms ease",
    },
    copyCodeBtnSuccess: {
        color: colors.success,
        backgroundColor: colors.successBg,
        borderColor: colors.successBorder,
    },
    successBanner: {
        color: colors.success,
        backgroundColor: colors.successBg,
        border: `1px solid ${colors.successBorder}`,
        borderRadius: 10,
        padding: "9px 12px",
        marginBottom: 12,
        fontSize: 12.5,
        lineHeight: 1.4,
        flexShrink: 0,
    },
    error: {
        color: colors.dangerText,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 10,
        padding: "9px 12px",
        marginBottom: 12,
        fontSize: 12.5,
        lineHeight: 1.4,
        flexShrink: 0,
    },
    searchWrap: {
        marginBottom: 12,
        flexShrink: 0,
    },
    searchInput: {
        width: "100%",
        minHeight: 38,
        boxSizing: "border-box",
        padding: "8px 12px",
        fontSize: 13,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.border}`,
        borderRadius: 9,
        outline: "none",
        transition: "border-color 120ms ease, box-shadow 120ms ease",
    },
    searchInputFocused: {
        borderColor: colors.primary,
        boxShadow: `0 0 0 3px ${colors.primaryRing}`,
    },
    body: {
        overflowY: "auto",
        minHeight: 0,
        paddingRight: 2,
    },
    list: {
        display: "grid",
        gap: 8,
    },
    memberRow: {
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 12px",
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.borderSubtle}`,
        borderRadius: 11,
        flexWrap: "wrap",
    },
    avatar: {
        width: 40,
        height: 40,
        borderRadius: "50%",
        objectFit: "cover",
        border: `1px solid ${colors.border}`,
        flexShrink: 0,
    },
    avatarFallback: {
        width: 40,
        height: 40,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        fontSize: 14,
        fontWeight: 700,
        flexShrink: 0,
    },
    memberInfo: {
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: 140,
        flex: 1,
    },
    nameRow: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
    },
    memberName: {
        fontSize: 14,
        fontWeight: 600,
        color: colors.textPrimary,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    youBadge: {
        fontSize: 11,
        fontWeight: 600,
        padding: "1px 6px",
        borderRadius: 999,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        color: colors.textSecondary,
        flexShrink: 0,
    },
    metaRow: {
        display: "flex",
        alignItems: "center",
        gap: 7,
        flexWrap: "wrap",
    },
    rolePill: {
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        fontSize: 11.5,
        fontWeight: 600,
        padding: "2px 8px",
        borderRadius: 999,
    },
    roleMaintainer: {
        backgroundColor: colors.maintainerSoft,
        border: `1px solid ${colors.maintainerBorder}`,
        color: colors.maintainerTeal,
    },
    roleContributor: {
        backgroundColor: colors.contributorSoft,
        border: `1px solid ${colors.contributorBorder}`,
        color: colors.contributorDot,
    },
    contributorDot: {
        width: 6,
        height: 6,
        borderRadius: "50%",
        backgroundColor: colors.contributorDot,
    },
    metaText: {
        color: colors.textMuted,
        fontSize: 11.5,
    },
    activityPill: {
        fontSize: 11,
        color: colors.textSecondary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.borderSubtle}`,
        borderRadius: 999,
        padding: "1px 7px",
    },
    rowActions: {
        marginLeft: "auto",
        flexShrink: 0,
    },
    rowButtonGroup: {
        display: "flex",
        alignItems: "center",
        gap: 6,
    },
    roleActionBtn: {
        minHeight: 30,
        padding: "4px 9px",
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        backgroundColor: colors.bgSurface,
        color: colors.textSecondary,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    inlineConfirmRow: {
        display: "flex",
        alignItems: "center",
        gap: 6,
    },
    confirmPrompt: {
        fontSize: 12,
        color: colors.dangerText,
        fontWeight: 500,
    },
    removeButton: {
        minHeight: 30,
        padding: "4px 9px",
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 7,
        backgroundColor: colors.bgSurface,
        color: colors.danger,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    confirmPrimaryBtn: {
        minHeight: 30,
        padding: "4px 10px",
        border: `1px solid ${colors.primary}`,
        borderRadius: 7,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    confirmDangerBtn: {
        minHeight: 30,
        padding: "4px 10px",
        border: `1px solid ${colors.danger}`,
        borderRadius: 7,
        backgroundColor: colors.danger,
        color: "#FFFFFF",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    confirmCancelBtn: {
        minHeight: 30,
        padding: "4px 9px",
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        backgroundColor: colors.bgSurface,
        color: colors.textSecondary,
        fontSize: 12,
        fontWeight: 500,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    footer: {
        marginTop: 14,
        paddingTop: 12,
        borderTop: `1px solid ${colors.borderSubtle}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexShrink: 0,
    },
    footerGuardText: {
        fontSize: 12,
        color: colors.textMuted,
    },
    footerConfirmRow: {
        width: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
    },
    leaveFooterBtn: {
        minHeight: 34,
        padding: "6px 12px",
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 8,
        backgroundColor: colors.bgSurface,
        color: colors.danger,
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    skeletonRow: {
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 12px",
        borderRadius: 11,
        border: `1px solid ${colors.borderSubtle}`,
        animation: "membersPulse 1.4s ease-in-out infinite",
    },
    skeletonAvatar: {
        width: 40,
        height: 40,
        borderRadius: "50%",
        backgroundColor: colors.skeletonBase,
        flexShrink: 0,
    },
    skeletonLines: {
        flex: 1,
        display: "grid",
        gap: 7,
    },
    skeletonLine: {
        height: 12,
        borderRadius: 6,
        backgroundColor: colors.skeletonBase,
    },
    emptyBox: {
        padding: "28px 16px",
        textAlign: "center",
        borderRadius: 11,
        backgroundColor: colors.bgSubtle,
        border: `1px dashed ${colors.border}`,
    },
    emptyText: {
        margin: 0,
        color: colors.textMuted,
        fontSize: 13.5,
    },
};
