import CreateProjectModal from "../features/projects/CreateProjectModal";
import JoinMethodModal from "../features/projects/JoinMethodModal";
import JoinProjectModal from "../features/projects/JoinProjectModal";
import ProjectQrModal from "../features/projects/ProjectQrModal";
import QrScannerModal from "../features/projects/QrScannerModal";
import ProjectPage from "./project_page";
import EditProfileModal from "../features/auth/EditProfileModal";
import FeedTab from "../features/feed/FeedTab";
import FilesTab from "../features/files/FilesTab";
import ChatWindow from "../features/chat/ChatWindow";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getUserProjects, renameProject, deleteProject, leaveProject } from "../features/projects/projects";
import { supabase } from "../supabaseClient";
import { getUserProfile, searchUsers } from "../features/auth/users";
import SearchDetailsModal from "../features/search/SearchDetailsModal";
import { theme } from "../theme";

const { colors, fonts, shadows } = theme;

const SORT_OPTIONS = [
  { id: "updated", label: "Recently updated" },
  { id: "name", label: "Name (A–Z)" },
  { id: "members", label: "Most members" },
  { id: "oldest", label: "Oldest first" },
];

function formatRelativeTime(timestamp) {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "—";

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));

  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears}y ago`;
}

const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
const SHORTCUT_LABEL = IS_MAC ? "⌘K" : "Ctrl K";
const SIDEBAR_STORAGE_KEY = "rampup.sidebarOpen";

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function readSidebarPreference() {
  if (typeof window === "undefined") return true;
  if (window.innerWidth <= 900) return false;
  try {
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === "0") return false;
  } catch {
    // storage may be blocked; fall back to open
  }
  return true;
}

function StatCard({ label, value, hint, icon, accent, softBg }) {
  return (
    <div className="dashboard-stat-card" style={styles.statCard}>
      <div
        style={{
          ...styles.statIcon,
          color: accent,
          backgroundColor: softBg || colors.bgSubtle,
          borderColor: colors.borderSubtle,
        }}
      >
        {icon}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={styles.statLabel}>{label}</div>
        <div style={styles.statValue}>{value}</div>
        {hint && <div style={styles.statHint}>{hint}</div>}
      </div>
    </div>
  );
}

function SkeletonTable({ rows = 3 }) {
  return (
    <div style={styles.tableCard} aria-busy="true" aria-label="Loading projects">
      <div className="dashboard-table-header" style={styles.tableHeaderRow}>
        {["PROJECT", "ROLE", "JOIN CODE", "MEMBERS", "UPDATED", "ACTIONS"].map((label, i) => (
          <div key={label} style={{ ...styles.colHeader, textAlign: i === 5 ? "right" : "left" }}>
            {label}
          </div>
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="dashboard-skeleton-row"
          style={{ ...styles.tableRow, cursor: "default", ...(i === rows - 1 ? styles.tableRowLast : {}) }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="dashboard-skeleton" style={{ width: 34, height: 34, borderRadius: 8, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div className="dashboard-skeleton" style={{ width: "55%", height: 12 }} />
              <div className="dashboard-skeleton" style={{ width: "78%", height: 10, marginTop: 8 }} />
            </div>
          </div>
          <div className="dashboard-skeleton" style={{ width: 84, height: 22, borderRadius: 999 }} />
          <div className="dashboard-skeleton" style={{ width: 76, height: 24, borderRadius: 6 }} />
          <div className="dashboard-skeleton" style={{ width: 70, height: 12 }} />
          <div className="dashboard-skeleton" style={{ width: 48, height: 12 }} />
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <div className="dashboard-skeleton" style={{ width: 26, height: 26, borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState({ icon, title, description, actions, footnote, tone = "default" }) {
  return (
    <div className="dashboard-empty-card" style={styles.emptyState}>
      <div style={{ ...styles.emptyIconOuter, ...(tone === "error" ? styles.emptyIconOuterError : {}) }}>
        <div style={{ ...styles.emptyIcon, ...(tone === "error" ? styles.emptyIconError : {}) }}>
          {icon}
        </div>
      </div>
      <p style={styles.emptyText}>{title}</p>
      {description && <p style={styles.emptySubtext}>{description}</p>}
      {actions && <div className="dashboard-empty-actions" style={styles.emptyActions}>{actions}</div>}
      {footnote && <div className="dashboard-empty-footnote" style={styles.emptyFootnote}>{footnote}</div>}
    </div>
  );
}

function ConfirmDialog({ title, message, confirmLabel, busy, onConfirm, onCancel }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape" && !busy) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div style={styles.dialogOverlay} onMouseDown={busy ? undefined : onCancel} role="presentation">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dashboard-confirm-title"
        aria-describedby="dashboard-confirm-message"
        className="dashboard-dialog"
        style={styles.dialog}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={styles.dialogIcon} aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>
        <h3 id="dashboard-confirm-title" style={styles.dialogTitle}>{title}</h3>
        <p id="dashboard-confirm-message" style={styles.dialogMessage}>{message}</p>
        <div style={styles.dialogActions}>
          <button
            ref={cancelRef}
            type="button"
            className="dashboard-secondary-btn"
            onClick={onCancel}
            disabled={busy}
            style={styles.secondaryBtn}
          >
            Cancel
          </button>
          <button
            type="button"
            className="dashboard-danger-btn"
            onClick={onConfirm}
            disabled={busy}
            style={{ ...styles.dangerBtn, opacity: busy ? 0.7 : 1, cursor: busy ? "wait" : "pointer" }}
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ToastStack({ toasts, onDismiss }) {
  return (
    <div style={styles.toastStack} role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="dashboard-toast" style={styles.toast}>
          <span
            style={{
              ...styles.toastDot,
              backgroundColor: toast.tone === "error" ? colors.danger : colors.contributorDot,
            }}
            aria-hidden="true"
          />
          <span style={{ flex: 1, minWidth: 0 }}>{toast.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            style={styles.toastClose}
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

function MetallicLogo({ size = 22, color = colors.brandInk }) {
  return (
    <svg
      className="ramp-metallic-logo"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, display: "block" }}
      aria-hidden="true"
    >
      <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
      <path d="M4.5 5.5v13c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-13" />
      <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" />
    </svg>
  );
}

function MineralHeaderBanner() {
  const uid = useId().replace(/:/g, "");

  return (
    <svg
      viewBox="0 0 1440 72"
      preserveAspectRatio="xMidYMid slice"
      style={styles.scenicBannerSvg}
      aria-hidden="true"
    >
      <defs>
        {/* Deep Obsidian Charcoal Surface */}
        <linearGradient id={`mineralBase-${uid}`} x1="0" y1="0" x2="1440" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B1D21" />
          <stop offset="45%" stopColor="#1E2025" />
          <stop offset="100%" stopColor="#1A1C20" />
        </linearGradient>

        {/* Subtle basalt mineral sheen */}
        <radialGradient id={`mineralSheen-${uid}`} cx="0.65" cy="0.2" r="0.5">
          <stop offset="0%" stopColor="#353942" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#1D1F23" stopOpacity="0" />
        </radialGradient>

        {/* Subtle dark stone facets */}
        <linearGradient id={`stoneFacetA-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2B2F37" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#1F2227" stopOpacity="0.06" />
        </linearGradient>
      </defs>

      <rect width="1440" height="72" fill={`url(#mineralBase-${uid})`} />
      <rect width="1440" height="72" fill={`url(#mineralSheen-${uid})`} />
      <polygon points="0,72 210,16 390,72" fill={`url(#stoneFacetA-${uid})`} />
      <polygon points="940,72 1140,12 1340,72" fill={`url(#stoneFacetA-${uid})`} />
    </svg>
  );
}

function SidebarToggleIcon({ collapsed }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <line x1="9" y1="3" x2="9" y2="21" />
      {collapsed ? (
        <polyline points="13 9 16 12 13 15" />
      ) : (
        <polyline points="15 9 12 12 15 15" />
      )}
    </svg>
  );
}

export default function Dashboard({ session }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinChoiceModal, setShowJoinChoiceModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinInitialCode, setJoinInitialCode] = useState("");
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrModalProject, setQrModalProject] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState(null);

  // Left sidebar state
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPreference);

  // Confirm dialog + toast notifications (replace browser alert/confirm)
  const [confirmState, setConfirmState] = useState(null);
  const [toasts, setToasts] = useState([]);

  // Keyboard navigation inside the search dropdown
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const [activeNav, setActiveNav] = useState("projects");
  const [quickProjectId, setQuickProjectId] = useState(null);

  // Filter, sort, overview dropdown & 3-project fold state
  const [roleFilter, setRoleFilter] = useState("all");
  const [sortBy, setSortBy] = useState("updated");
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showOverview, setShowOverview] = useState(false);
  const [showAllProjects, setShowAllProjects] = useState(false);
  const sortRef = useRef(null);

  // Copy feedback for join codes
  const [copiedProjectId, setCopiedProjectId] = useState(null);

  // Three-dot row menu state
  const [openMenuId, setOpenMenuId] = useState(null);
  const menuRef = useRef(null);

  // Account dropdown menu state
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const accountMenuRef = useRef(null);

  // Rename inline state
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // Edit profile modal & search state
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [searchType, setSearchType] = useState("projects");
  const [searchQuery, setSearchQuery] = useState("");
  const [userResults, setUserResults] = useState([]);
  const [userSearchLoading, setUserSearchLoading] = useState(false);
  const [userSearchError, setUserSearchError] = useState("");
  const [selectedSearchResult, setSelectedSearchResult] = useState(null);
  const [selectedSearchResultType, setSelectedSearchResultType] = useState(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef(null);

  const userId = session?.user?.id;

  async function loadProjects() {
    if (!userId) return;

    setProjectsLoading(true);
    setProjectsError(null);

    const { data, error: fetchErr } = await getUserProjects(userId);

    if (fetchErr) {
      console.error("Failed to load projects:", fetchErr);
      setProjectsError(fetchErr.message);
      setProjects([]);
    } else {
      const list = data || [];
      setProjects(list);
      setQuickProjectId((prev) => {
        if (prev && list.some((item) => item.projects?.id === prev)) return prev;
        return list[0]?.projects?.id ?? null;
      });
    }

    setProjectsLoading(false);
  }

  async function loadProfile() {
    if (!userId) return;

    setLoading(true);
    setError(null);

    const { data, error: profileErr } = await getUserProfile(userId);

    if (profileErr || !data) {
      console.error("Error fetching public.users profile:", profileErr);
      setProfile(null);
      setError(profileErr?.message || "Account profile could not be verified.");
    } else {
      setProfile(data);
    }

    setLoading(false);
  }

  useEffect(() => {
    loadProfile();
  }, [userId]);

  useEffect(() => {
    if (profile?.is_active === true) {
      loadProjects();
    }
  }, [userId, profile?.is_active]);

  useEffect(() => {
    if (searchType !== "users" || !searchQuery.trim()) {
      setUserResults([]);
      setUserSearchError("");
      setUserSearchLoading(false);
      return undefined;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setUserSearchLoading(true);
      setUserSearchError("");
      const { data, error: requestError } = await searchUsers(searchQuery);
      if (!active) return;

      if (requestError) {
        console.error("Could not search users:", requestError);
        setUserResults([]);
        setUserSearchError(requestError.message || "Could not search users.");
      } else {
        setUserResults(data || []);
      }
      setUserSearchLoading(false);
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, searchType]);

  // Keyboard shortcuts: Cmd/Ctrl + K or '/' to focus search; Cmd/Ctrl + B to toggle sidebar
  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        setOpenMenuId(null);
        setShowSortMenu(false);
        setShowAccountMenu(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
        return;
      }
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isEditable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        document.activeElement?.isContentEditable;
      if (!isEditable && e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Close menus on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
      if (sortRef.current && !sortRef.current.contains(e.target)) {
        setShowSortMenu(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setShowAccountMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Remember the sidebar choice on desktop
  useEffect(() => {
    if (typeof window === "undefined" || window.innerWidth <= 900) return;
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarOpen ? "1" : "0");
    } catch {
      // storage may be blocked
    }
  }, [sidebarOpen]);

  function dismissToast(id) {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }

  function pushToast(message, tone = "success") {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => dismissToast(id), 3200);
  }

  function handleNavSelect(id) {
    setActiveNav(id);
    if (typeof window !== "undefined" && window.innerWidth <= 900) setSidebarOpen(false);
  }

  function openProject(projectId) {
    setSelectedProjectId(projectId);
    if (typeof window !== "undefined" && window.innerWidth <= 900) setSidebarOpen(false);
  }

  function clearFilters() {
    setRoleFilter("all");
    setSearchQuery("");
  }

  function handleSearchKeyNav(event) {
    const items = !searchQuery.trim()
      ? []
      : searchType === "users"
        ? userResults
        : searchedProjects;
    if (!items.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSearchActiveIndex((i) => (i + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSearchActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[Math.min(Math.max(0, searchActiveIndex), items.length - 1)];
      if (searchType === "users") {
        setSelectedSearchResult(item);
        setSelectedSearchResultType("user");
      } else {
        openProject(item.projects.id);
      }
      setSearchFocused(false);
      searchInputRef.current?.blur();
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  async function handleCopyCode(e, projectId, joinCode) {
    e.stopPropagation();
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopiedProjectId(projectId);
      pushToast(`Join code ${joinCode} copied to clipboard`);
      window.setTimeout(() => {
        setCopiedProjectId((current) => (current === projectId ? null : current));
      }, 1600);
    } catch (err) {
      console.error("Clipboard copy failed:", err);
      pushToast("Couldn't copy the code. Please copy it manually.", "error");
    }
  }

  async function handleRename(projectId, currentName) {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    if (trimmed === currentName) {
      setRenamingId(null);
      return;
    }
    setActionLoading(true);
    const { error: err } = await renameProject(projectId, trimmed);
    setActionLoading(false);
    if (err) {
      pushToast("Could not rename: " + (err.message || err), "error");
      return;
    }
    setRenamingId(null);
    pushToast(`Renamed to "${trimmed}"`);
    loadProjects();
  }

  function handleDelete(projectId, projectName) {
    setConfirmState({
      title: `Delete "${projectName}"?`,
      message: "This permanently deletes the project for every member. This cannot be undone.",
      confirmLabel: "Delete project",
      onConfirm: async () => {
        setActionLoading(true);
        const { error: err } = await deleteProject(projectId);
        setActionLoading(false);
        setConfirmState(null);
        if (err) {
          pushToast("Could not delete: " + (err.message || err), "error");
          return;
        }
        pushToast(`Deleted "${projectName}"`);
        loadProjects();
      },
    });
  }

  function handleLeave(projectId, projectName) {
    setConfirmState({
      title: `Leave "${projectName}"?`,
      message: "You'll lose access to its files, feed and chat. You can rejoin later with the join code.",
      confirmLabel: "Leave project",
      onConfirm: async () => {
        setActionLoading(true);
        const { error: err } = await leaveProject(projectId);
        setActionLoading(false);
        setConfirmState(null);
        if (err) {
          pushToast("Could not leave: " + (err.message || err), "error");
          return;
        }
        pushToast(`You left "${projectName}"`);
        loadProjects();
      },
    });
  }

  const name =
    profile?.name ||
    session?.user?.user_metadata?.name ||
    session?.user?.email?.split("@")[0] ||
    "User";

  const avatarUrl = profile?.avatar_url || null;
  const isDeactivated = profile?.is_active === false;
  const isActive = !error && profile?.is_active === true;
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const searchedProjects = useMemo(() => {
    if (!normalizedSearch) return projects;
    return projects.filter(({ role, projects: project }) => {
      const matchName = project?.name?.toLowerCase().includes(normalizedSearch);
      const matchDesc = project?.description?.toLowerCase().includes(normalizedSearch);
      const matchCode =
        role === "maintainer" &&
        project?.join_code?.toLowerCase().includes(normalizedSearch);
      return matchName || matchDesc || matchCode;
    });
  }, [projects, normalizedSearch]);

  const counts = useMemo(() => {
    let maintainer = 0;
    let contributor = 0;
    for (const item of projects) {
      if (item.role === "maintainer") maintainer += 1;
      else contributor += 1;
    }
    return {
      all: projects.length,
      maintainer,
      contributor,
    };
  }, [projects]);

  const displayedProjects = useMemo(() => {
    const base = searchType === "projects" ? searchedProjects : projects;
    const filtered =
      roleFilter === "all"
        ? base
        : base.filter((item) => item.role === roleFilter);

    return [...filtered].sort((a, b) => {
      if (sortBy === "name") {
        return (a.projects?.name || "").localeCompare(b.projects?.name || "");
      }
      if (sortBy === "members") {
        return (b.memberCount || 1) - (a.memberCount || 1);
      }
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      if (sortBy === "oldest") {
        return timeA - timeB;
      }
      return timeB - timeA;
    });
  }, [projects, searchedProjects, searchType, roleFilter, sortBy]);

  const activeQuickMembership = useMemo(() => {
    if (!projects.length) return null;
    return (
      projects.find((item) => item.projects?.id === quickProjectId) || projects[0]
    );
  }, [projects, quickProjectId]);

  const overview = useMemo(() => {
    let members = 0;
    let latest = null;
    let latestName = "";
    for (const item of projects) {
      members += item.memberCount || 1;
      if (item.updatedAt && (!latest || new Date(item.updatedAt) > new Date(latest))) {
        latest = item.updatedAt;
        latestName = item.projects?.name || "";
      }
    }
    return { members, latest, latestName };
  }, [projects]);

  const hasActiveFilters =
    roleFilter !== "all" || (searchType === "projects" && normalizedSearch.length > 0);

  const activeSortLabel =
    SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label || "Recently updated";

  if (loading) {
    return (
      <div style={styles.container}>
        <div style={styles.stateCenter}>
          <div style={styles.spinner} />
          <p style={styles.stateText}>Loading profile from database...</p>
        </div>
      </div>
    );
  }

  if (isDeactivated) {
    return (
      <div style={styles.container}>
        <div style={styles.stateCenter}>
          <div style={styles.deactivatedCard}>
            <h2 style={{ ...styles.pageTitle, fontSize: "20px", color: colors.danger }}>
              Account Deactivated
            </h2>
            <p style={{ ...styles.pageSubtitle, marginTop: "8px" }}>
              Your account has been deactivated in the system. Please contact a maintainer.
            </p>
            <button onClick={handleSignOut} style={{ ...styles.secondaryBtn, marginTop: "16px" }}>
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isActive) {
    return (
      <div style={styles.container}>
        <div style={styles.stateCenter}>
          <div style={styles.deactivatedCard} role="alert">
            <h2 style={{ ...styles.pageTitle, fontSize: "20px", color: colors.danger }}>
              Unable to Verify Account
            </h2>
            <p style={{ ...styles.pageSubtitle, marginTop: "8px" }}>
              We could not confirm your account status ({error || "profile unavailable"}). Please try again or sign out.
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: "10px", marginTop: "16px" }}>
              <button onClick={loadProfile} style={styles.primaryBtn}>
                Try Again
              </button>
              <button onClick={handleSignOut} style={styles.secondaryBtn}>
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (selectedProjectId) {
    return (
      <ProjectPage
        projectId={selectedProjectId}
        session={session}
        onBack={() => {
          setSelectedProjectId(null);
          loadProjects();
        }}
      />
    );
  }

  const mainNavItems = [
    {
      id: "projects",
      label: "All Projects",
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
        </svg>
      ),
    },
    {
      id: "files",
      label: "Files & Folders",
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7l-2-2H5a2 2 0 0 0-2 2Z" />
          <line x1="3" y1="11" x2="21" y2="11" />
        </svg>
      ),
    },
    {
      id: "chat",
      label: "Live Chat",
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      ),
    },
    {
      id: "feed",
      label: "Feed",
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      ),
    },
  ];

  return (
    <div className="dashboard-shell" style={styles.appShell}>
      <style>{`
        .ramp-metallic-logo {
          transition: transform 0.18s ease, opacity 0.18s ease;
        }

        .ramp-brand-lockup:hover .ramp-metallic-logo {
          transform: translateY(-0.5px);
          opacity: 0.8;
        }

        .sidebar-nav-btn {
          transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
        }

        .sidebar-nav-btn:hover {
          background-color: ${colors.sidebarHoverBg} !important;
          color: ${colors.sidebarTextPrimary} !important;
        }

        .sidebar-nav-btn-active:hover {
          background-color: ${colors.sidebarActiveBg} !important;
        }

        .sidebar-toggle-btn {
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }

        .sidebar-toggle-btn:hover {
          background-color: ${colors.bgHover} !important;
          border-color: ${colors.borderStrong} !important;
          color: ${colors.textPrimary} !important;
        }

        .header-toggle-btn {
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }

        .header-toggle-btn:hover {
          background-color: ${colors.headerSurfaceHover} !important;
          border-color: ${colors.headerBorderStrong} !important;
          color: ${colors.headerText} !important;
        }

        .dashboard-search-box input::placeholder {
          color: ${colors.headerMuted};
        }

        .dashboard-search-box:hover {
          border-color: ${colors.headerBorderStrong} !important;
        }

        .dashboard-search-box:focus-within {
          background-color: ${colors.headerSurfaceHover} !important;
          border-color: ${colors.headerBorderStrong} !important;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28), 0 0 0 2px rgba(242, 243, 245, 0.14) !important;
        }

        .dashboard-primary-btn {
          transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease, box-shadow 0.15s ease;
        }

        .dashboard-primary-btn:hover {
          background-color: ${colors.primaryHover} !important;
          border-color: ${colors.primaryHover} !important;
          transform: translateY(-0.5px);
        }

        .dashboard-primary-btn:active {
          transform: translateY(0);
        }

        .dashboard-secondary-btn {
          transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.12s ease;
        }

        .dashboard-secondary-btn:hover {
          background-color: ${colors.bgHover} !important;
          border-color: ${colors.primaryHover} !important;
          color: ${colors.primaryHover} !important;
        }

        .dashboard-sort-btn {
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }

        .dashboard-sort-btn:hover {
          background-color: ${colors.bgSurface} !important;
          border-color: ${colors.borderStrong} !important;
          color: ${colors.textPrimary} !important;
        }

        .dashboard-expand-projects-btn {
          transition: background-color 0.14s ease, color 0.14s ease;
        }

        .dashboard-expand-projects-btn:hover {
          background-color: ${colors.bgHover} !important;
          color: ${colors.brandInk} !important;
        }

        .dashboard-filter-tab {
          transition: color 0.14s ease, border-color 0.14s ease;
        }

        .dashboard-filter-tab:hover {
          color: ${colors.textPrimary} !important;
        }

        .project-table-row {
          transition: background-color 0.14s ease;
        }

        .project-table-row:hover {
          background-color: ${colors.bgSubtle} !important;
        }

        .project-table-row .row-open-cta {
          opacity: 0;
          transform: translateX(-3px);
          transition: opacity 0.14s ease, transform 0.14s ease;
        }

        .project-table-row:hover .row-open-cta,
        .project-table-row:focus-within .row-open-cta {
          opacity: 1;
          transform: translateX(0);
        }

        .project-table-row .row-qr-popout {
          opacity: 0;
          transform: translateX(-6px) scale(0.92);
          pointer-events: none;
          transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
        }

        .project-table-row:hover .row-qr-popout,
        .project-table-row:focus-within .row-qr-popout {
          opacity: 1;
          transform: translateX(0) scale(1);
          pointer-events: auto;
        }

        .row-qr-popout:hover {
          background-color: ${colors.primary} !important;
          border-color: ${colors.primary} !important;
          color: #FFFFFF !important;
          box-shadow: 0 2px 8px rgba(20, 21, 24, 0.18);
        }

        .dashboard-dot-btn:hover {
          background-color: ${colors.primarySoft} !important;
          color: ${colors.primary} !important;
        }

        .dashboard-menu-item:hover {
          background-color: ${colors.bgHover} !important;
        }

        .dashboard-menu-danger:hover {
          background-color: ${colors.dangerHoverBg} !important;
        }

        .dashboard-code-pill:hover {
          border-color: ${colors.borderStrong} !important;
          background-color: ${colors.primarySoft} !important;
        }

        .dashboard-quick-pill {
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }

        .dashboard-quick-pill:hover {
          border-color: ${colors.borderStrong} !important;
          color: ${colors.textPrimary} !important;
        }

        @keyframes dashboardShimmer {
          0% { background-position: -320px 0; }
          100% { background-position: 320px 0; }
        }

        @keyframes dashboardPop {
          from { opacity: 0; transform: translateY(6px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes dashboardFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .dashboard-skeleton {
          border-radius: 5px;
          background: linear-gradient(
            90deg,
            ${colors.skeletonBase} 0%,
            ${colors.skeletonHighlight} 40%,
            ${colors.skeletonBase} 80%
          );
          background-size: 640px 100%;
          animation: dashboardShimmer 1.3s linear infinite;
        }

        .dashboard-toast {
          animation: dashboardPop 0.2s ease-out;
        }

        .dashboard-dialog {
          animation: dashboardPop 0.18s ease-out;
        }

        .dashboard-main > * {
          animation: dashboardFade 0.22s ease-out;
        }

        .dashboard-stat-card {
          transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
        }

        .dashboard-stat-card:hover {
          border-color: ${colors.borderStrong} !important;
          box-shadow: ${shadows.cardHover} !important;
          transform: translateY(-1px);
        }

        .dashboard-danger-btn:hover:not(:disabled) {
          background-color: ${colors.dangerHover} !important;
        }

        .dashboard-menu-item[data-active="true"] {
          background-color: ${colors.bgHover} !important;
        }

        .project-table-row:focus-visible {
          outline: none;
          background-color: ${colors.bgSubtle} !important;
          box-shadow: inset 3px 0 0 ${colors.primary};
        }

        .dashboard-shell button:focus-visible,
        .dashboard-shell a:focus-visible {
          outline: 2px solid ${colors.maintainerTeal};
          outline-offset: 2px;
        }

        .dashboard-account-pill {
          transition: background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
        }

        .dashboard-account-pill:hover {
          background-color: ${colors.headerSurfaceHover} !important;
          border-color: ${colors.headerBorderStrong} !important;
        }

        .sidebar-signout-btn {
          transition: background-color 0.14s ease, color 0.14s ease;
        }

        .sidebar-signout-btn:hover {
          background-color: rgba(20, 21, 24, 0.08) !important;
          color: ${colors.brandInk} !important;
        }

        .dashboard-sidebar {
          transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease, visibility 0.22s ease;
        }

        .dashboard-header-search {
          transition: margin-left 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }

        .dashboard-collapsed-capsule {
          transition: opacity 0.16s ease, transform 0.18s ease;
        }

        .dashboard-mobile-backdrop {
          display: none;
        }

        @media (max-width: 1100px) {
          .dashboard-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }

        @media (max-width: 900px) {
          .dashboard-sidebar {
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            bottom: 0 !important;
            width: min(276px, 82vw) !important;
            height: auto !important;
            min-height: 100% !important;
            max-height: none !important;
            z-index: 200;
            border-top-right-radius: 18px;
            border-bottom-right-radius: 18px;
            box-shadow: 0 20px 52px rgba(17, 18, 22, 0.28);
          }

          .dashboard-mobile-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background-color: rgba(17, 18, 22, 0.34);
            z-index: 190;
          }

          .dashboard-header-inner {
            padding: 0 16px !important;
            gap: 10px !important;
          }

          .dashboard-collapsed-capsule {
            position: static !important;
            transform: none !important;
            opacity: 1 !important;
            pointer-events: auto !important;
          }

          .dashboard-header-search {
            flex: 1 1 auto !important;
            width: auto !important;
            max-width: none !important;
            min-width: 0 !important;
            margin-left: 0 !important;
          }

          .dashboard-main {
            padding: 26px 16px 48px !important;
          }

          .dashboard-hero {
            flex-direction: column;
            align-items: flex-start !important;
            gap: 16px !important;
          }
        }

        @media (max-width: 768px) {
          .dashboard-table-header {
            display: none !important;
          }

          .project-table-row,
          .dashboard-skeleton-row {
            display: flex !important;
            flex-wrap: wrap !important;
            align-items: center !important;
            gap: 10px 12px !important;
            padding: 15px 16px !important;
          }

          .project-table-row .cell-project {
            order: 1;
            flex: 1 1 calc(100% - 48px);
            min-width: 0;
          }

          .project-table-row .cell-actions {
            order: 2;
            flex: 0 0 auto;
            margin-left: auto;
            align-self: flex-start;
          }

          .project-table-row .row-open-cta {
            display: none !important;
          }

          .project-table-row .row-qr-popout {
            opacity: 1 !important;
            transform: none !important;
            pointer-events: auto !important;
          }

          .project-table-row .cell-role {
            order: 3;
            flex: 0 0 auto;
          }

          .project-table-row .cell-code {
            order: 4;
            flex: 0 0 auto;
          }

          .project-table-row .cell-code-empty {
            display: none !important;
          }

          .project-table-row .cell-members {
            order: 5;
            flex: 0 0 auto;
            font-size: 12.5px !important;
            color: ${colors.textMuted} !important;
          }

          .project-table-row .cell-updated {
            order: 6;
            margin-left: auto;
            font-size: 12px !important;
          }
        }

        @media (max-width: 640px) {
          .dashboard-brand-wordmark-compact {
            display: none !important;
          }

          .dashboard-collapsed-capsule {
            padding: 4px 6px !important;
            gap: 6px !important;
          }

          .dashboard-search-kbd {
            display: none !important;
          }

          .dashboard-account-name,
          .dashboard-account-chevron {
            display: none !important;
          }

          .dashboard-account-pill {
            padding: 3px !important;
          }

          .dashboard-filter-bar {
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 10px !important;
            border-bottom: none !important;
          }

          .dashboard-tabs-row {
            width: 100%;
            overflow-x: auto;
            overflow-y: hidden;
            -webkit-overflow-scrolling: touch;
            gap: 16px !important;
            border-bottom: 1px solid ${colors.border};
            scrollbar-width: none;
          }

          .dashboard-tabs-row::-webkit-scrollbar {
            display: none;
          }

          .dashboard-sort-wrap {
            display: flex;
            justify-content: flex-end;
          }

          .dashboard-hero-actions {
            width: 100%;
          }

          .dashboard-hero-actions > button {
            flex: 1 1 0;
            justify-content: center;
          }

          .dashboard-empty-card {
            padding: 36px 20px !important;
          }

          .dashboard-empty-actions {
            width: 100%;
          }

          .dashboard-empty-actions > button {
            flex: 1 1 130px;
            justify-content: center;
          }

          .dashboard-empty-footnote {
            display: none !important;
          }
        }

        @media (max-width: 520px) {
          .dashboard-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 10px !important;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .dashboard-skeleton,
          .dashboard-toast,
          .dashboard-dialog,
          .dashboard-main > * {
            animation: none !important;
          }

          .dashboard-sidebar,
          .dashboard-header-search,
          .dashboard-collapsed-capsule {
            transition: none !important;
          }
        }
      `}</style>

      {sidebarOpen && (
        <div
          className="dashboard-mobile-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Frosted-Glass Overlay Collapsible Left Sidebar */}
      <aside
        className="dashboard-sidebar"
        style={{
          ...styles.sidebar,
          ...(sidebarOpen ? styles.sidebarOpen : styles.sidebarClosed),
        }}
        aria-label="Primary navigation"
        aria-hidden={!sidebarOpen}
      >
          {/* Top Brand Header + Top Sidebar Toggle */}
          <div style={styles.sidebarHeader}>
            <button
              type="button"
              className="ramp-brand-lockup"
              onClick={() => handleNavSelect("projects")}
              style={styles.brandButton}
            >
              <MetallicLogo size={21} color={colors.brandInk} />
              <span style={styles.brandWordmark}>ramp-up</span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="currentColor"
                style={{ color: colors.textSecondary, marginLeft: "-2px" }}
                aria-hidden="true"
              >
                <path d="M7 10l5 5 5-5z" />
              </svg>
            </button>

            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={() => setSidebarOpen(false)}
              style={styles.sidebarToggleBtn}
              title="Collapse sidebar (Ctrl+B)"
              aria-label="Collapse sidebar"
            >
              <SidebarToggleIcon collapsed={false} />
            </button>
          </div>

          {/* Scrollable Middle Navigation */}
          <div style={styles.sidebarBody}>
            {/* WORKSPACE Section */}
            <div style={styles.sidebarSection}>
              <div style={styles.sidebarSectionLabel}>WORKSPACE</div>
              <nav style={styles.sidebarNavList}>
                <button
                  type="button"
                  className={`sidebar-nav-btn ${activeNav === "call" ? "sidebar-nav-btn-active" : ""}`}
                  onClick={() => handleNavSelect("call")}
                  aria-current={activeNav === "call" ? "page" : undefined}
                  style={{
                    ...styles.sidebarNavItem,
                    ...(activeNav === "call" ? styles.sidebarNavItemActive : {}),
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      color: activeNav === "call" ? colors.brandInk : colors.sidebarIcon,
                    }}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="23 7 16 12 23 17 23 7" />
                      <rect x="1" y="5" width="15" height="14" rx="2.5" ry="2.5" />
                    </svg>
                  </span>
                  <span style={{ flex: 1, textAlign: "left" }}>Voice / Video</span>
                  <span style={styles.jitsiBadge}>Jitsi</span>
                </button>

                <button
                  type="button"
                  className="sidebar-nav-btn"
                  onClick={() => {
                    setShowEditProfile(true);
                    if (typeof window !== "undefined" && window.innerWidth <= 900) setSidebarOpen(false);
                  }}
                  style={styles.sidebarNavItem}
                >
                  <span style={{ display: "inline-flex", color: colors.sidebarIcon }}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </span>
                  <span>Settings</span>
                </button>
              </nav>
            </div>

            {/* DEVELOP & CODE Section */}
            <div style={{ ...styles.sidebarSection, marginTop: "22px" }}>
              <div style={styles.sidebarSectionLabel}>DEVELOP & CODE</div>
              <nav style={styles.sidebarNavList}>
                {mainNavItems.map((item) => {
                  const isItemActive = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`sidebar-nav-btn ${isItemActive ? "sidebar-nav-btn-active" : ""}`}
                      onClick={() => handleNavSelect(item.id)}
                      aria-current={isItemActive ? "page" : undefined}
                      style={{
                        ...styles.sidebarNavItem,
                        ...(isItemActive ? styles.sidebarNavItemActive : {}),
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          color: isItemActive ? colors.brandInk : colors.sidebarIcon,
                        }}
                      >
                        {item.icon}
                      </span>
                      <span style={{ flex: 1, textAlign: "left" }}>{item.label}</span>
                      {item.id === "projects" && (
                        <span
                          style={{
                            ...styles.sidebarCountPill,
                            ...(isItemActive ? styles.sidebarCountPillActive : {}),
                          }}
                        >
                          {projects.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* YOUR PROJECTS Section */}
            <div style={{ ...styles.sidebarSection, marginTop: "22px" }}>
              <div style={styles.sidebarSectionLabel}>YOUR PROJECTS</div>
              {projectsLoading ? (
                <div style={styles.sidebarMutedNote}>Loading projects...</div>
              ) : projects.length === 0 ? (
                <div style={styles.sidebarMutedNote}>No projects joined yet</div>
              ) : (
                <div style={styles.sidebarNavList}>
                  {projects.map((membership) => {
                    const proj = membership.projects;
                    const isMaintainer = membership.role === "maintainer";
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        className="sidebar-nav-btn"
                        onClick={() => openProject(proj.id)}
                        style={styles.sidebarClassItem}
                        title={`Open ${proj.name}`}
                      >
                        <span style={styles.classIconWrap} aria-hidden="true">
                          {isMaintainer ? (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="4" y="3" width="16" height="18" rx="2.5" />
                              <line x1="4" y1="16" x2="20" y2="16" />
                            </svg>
                          ) : (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="3" y="3" width="18" height="18" rx="3" />
                              <line x1="9" y1="8" x2="9" y2="16" />
                              <line x1="15" y1="8" x2="15" y2="16" />
                              <line x1="7.5" y1="10.5" x2="16.5" y2="10.5" />
                              <line x1="7.5" y1="13.5" x2="16.5" y2="13.5" />
                            </svg>
                          )}
                        </span>
                        <span style={styles.sidebarClassName}>{proj.name}</span>
                        {isMaintainer && (
                          <span
                            style={styles.sidebarClassDot}
                            title="Maintainer"
                            aria-label="Maintainer"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Bottom User Profile & Sign Out Footer */}
          <div style={styles.sidebarFooter}>
            <button
              type="button"
              onClick={() => {
                setShowEditProfile(true);
                if (typeof window !== "undefined" && window.innerWidth <= 900) setSidebarOpen(false);
              }}
              style={styles.sidebarUserBtn}
              title="Edit Profile"
            >
              <div style={styles.sidebarUserAvatar}>
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name} style={styles.avatarImg} />
                ) : (
                  <span>{name[0]?.toUpperCase() || "?"}</span>
                )}
              </div>
              <div style={styles.sidebarUserInfo}>
                <div style={styles.sidebarUserName}>{name}</div>
                <div style={styles.sidebarUserRole}>
                  {counts.maintainer > 0 ? "Workspace Owner" : "Workspace Member"}
                </div>
              </div>
            </button>

            <button
              type="button"
              className="sidebar-signout-btn"
              onClick={handleSignOut}
              style={styles.sidebarSignOutBtn}
              title="Sign Out"
              aria-label="Sign Out"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </aside>

      {/* Right Workspace Column */}
      <div style={styles.workspaceColumn}>
        {/* Deep Obsidian Top Header Bar */}
        <header style={styles.headerBannerWrap}>
          <MineralHeaderBanner />

          <div className="dashboard-header-inner" style={styles.headerInner}>
            <div style={styles.headerLeft}>
              {/* Collapsed top-left Toggle + Brand Capsule */}
              <div
                className="dashboard-collapsed-capsule"
                style={{
                  ...styles.collapsedBrandCapsule,
                  ...(sidebarOpen ? styles.collapsedBrandCapsuleHidden : {}),
                }}
                aria-hidden={sidebarOpen}
              >
                <button
                  type="button"
                  className="header-toggle-btn"
                  onClick={() => setSidebarOpen(true)}
                  tabIndex={sidebarOpen ? -1 : 0}
                  style={styles.headerToggleBtn}
                  title="Expand sidebar (Ctrl+B)"
                  aria-label="Expand sidebar"
                >
                  <SidebarToggleIcon collapsed />
                </button>
                <button
                  type="button"
                  className="ramp-brand-lockup"
                  onClick={() => setActiveNav("projects")}
                  tabIndex={sidebarOpen ? -1 : 0}
                  style={styles.brandButton}
                  aria-label="Go to Projects"
                >
                  <MetallicLogo size={20} color={colors.headerText} />
                  <span
                    className="dashboard-brand-wordmark-compact"
                    style={styles.headerBrandWordmark}
                  >
                    ramp-up
                  </span>
                </button>
              </div>

              <div
                className="dashboard-header-search"
                style={{
                  ...styles.headerSearch,
                  marginLeft: sidebarOpen ? "252px" : "162px",
                }}
              >
                <div className="dashboard-search-box" style={styles.searchBar}>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={colors.headerMuted}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>

                  <input
                    ref={searchInputRef}
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
                    onChange={(event) => {
                      setSearchQuery(event.target.value);
                      setSearchActiveIndex(0);
                    }}
                    role="combobox"
                    aria-expanded={searchFocused}
                    aria-autocomplete="list"
                    onKeyDown={(event) => {
                      handleSearchKeyNav(event);
                      if (event.key === "Escape") {
                        setSearchFocused(false);
                        searchInputRef.current?.blur();
                      }
                    }}
                    placeholder={
                      searchType === "projects" ? "Search projects..." : "Search users..."
                    }
                    style={styles.searchInput}
                    aria-label={`Search ${searchType}`}
                  />

                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      style={styles.clearSearch}
                      aria-label="Clear search"
                    >
                      ×
                    </button>
                  ) : (
                    <kbd className="dashboard-search-kbd" style={styles.kbd} aria-hidden="true">
                      {SHORTCUT_LABEL}
                    </kbd>
                  )}
                </div>

                {searchFocused && (
                  <div
                    style={styles.searchDropdown}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <div style={styles.searchScopeBar}>
                      <button
                        type="button"
                        onClick={() => setSearchType("projects")}
                        style={{
                          ...styles.searchScopeBtn,
                          ...(searchType === "projects" ? styles.searchScopeBtnActive : {}),
                        }}
                      >
                        Projects
                      </button>
                      <button
                        type="button"
                        onClick={() => setSearchType("users")}
                        style={{
                          ...styles.searchScopeBtn,
                          ...(searchType === "users" ? styles.searchScopeBtnActive : {}),
                        }}
                      >
                        Users
                      </button>
                    </div>

                    {!searchQuery.trim() ? (
                      <p style={styles.searchStatus}>
                        {searchType === "projects"
                          ? "Type to filter and jump to your projects..."
                          : "Type a name to search platform users..."}
                      </p>
                    ) : searchType === "users" ? (
                      userSearchLoading ? (
                        <p style={styles.searchStatus}>Searching users...</p>
                      ) : userSearchError ? (
                        <p style={styles.searchError}>{userSearchError}</p>
                      ) : userResults.length === 0 ? (
                        <p style={styles.searchStatus}>No users found.</p>
                      ) : (
                        userResults.map((user, idx) => (
                          <button
                            type="button"
                            key={user.id}
                            data-active={idx === searchActiveIndex ? "true" : undefined}
                            onMouseEnter={() => setSearchActiveIndex(idx)}
                            className="dashboard-menu-item"
                            style={styles.dropdownResult}
                            onClick={() => {
                              setSelectedSearchResult(user);
                              setSelectedSearchResultType("user");
                              setSearchFocused(false);
                            }}
                          >
                            {user.avatar_url ? (
                              <img src={user.avatar_url} alt="" style={styles.searchAvatar} />
                            ) : (
                              <div style={styles.searchAvatarFallback}>
                                {user.name?.[0]?.toUpperCase() || "?"}
                              </div>
                            )}
                            <span>
                              <strong style={{ fontSize: "13.5px", color: colors.textPrimary }}>
                                {user.name || "Unnamed user"}
                              </strong>
                              <small style={styles.resultType}>User</small>
                            </span>
                          </button>
                        ))
                      )
                    ) : searchedProjects.length === 0 ? (
                      <p style={styles.searchStatus}>No matching projects.</p>
                    ) : (
                      searchedProjects.map(({ projects: project, role }, idx) => (
                        <button
                          type="button"
                          key={project.id}
                          data-active={idx === searchActiveIndex ? "true" : undefined}
                          onMouseEnter={() => setSearchActiveIndex(idx)}
                          className="dashboard-menu-item"
                          style={styles.dropdownResult}
                          onClick={() => {
                            setSelectedProjectId(project.id);
                            setSearchFocused(false);
                          }}
                        >
                          <div style={styles.projectAvatar}>
                            {project.name?.[0]?.toUpperCase() || "P"}
                          </div>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ fontSize: "13.5px", color: colors.textPrimary, display: "block" }}>
                              {project.name}
                            </strong>
                            <small style={styles.resultType}>
                              {role === "maintainer" ? "Maintainer" : "Contributor"}
                            </small>
                          </span>
                          <span style={{ fontSize: "12px", color: colors.primary, fontWeight: 600 }}>
                            Open →
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Dark Obsidian Top-Right User Account Menu */}
            <div ref={accountMenuRef} style={{ position: "relative", flexShrink: 0 }}>
              <button
                type="button"
                className="dashboard-account-pill"
                onClick={() => setShowAccountMenu((prev) => !prev)}
                style={styles.accountBtn}
                title="Account menu"
                aria-label="Account menu"
              >
                <div style={styles.avatarCircle}>
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={name} style={styles.avatarImg} />
                  ) : (
                    <div style={styles.avatarInitial}>{name[0]?.toUpperCase() || "?"}</div>
                  )}
                </div>
                <span className="dashboard-account-name" style={styles.accountName}>{name}</span>
                <svg
                  className="dashboard-account-chevron"
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={colors.headerMuted}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {showAccountMenu && (
                <div style={styles.accountDropdown}>
                  <div style={styles.accountDropdownHeader}>
                    <div style={{ fontWeight: 600, fontSize: "13px", color: colors.textPrimary }}>{name}</div>
                    {session?.user?.email && (
                      <div style={{ fontSize: "11.5px", color: colors.textMuted, marginTop: "2px", wordBreak: "break-all" }}>
                        {session.user.email}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="dashboard-menu-item"
                    style={styles.dropdownItem}
                    onClick={() => {
                      setShowAccountMenu(false);
                      setShowEditProfile(true);
                    }}
                  >
                    Edit Profile
                  </button>
                  <button
                    type="button"
                    className="dashboard-menu-danger"
                    style={{ ...styles.dropdownItem, ...styles.dropdownDanger }}
                    onClick={() => {
                      setShowAccountMenu(false);
                      handleSignOut();
                    }}
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="dashboard-main" style={styles.main}>
          {error && (
            <div style={styles.errorBanner}>
              <strong>Notice:</strong> Could not load profile from <code>public.users</code> ({error}).
              Displaying cached session metadata.
            </div>
          )}

          {activeNav === "projects" ? (
            <>
              {/* Page Hero Header */}
              <div className="dashboard-hero" style={styles.heroRow}>
                <div style={{ minWidth: 0 }}>
                  <div style={styles.eyebrow}>
                    {getGreeting()}, {name.split(" ")[0]}
                  </div>
                  <div style={styles.titleRow}>
                    <h1 style={styles.pageTitle}>Projects</h1>
                    <span style={styles.titleCountBadge} aria-label={`${projects.length} total projects`}>
                      {projects.length}
                    </span>
                  </div>
                  <p style={styles.pageSubtitle}>
                    Create a project to share code, or join one with a maintainer code.
                  </p>
                </div>

                <div className="dashboard-hero-actions" style={styles.heroActions}>
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    onClick={() => setShowJoinChoiceModal(true)}
                    style={styles.secondaryBtn}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                      <polyline points="10 17 15 12 10 7" />
                      <line x1="15" y1="12" x2="3" y2="12" />
                    </svg>
                    <span>Join Project</span>
                  </button>
                  <button
                    type="button"
                    className="dashboard-primary-btn"
                    onClick={() => setShowCreateModal(true)}
                    style={styles.primaryBtn}
                  >
                    <span style={{ fontSize: "16px", lineHeight: 1, fontWeight: 400 }}>+</span>
                    <span>Create Project</span>
                  </button>
                </div>
              </div>

              {/* Filter Tabs, Overview Dropdown & Sort Bar */}
              <div className="dashboard-filter-bar" style={styles.filterBar}>
                <div className="dashboard-tabs-row" style={styles.tabsRow} role="tablist" aria-label="Filter projects by role">
                  {[
                    { id: "all", label: "All", count: counts.all },
                    { id: "maintainer", label: "Maintainer", count: counts.maintainer },
                    { id: "contributor", label: "Contributor", count: counts.contributor },
                  ].map((tab) => {
                    const active = roleFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className="dashboard-filter-tab"
                        onClick={() => {
                          setRoleFilter(tab.id);
                          setShowAllProjects(false);
                        }}
                        style={{
                          ...styles.filterTab,
                          ...(active ? styles.filterTabActive : {}),
                        }}
                      >
                        <span>{tab.label}</span>
                        <span
                          style={{
                            ...styles.filterTabCount,
                            ...(active ? styles.filterTabCountActive : {}),
                          }}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="dashboard-sort-wrap" style={styles.filterControls}>
                  {!projectsLoading && !projectsError && projects.length > 0 && (
                    <button
                      type="button"
                      className="dashboard-sort-btn"
                      aria-expanded={showOverview}
                      onClick={() => setShowOverview((prev) => !prev)}
                      style={{
                        ...styles.overviewToggleBtn,
                        ...(showOverview ? styles.overviewToggleBtnActive : {}),
                      }}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="3" width="7" height="7" rx="1.5" />
                        <rect x="14" y="3" width="7" height="7" rx="1.5" />
                        <rect x="3" y="14" width="7" height="7" rx="1.5" />
                        <rect x="14" y="14" width="7" height="7" rx="1.5" />
                      </svg>
                      <span>Overview</span>
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{
                          transform: showOverview ? "rotate(180deg)" : "rotate(0deg)",
                          transition: "transform 0.16s ease",
                        }}
                        aria-hidden="true"
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  )}

                  <div ref={sortRef} style={{ position: "relative" }}>
                    <button
                      type="button"
                      className="dashboard-sort-btn"
                      onClick={() => setShowSortMenu((prev) => !prev)}
                      style={styles.sortBtn}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={colors.textMuted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <line x1="6" y1="12" x2="18" y2="12" />
                        <line x1="10" y1="18" x2="14" y2="18" />
                      </svg>
                      <span>Sort: <strong style={{ fontWeight: 600, color: colors.textPrimary }}>{activeSortLabel}</strong></span>
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={colors.textMuted}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>

                    {showSortMenu && (
                      <div style={styles.sortDropdown}>
                        {SORT_OPTIONS.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            className="dashboard-menu-item"
                            onClick={() => {
                              setSortBy(option.id);
                              setShowSortMenu(false);
                            }}
                            style={{
                              ...styles.dropdownItem,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              fontWeight: sortBy === option.id ? 600 : 400,
                              color: sortBy === option.id ? colors.textPrimary : colors.textSecondary,
                            }}
                          >
                            <span>{option.label}</span>
                            {sortBy === option.id && (
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={colors.maintainerTeal} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Collapsible Overview Stats Dropdown Panel */}
              {!projectsLoading && !projectsError && projects.length > 0 && showOverview && (
                <div className="dashboard-stats" style={styles.statsGrid}>
                  <StatCard
                    label="Total projects"
                    value={counts.all}
                    hint={`${counts.contributor} as contributor`}
                    accent={colors.primary}
                    softBg={colors.primarySoft}
                    icon={
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                      </svg>
                    }
                  />
                  <StatCard
                    label="Maintaining"
                    value={counts.maintainer}
                    hint="Projects you own"
                    accent={colors.maintainerTeal}
                    softBg={colors.maintainerSoft}
                    icon={
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2 15.09 8.26 22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                      </svg>
                    }
                  />
                  <StatCard
                    label="Collaborators"
                    value={overview.members}
                    hint="Seats across projects"
                    accent={colors.contributorDot}
                    softBg={colors.contributorSoft}
                    icon={
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                    }
                  />
                  <StatCard
                    label="Last activity"
                    value={formatRelativeTime(overview.latest)}
                    hint={overview.latestName || "No activity yet"}
                    accent={colors.mineralPewter}
                    softBg={colors.mineralPewterSoft}
                    icon={
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    }
                  />
                </div>
              )}

              {/* Projects Table / Responsive Card List */}
              {projectsLoading ? (
                <SkeletonTable rows={3} />
              ) : projectsError ? (
                <EmptyState
                  tone="error"
                  title="We couldn't load your projects"
                  description={projectsError}
                  icon={
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                  }
                  actions={
                    <button type="button" className="dashboard-secondary-btn" onClick={loadProjects} style={styles.secondaryBtn}>
                      Try again
                    </button>
                  }
                />
              ) : projects.length === 0 ? (
                <EmptyState
                  title="Start your first project"
                  description="Create a project to share code with classmates, or join one using a maintainer's 6-character code."
                  icon={
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                      <line x1="12" y1="11" x2="12" y2="17" />
                      <line x1="9" y1="14" x2="15" y2="14" />
                    </svg>
                  }
                  actions={
                    <>
                      <button type="button" className="dashboard-secondary-btn" onClick={() => setShowJoinChoiceModal(true)} style={styles.secondaryBtn}>
                        Join Project
                      </button>
                      <button type="button" className="dashboard-primary-btn" onClick={() => setShowCreateModal(true)} style={styles.primaryBtn}>
                        <span style={{ fontSize: "16px", lineHeight: 1, fontWeight: 400 }}>+</span>
                        <span>Create Project</span>
                      </button>
                    </>
                  }
                  footnote={
                    <>
                      Tip: Press <kbd style={styles.inlineKbd}>{SHORTCUT_LABEL}</kbd> anytime to search projects or people.
                    </>
                  }
                />
              ) : displayedProjects.length === 0 ? (
                <EmptyState
                  title="No projects match your filters"
                  description={
                    normalizedSearch
                      ? `Nothing matches "${searchQuery.trim()}" in this view.`
                      : "There are no projects in this tab yet."
                  }
                  icon={
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  }
                  actions={
                    hasActiveFilters && (
                      <button type="button" className="dashboard-secondary-btn" onClick={clearFilters} style={styles.secondaryBtn}>
                        Clear filters
                      </button>
                    )
                  }
                />
              ) : (() => {
                const visibleProjects = showAllProjects ? displayedProjects : displayedProjects.slice(0, 3);
                const hiddenProjectCount = Math.max(0, displayedProjects.length - 3);
                const hasMoreProjects = displayedProjects.length > 3;

                return (
                  <div style={styles.tableCard} ref={menuRef}>
                    <div className="dashboard-table-inner">
                      {/* Table Header */}
                      <div className="dashboard-table-header" style={styles.tableHeaderRow}>
                        <div style={styles.colHeader}>PROJECT</div>
                        <div style={styles.colHeader}>ROLE</div>
                        <div style={styles.colHeader}>JOIN CODE</div>
                        <div style={styles.colHeader}>MEMBERS</div>
                        <div style={styles.colHeader}>UPDATED</div>
                        <div style={{ ...styles.colHeader, textAlign: "right" }}>ACTIONS</div>
                      </div>

                      {/* Table Rows (show 3 by default, adapt cleanly into cards on mobile) */}
                      {visibleProjects.map((membership, index) => {
                        const proj = membership.projects;
                        const isMaintainer = membership.role === "maintainer";
                        const isMenuOpen = openMenuId === proj.id;
                        const isRenaming = renamingId === proj.id;
                        const isLastRow = !hasMoreProjects && index === visibleProjects.length - 1;
                        const memberCount = membership.memberCount || 1;
                        const descriptionText = proj.description?.trim() || "Private project workspace";
                        const isCopied = copiedProjectId === proj.id;
                        const initial = (proj.name?.trim()?.[0] || "P").toUpperCase();

                        return (
                          <div
                            key={proj.id}
                            className="project-table-row"
                            tabIndex={0}
                            role="button"
                            aria-label={`Open ${proj.name}`}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget || isRenaming) return;
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                openProject(proj.id);
                              }
                            }}
                            onClick={() => {
                              if (!isRenaming) setSelectedProjectId(proj.id);
                            }}
                            style={{
                              ...styles.tableRow,
                              ...(isLastRow ? styles.tableRowLast : {}),
                            }}
                          >
                            {/* PROJECT */}
                            <div className="cell-project" style={styles.cellProject}>
                              <div
                                style={{
                                  ...styles.projectMonogram,
                                  ...(isMaintainer ? styles.projectMonogramMaintainer : {}),
                                }}
                                aria-hidden="true"
                              >
                                {initial}
                              </div>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                {isRenaming ? (
                                  <input
                                    autoFocus
                                    value={renameValue}
                                    disabled={actionLoading}
                                    maxLength={80}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setRenameValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") handleRename(proj.id, proj.name);
                                      if (e.key === "Escape") setRenamingId(null);
                                    }}
                                    onBlur={() => {
                                      if (!actionLoading) setRenamingId(null);
                                    }}
                                    style={styles.renameInput}
                                    aria-label="New project name"
                                    title="Enter to save · Esc to cancel"
                                  />
                                ) : (
                                  <>
                                    <div style={styles.projectName}>{proj.name}</div>
                                    <div style={styles.projectSubtitle}>{descriptionText}</div>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* ROLE */}
                            <div className="cell-role" style={styles.cellDefault}>
                              {isMaintainer ? (
                                <span style={styles.roleMaintainerBadge}>Maintainer</span>
                              ) : (
                                <span style={styles.roleContributorBadge}>
                                  <span style={styles.roleDot} aria-hidden="true" />
                                  Contributor
                                </span>
                              )}
                            </div>

                            {/* JOIN CODE */}
                            <div
                              className={`cell-code ${!(isMaintainer && proj.join_code) ? "cell-code-empty" : ""}`}
                              style={styles.cellDefault}
                            >
                              {isMaintainer && proj.join_code ? (
                                <div style={styles.codeCellGroup}>
                                  <button
                                    type="button"
                                    className="dashboard-code-pill"
                                    onClick={(e) => handleCopyCode(e, proj.id, proj.join_code)}
                                    style={{
                                      ...styles.joinCodePill,
                                      ...(isCopied ? styles.joinCodePillCopied : {}),
                                    }}
                                    title={isCopied ? "Copied!" : "Copy join code"}
                                  >
                                    <span>{proj.join_code}</span>
                                    {isCopied ? (
                                      <svg
                                        width="13"
                                        height="13"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke={colors.success}
                                        strokeWidth="2.4"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                      >
                                        <polyline points="20 6 9 17 4 12" />
                                      </svg>
                                    ) : (
                                      <svg
                                        width="13"
                                        height="13"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke={colors.textMuted}
                                        strokeWidth="1.8"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                      >
                                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                      </svg>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    className="row-qr-popout"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setQrModalProject(proj);
                                    }}
                                    style={styles.qrPopoutBtn}
                                    title={`Show QR code for ${proj.name}`}
                                    aria-label={`Show QR code for ${proj.name}`}
                                  >
                                    <svg
                                      width="13"
                                      height="13"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <rect x="3" y="3" width="7" height="7" rx="1.5" />
                                      <rect x="14" y="3" width="7" height="7" rx="1.5" />
                                      <rect x="3" y="14" width="7" height="7" rx="1.5" />
                                      <path d="M14 14h3v3h-3z" />
                                      <path d="M20 14v3h-1" />
                                      <path d="M14 20h7" />
                                    </svg>
                                    <span>QR</span>
                                  </button>
                                </div>
                              ) : (
                                <span style={styles.dashMuted}>—</span>
                              )}
                            </div>

                            {/* MEMBERS */}
                            <div className="cell-members" style={styles.cellMembers}>
                              {memberCount} {memberCount === 1 ? "member" : "members"}
                            </div>

                            {/* UPDATED */}
                            <div className="cell-updated" style={styles.cellUpdated}>
                              {formatRelativeTime(membership.updatedAt)}
                            </div>

                            {/* ACTIONS */}
                            <div className="cell-actions" style={styles.cellActions}>
                              <span className="row-open-cta" style={styles.openCta}>
                                Open →
                              </span>

                              <div style={{ position: "relative" }}>
                                <button
                                  type="button"
                                  className="dashboard-dot-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(isMenuOpen ? null : proj.id);
                                  }}
                                  style={styles.dotMenuBtn}
                                  title="More options"
                                  aria-label={`Actions for ${proj.name}`}
                                >
                                  ⋯
                                </button>

                                {isMenuOpen && (
                                  <div
                                    style={styles.rowDropdownMenu}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      className="dashboard-menu-item"
                                      style={styles.dropdownItem}
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setSelectedProjectId(proj.id);
                                      }}
                                    >
                                      Open Project
                                    </button>

                                    {isMaintainer && proj.join_code && (
                                      <button
                                        type="button"
                                        className="dashboard-menu-item"
                                        style={styles.dropdownItem}
                                        onClick={(e) => {
                                          handleCopyCode(e, proj.id, proj.join_code);
                                          setOpenMenuId(null);
                                        }}
                                      >
                                        Copy Join Code
                                      </button>
                                    )}

                                    {isMaintainer && proj.join_code && (
                                      <button
                                        type="button"
                                        className="dashboard-menu-item"
                                        style={styles.dropdownItem}
                                        onClick={() => {
                                          setOpenMenuId(null);
                                          setQrModalProject(proj);
                                        }}
                                      >
                                        Show QR Code
                                      </button>
                                    )}

                                    {isMaintainer && (
                                      <button
                                        type="button"
                                        className="dashboard-menu-item"
                                        style={styles.dropdownItem}
                                        disabled={actionLoading}
                                        onClick={() => {
                                          setRenameValue(proj.name);
                                          setRenamingId(proj.id);
                                          setOpenMenuId(null);
                                        }}
                                      >
                                        Rename Project
                                      </button>
                                    )}

                                    {isMaintainer && (
                                      <button
                                        type="button"
                                        className="dashboard-menu-danger"
                                        style={{ ...styles.dropdownItem, ...styles.dropdownDanger }}
                                        disabled={actionLoading}
                                        onClick={() => {
                                          setOpenMenuId(null);
                                          handleDelete(proj.id, proj.name);
                                        }}
                                      >
                                        Delete Project
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      className="dashboard-menu-danger"
                                      style={{ ...styles.dropdownItem, ...styles.dropdownDanger }}
                                      disabled={actionLoading}
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        handleLeave(proj.id, proj.name);
                                      }}
                                    >
                                      Leave Project
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {/* Arrow Drop Toggle for Additional Projects (beyond 3) */}
                      {hasMoreProjects && (
                        <button
                          type="button"
                          className="dashboard-expand-projects-btn"
                          aria-expanded={showAllProjects}
                          onClick={() => setShowAllProjects((prev) => !prev)}
                          style={styles.expandProjectsBtn}
                        >
                          <span>
                            {showAllProjects
                              ? "Show fewer projects"
                              : `Show ${hiddenProjectCount} more ${hiddenProjectCount === 1 ? "project" : "projects"}`}
                          </span>
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                              transform: showAllProjects ? "rotate(180deg)" : "rotate(0deg)",
                              transition: "transform 0.16s ease",
                            }}
                            aria-hidden="true"
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            </>
          ) : (
            /* Quick Sidebar Views: Live Chat, Files & Folders, Feed, Voice / Video */
            <div>
              <div className="dashboard-hero" style={styles.heroRow}>
                <div>
                  <h1 style={styles.pageTitle}>
                    {activeNav === "chat" && "Live Chat"}
                    {activeNav === "files" && "Files & Folders"}
                    {activeNav === "feed" && "Feed"}
                    {activeNav === "call" && "Voice / Video (Jitsi)"}
                  </h1>
                  <p style={styles.pageSubtitle}>
                    {projects.length > 0
                      ? "Switch between your joined projects below or open the full project workspace."
                      : "Join or create a project first to access workspace tools."}
                  </p>
                </div>

                {activeQuickMembership && (
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    onClick={() => setSelectedProjectId(activeQuickMembership.projects.id)}
                    style={styles.secondaryBtn}
                  >
                    Open Full Workspace →
                  </button>
                )}
              </div>

              {projects.length === 0 ? (
                <EmptyState
                  title="No projects joined yet"
                  description="Head back to Projects to create or join your first workspace."
                  icon={
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                    </svg>
                  }
                  actions={
                    <button
                      type="button"
                      className="dashboard-primary-btn"
                      onClick={() => setActiveNav("projects")}
                      style={styles.primaryBtn}
                    >
                      Go to Projects
                    </button>
                  }
                />
              ) : (
                <>
                  <div style={styles.quickClassSwitcher}>
                    {projects.map((item) => {
                      const proj = item.projects;
                      const selected = activeQuickMembership?.projects?.id === proj.id;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          className="dashboard-quick-pill"
                          onClick={() => setQuickProjectId(proj.id)}
                          style={{
                            ...styles.quickClassPill,
                            ...(selected ? styles.quickClassPillActive : {}),
                          }}
                        >
                          <span>{proj.name}</span>
                          {item.role === "maintainer" && (
                            <span style={styles.sidebarClassDot} />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeQuickMembership && activeNav === "chat" && (
                    <ChatWindow
                      projectId={activeQuickMembership.projects.id}
                      userId={userId}
                      title={`${activeQuickMembership.projects.name} chat`}
                      emptyText="No messages yet. Start the conversation with your project members!"
                    />
                  )}

                  {activeQuickMembership && activeNav === "files" && (
                    <FilesTab
                      projectId={activeQuickMembership.projects.id}
                      userId={userId}
                      membership={{ ...activeQuickMembership, user_id: userId }}
                    />
                  )}

                  {activeQuickMembership && activeNav === "feed" && (
                    <FeedTab
                      projectId={activeQuickMembership.projects.id}
                      userId={userId}
                      canPost={activeQuickMembership.role === "maintainer"}
                    />
                  )}

                  {activeQuickMembership && activeNav === "call" && (
                    <EmptyState
                      title={`${activeQuickMembership.projects.name} — Jitsi Meet Room`}
                      description="Launch an instant voice & video room scoped to this project."
                      icon={
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <polygon points="23 7 16 12 23 17 23 7" />
                          <rect x="1" y="5" width="15" height="14" rx="2.5" ry="2.5" />
                        </svg>
                      }
                      actions={
                        <a
                          href={`https://meet.jit.si/ramp-up-class-${activeQuickMembership.projects.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dashboard-primary-btn"
                          style={{ ...styles.primaryBtn, textDecoration: "none" }}
                        >
                          Join Jitsi Room ↗
                        </a>
                      }
                    />
                  )}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {showCreateModal && (
        <CreateProjectModal
          userId={userId}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            loadProjects();
          }}
          onOpenProject={(projectId) => {
            setShowCreateModal(false);
            setSelectedProjectId(projectId);
          }}
        />
      )}

      {showJoinChoiceModal && (
        <JoinMethodModal
          onClose={() => setShowJoinChoiceModal(false)}
          onSelectScan={() => {
            setShowJoinChoiceModal(false);
            setShowQrScanner(true);
          }}
          onSelectCode={() => {
            setShowJoinChoiceModal(false);
            setJoinInitialCode("");
            setShowJoinModal(true);
          }}
        />
      )}

      {showJoinModal && (
        <JoinProjectModal
          existingProjects={projects}
          initialCode={joinInitialCode}
          onBack={() => {
            setShowJoinModal(false);
            setJoinInitialCode("");
            setShowJoinChoiceModal(true);
          }}
          onClose={() => {
            setShowJoinModal(false);
            setJoinInitialCode("");
          }}
          onJoined={() => {
            loadProjects();
          }}
          onOpenProject={(projectId) => {
            setShowJoinModal(false);
            setJoinInitialCode("");
            setSelectedProjectId(projectId);
          }}
        />
      )}

      {showQrScanner && (
        <QrScannerModal
          onBack={() => {
            setShowQrScanner(false);
            setShowJoinChoiceModal(true);
          }}
          onClose={() => setShowQrScanner(false)}
          onCodeScanned={(scannedCode) => {
            setShowQrScanner(false);
            setJoinInitialCode(scannedCode);
            setShowJoinModal(true);
            pushToast(`Scanned join code ${scannedCode}`);
          }}
        />
      )}

      {qrModalProject && (
        <ProjectQrModal
          project={qrModalProject}
          onClose={() => setQrModalProject(null)}
        />
      )}

      {showEditProfile && (
        <EditProfileModal
          userId={userId}
          currentName={name}
          currentAvatarUrl={avatarUrl}
          onClose={() => setShowEditProfile(false)}
          onSaved={(updated) => {
            setProfile((prev) => ({ ...prev, ...updated }));
          }}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          busy={actionLoading}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {selectedSearchResult && (
        <SearchDetailsModal
          result={selectedSearchResult}
          type={selectedSearchResultType}
          onClose={() => {
            setSelectedSearchResult(null);
            setSelectedSearchResultType(null);
          }}
          onOpenProject={() => {
            setSelectedProjectId(selectedSearchResult.id);
            setSelectedSearchResult(null);
            setSelectedSearchResultType(null);
          }}
        />
      )}
    </div>
  );
}

const styles = {
  container: {
    minHeight: "100vh",
    backgroundColor: colors.bgCanvas,
    fontFamily: fonts.sans,
    color: colors.textPrimary,
  },
  appShell: {
    display: "flex",
    minHeight: "100vh",
    backgroundColor: colors.bgCanvas,
    fontFamily: fonts.sans,
    color: colors.textPrimary,
  },
  sidebar: {
    width: "264px",
    flexShrink: 0,
    backgroundColor: "rgba(244, 245, 248, 0.92)",
    backgroundImage:
      "linear-gradient(180deg, rgba(247, 248, 250, 0.95) 0%, rgba(238, 240, 244, 0.91) 100%)",
    backdropFilter: "blur(16px)",
    WebkitBackdropFilter: "blur(16px)",
    isolation: "isolate",
    borderRight: `1px solid ${colors.sidebarBorder}`,
    display: "flex",
    flexDirection: "column",
    position: "fixed",
    top: 0,
    left: 0,
    bottom: 0,
    height: "100vh",
    zIndex: 60,
    color: colors.sidebarTextPrimary,
  },
  sidebarOpen: {
    transform: "translateX(0)",
    opacity: 1,
    visibility: "visible",
    pointerEvents: "auto",
    boxShadow: "6px 0 28px rgba(17, 18, 22, 0.10)",
  },
  sidebarClosed: {
    transform: "translateX(-100%)",
    opacity: 0,
    visibility: "hidden",
    pointerEvents: "none",
    boxShadow: "none",
  },
  sidebarHeader: {
    height: "66px",
    padding: "0 14px 0 18px",
    borderBottom: `1px solid rgba(208, 210, 215, 0.8)`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexShrink: 0,
  },
  brandButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: "9px",
    padding: 0,
    border: "none",
    backgroundColor: "transparent",
    cursor: "pointer",
  },
  brandWordmark: {
    fontSize: "16.5px",
    fontWeight: "650",
    letterSpacing: "-0.025em",
    color: colors.brandInk,
  },
  sidebarToggleBtn: {
    width: "34px",
    height: "34px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "9px",
    border: `1px solid rgba(212, 214, 220, 0.95)`,
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    color: colors.textSecondary,
    cursor: "pointer",
    padding: 0,
    flexShrink: 0,
    boxShadow: "0 1px 2px rgba(20, 21, 24, 0.05)",
  },
  sidebarBody: {
    flex: "1 1 0%",
    minHeight: 0,
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
    padding: "18px 12px 14px",
  },
  sidebarSection: {
    display: "flex",
    flexDirection: "column",
  },
  sidebarSectionLabel: {
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.08em",
    color: colors.textSecondary,
    padding: "0 11px 9px",
    textTransform: "uppercase",
  },
  sidebarNavList: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  sidebarNavItem: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    width: "100%",
    padding: "9.5px 11px",
    border: "1px solid transparent",
    borderRadius: "9px",
    backgroundColor: "transparent",
    color: colors.textPrimary,
    fontSize: "14px",
    fontWeight: "450",
    textAlign: "left",
    cursor: "pointer",
  },
  sidebarNavItemActive: {
    backgroundColor: "rgba(255, 255, 255, 0.80)",
    borderColor: "rgba(208, 210, 215, 0.95)",
    color: colors.brandInk,
    fontWeight: "600",
    boxShadow: "0 1px 3px rgba(20, 21, 24, 0.06)",
  },
  sidebarCountPill: {
    padding: "1px 8px",
    fontSize: "11.5px",
    fontWeight: "600",
    fontVariantNumeric: "tabular-nums",
    color: colors.sidebarBadgeText,
    backgroundColor: "rgba(228, 229, 233, 0.85)",
    borderRadius: "999px",
    lineHeight: 1.5,
  },
  sidebarCountPillActive: {
    backgroundColor: colors.bgSubtle,
    color: colors.brandInk,
  },
  sidebarClassItem: {
    display: "flex",
    alignItems: "center",
    gap: "11px",
    width: "100%",
    padding: "8.5px 11px",
    border: "none",
    borderRadius: "9px",
    backgroundColor: "transparent",
    color: colors.textPrimary,
    fontSize: "13.5px",
    fontWeight: "450",
    textAlign: "left",
    cursor: "pointer",
  },
  classIconWrap: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: colors.sidebarIcon,
    flexShrink: 0,
  },
  sidebarClassName: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  sidebarClassDot: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: colors.maintainerTeal,
    flexShrink: 0,
  },
  sidebarMutedNote: {
    padding: "6px 11px",
    fontSize: "12.5px",
    color: colors.sidebarSection,
  },
  sidebarFooter: {
    padding: "13px 14px",
    borderTop: `1px solid rgba(208, 210, 215, 0.72)`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexShrink: 0,
  },
  sidebarUserBtn: {
    display: "flex",
    alignItems: "center",
    gap: "11px",
    minWidth: 0,
    flex: 1,
    padding: "3px 4px",
    border: "none",
    borderRadius: "9px",
    backgroundColor: "transparent",
    textAlign: "left",
    cursor: "pointer",
  },
  sidebarUserAvatar: {
    width: "38px",
    height: "38px",
    borderRadius: "50%",
    overflow: "hidden",
    backgroundColor: "#464D59",
    color: "#FFFFFF",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "14.5px",
    fontWeight: "600",
    flexShrink: 0,
  },
  sidebarUserInfo: {
    minWidth: 0,
    flex: 1,
  },
  sidebarUserName: {
    fontSize: "14px",
    fontWeight: "600",
    color: colors.brandInk,
    lineHeight: 1.25,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  sidebarUserRole: {
    marginTop: "1px",
    fontSize: "12px",
    color: colors.textMuted,
    lineHeight: 1.25,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  sidebarSignOutBtn: {
    width: "34px",
    height: "34px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "8px",
    border: "none",
    backgroundColor: "transparent",
    color: colors.textSecondary,
    cursor: "pointer",
    padding: 0,
    flexShrink: 0,
  },
  jitsiBadge: {
    padding: "3px 10px",
    fontSize: "12px",
    fontWeight: "500",
    color: colors.textPrimary,
    backgroundColor: colors.bgSurface,
    border: `1px solid rgba(223, 225, 229, 0.9)`,
    borderRadius: "7px",
    boxShadow: "0 1px 2px rgba(20, 21, 24, 0.05)",
    lineHeight: 1.3,
  },
  workspaceColumn: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },
  headerBannerWrap: {
    position: "relative",
    height: "66px",
    flexShrink: 0,
    borderBottom: `1px solid ${colors.headerBorder}`,
    backgroundColor: colors.headerBg,
    zIndex: 40,
  },
  scenicBannerSvg: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
  },
  headerInner: {
    position: "relative",
    zIndex: 2,
    height: "100%",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "16px",
    padding: "0 32px",
  },
  headerLeft: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: "12px",
    minWidth: 0,
    flex: 1,
  },
  collapsedBrandCapsule: {
    position: "absolute",
    left: 0,
    top: "50%",
    transform: "translateY(-50%)",
    display: "flex",
    alignItems: "center",
    gap: "9px",
    padding: "4px 11px 4px 5px",
    borderRadius: "9px",
    backgroundColor: colors.headerSurface,
    border: `1px solid ${colors.headerBorder}`,
    boxShadow: shadows.headerControl,
    flexShrink: 0,
    opacity: 1,
    pointerEvents: "auto",
  },
  collapsedBrandCapsuleHidden: {
    opacity: 0,
    transform: "translateY(-50%) scale(0.96)",
    pointerEvents: "none",
  },
  headerToggleBtn: {
    width: "30px",
    height: "30px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "7px",
    border: `1px solid ${colors.headerBorder}`,
    backgroundColor: "transparent",
    color: colors.headerText,
    cursor: "pointer",
    padding: 0,
    flexShrink: 0,
  },
  headerBrandWordmark: {
    fontSize: "15px",
    fontWeight: "700",
    letterSpacing: "-0.03em",
    color: colors.headerText,
  },
  headerSearch: {
    position: "relative",
    flex: "0 1 430px",
    width: "430px",
    maxWidth: "100%",
    minWidth: 0,
  },
  searchBar: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    height: "38px",
    padding: "0 10px 0 13px",
    backgroundColor: colors.headerSurface,
    border: `1px solid ${colors.headerBorder}`,
    borderRadius: "9px",
    boxShadow: shadows.headerControl,
    transition: "all 0.15s ease",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    padding: "4px 0",
    fontSize: "13.5px",
    color: colors.headerText,
    backgroundColor: "transparent",
    border: "none",
    outline: "none",
    fontFamily: fonts.sans,
  },
  kbd: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "2px 6px",
    fontSize: "10.5px",
    fontFamily: fonts.mono,
    fontWeight: "500",
    color: colors.headerMuted,
    backgroundColor: colors.headerBg,
    border: `1px solid ${colors.headerBorder}`,
    borderRadius: "5px",
    lineHeight: 1.2,
    flexShrink: 0,
  },
  inlineKbd: {
    display: "inline-flex",
    alignItems: "center",
    padding: "1px 5px",
    margin: "0 2px",
    fontSize: "11px",
    fontFamily: fonts.mono,
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    borderRadius: "4px",
  },
  clearSearch: {
    border: "none",
    background: "transparent",
    color: colors.headerMuted,
    fontSize: "17px",
    lineHeight: 1,
    cursor: "pointer",
    padding: "0 2px",
  },
  searchDropdown: {
    position: "absolute",
    top: "calc(100% + 8px)",
    left: 0,
    right: 0,
    zIndex: 1000,
    display: "grid",
    gap: "2px",
    maxHeight: "360px",
    overflowY: "auto",
    padding: "6px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "10px",
    boxShadow: shadows.popover,
  },
  searchScopeBar: {
    display: "flex",
    gap: "4px",
    padding: "2px 2px 6px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    marginBottom: "2px",
  },
  searchScopeBtn: {
    padding: "4px 10px",
    fontSize: "11.5px",
    fontWeight: 500,
    color: colors.textMuted,
    backgroundColor: "transparent",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
  },
  searchScopeBtnActive: {
    backgroundColor: colors.primarySoft,
    color: colors.brandInk,
    fontWeight: 600,
  },
  dropdownResult: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 10px",
    width: "100%",
    textAlign: "left",
    border: "none",
    borderRadius: "7px",
    backgroundColor: "transparent",
    cursor: "pointer",
  },
  resultType: {
    display: "block",
    marginTop: "2px",
    color: colors.textMuted,
    fontSize: "11px",
  },
  searchStatus: {
    margin: 0,
    padding: "10px",
    color: colors.textMuted,
    fontSize: "12.5px",
  },
  searchError: {
    margin: 0,
    padding: "10px",
    color: colors.danger,
    fontSize: "12.5px",
  },
  projectAvatar: {
    width: "30px",
    height: "30px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    borderRadius: "7px",
    backgroundColor: colors.primary,
    color: "#ffffff",
    fontSize: "12.5px",
    fontWeight: "600",
  },
  searchAvatar: {
    width: "30px",
    height: "30px",
    borderRadius: "50%",
    objectFit: "cover",
  },
  searchAvatarFallback: {
    width: "30px",
    height: "30px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "50%",
    backgroundColor: colors.brandInk,
    color: "#ffffff",
    fontSize: "12.5px",
    fontWeight: "600",
  },
  accountBtn: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "4px 11px 4px 5px",
    backgroundColor: colors.headerSurface,
    border: `1px solid ${colors.headerBorder}`,
    borderRadius: "999px",
    boxShadow: shadows.headerControl,
    cursor: "pointer",
  },
  avatarCircle: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    overflow: "hidden",
    border: `1px solid ${colors.headerBorderStrong}`,
    flexShrink: 0,
  },
  avatarImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  avatarInitial: {
    width: "100%",
    height: "100%",
    backgroundColor: colors.headerAvatarBg,
    color: colors.headerText,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: "600",
    fontSize: "12px",
  },
  accountName: {
    fontSize: "13px",
    fontWeight: "600",
    color: colors.headerText,
    maxWidth: "140px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  accountDropdown: {
    position: "absolute",
    top: "calc(100% + 8px)",
    right: 0,
    minWidth: "198px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "10px",
    boxShadow: shadows.popover,
    padding: "6px 0",
    zIndex: 1000,
    display: "flex",
    flexDirection: "column",
  },
  accountDropdownHeader: {
    padding: "8px 14px 10px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    marginBottom: "4px",
  },
  main: {
    width: "100%",
    maxWidth: "1040px",
    margin: "0 auto",
    padding: "38px 36px 64px",
  },
  heroRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: "20px",
    marginBottom: "28px",
  },
  titleRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  pageTitle: {
    margin: 0,
    fontSize: "28px",
    fontWeight: "700",
    letterSpacing: "-0.03em",
    color: colors.brandInk,
    lineHeight: 1.15,
  },
  titleCountBadge: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "28px",
    height: "24px",
    padding: "0 9px",
    borderRadius: "999px",
    fontSize: "12.5px",
    fontWeight: "600",
    fontVariantNumeric: "tabular-nums",
    color: colors.maintainerTeal,
    backgroundColor: colors.maintainerSoft,
    border: `1px solid ${colors.maintainerBorder}`,
  },
  pageSubtitle: {
    margin: "8px 0 0",
    fontSize: "14px",
    color: colors.textMuted,
    lineHeight: 1.5,
  },
  heroActions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexShrink: 0,
  },
  secondaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "9px 15px",
    fontSize: "13.5px",
    fontWeight: "500",
    backgroundColor: colors.bgSurface,
    color: colors.brandInk,
    border: `1.5px solid ${colors.primary}`,
    borderRadius: "9px",
    cursor: "pointer",
    boxShadow: shadows.buttonSecondary,
    whiteSpace: "nowrap",
  },
  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "9px 16px",
    fontSize: "13.5px",
    fontWeight: "600",
    backgroundColor: colors.primary,
    color: "#FFFFFF",
    border: `1.5px solid ${colors.primary}`,
    borderRadius: "9px",
    cursor: "pointer",
    boxShadow: shadows.buttonPrimary,
    whiteSpace: "nowrap",
  },
  filterBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "16px",
    borderBottom: `1px solid ${colors.border}`,
    marginBottom: "18px",
  },
  filterControls: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },
  overviewToggleBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 11px",
    marginBottom: "6px",
    fontSize: "12.5px",
    fontWeight: "500",
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    borderRadius: "8px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  overviewToggleBtnActive: {
    color: colors.brandInk,
    backgroundColor: colors.bgSurface,
    borderColor: colors.primary,
    fontWeight: "600",
  },
  expandProjectsBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "7px",
    width: "100%",
    padding: "12px 16px",
    fontSize: "13px",
    fontWeight: "500",
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: "none",
    borderTop: `1px solid ${colors.borderSubtle}`,
    borderBottomLeftRadius: "12px",
    borderBottomRightRadius: "12px",
    cursor: "pointer",
  },
  tabsRow: {
    display: "flex",
    alignItems: "center",
    gap: "20px",
  },
  filterTab: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "10px 2px 11px",
    marginBottom: "-1px",
    fontSize: "13.5px",
    fontWeight: "500",
    color: colors.textMuted,
    backgroundColor: "transparent",
    borderTop: "none",
    borderLeft: "none",
    borderRight: "none",
    borderBottomWidth: "2px",
    borderBottomStyle: "solid",
    borderBottomColor: "transparent",
    cursor: "pointer",
    whiteSpace: "nowrap",
    flexShrink: 0,
  },
  filterTabActive: {
    color: colors.brandInk,
    fontWeight: "600",
    borderBottomColor: colors.primary,
  },
  filterTabCount: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "20px",
    height: "19px",
    padding: "0 6px",
    borderRadius: "999px",
    fontSize: "11px",
    fontWeight: "600",
    fontVariantNumeric: "tabular-nums",
    color: colors.textMuted,
    backgroundColor: colors.primarySoft,
  },
  filterTabCountActive: {
    color: colors.brandInk,
    backgroundColor: colors.sidebarActiveBorder,
  },
  sortBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 11px",
    marginBottom: "6px",
    fontSize: "12.5px",
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    borderRadius: "8px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  sortDropdown: {
    position: "absolute",
    top: "calc(100% + 4px)",
    right: 0,
    minWidth: "185px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "10px",
    boxShadow: shadows.popover,
    padding: "6px 0",
    zIndex: 60,
    display: "flex",
    flexDirection: "column",
  },
  tableCard: {
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "12px",
    boxShadow: shadows.card,
  },
  tableHeaderRow: {
    display: "grid",
    gridTemplateColumns:
      "minmax(200px, 2.15fr) minmax(115px, 0.95fr) minmax(176px, 1.3fr) minmax(96px, 0.8fr) minmax(88px, 0.75fr) minmax(108px, 0.85fr)",
    alignItems: "center",
    gap: "16px",
    padding: "12px 22px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    backgroundColor: colors.bgSubtle,
    borderTopLeftRadius: "12px",
    borderTopRightRadius: "12px",
  },
  colHeader: {
    fontSize: "10.5px",
    fontWeight: "600",
    letterSpacing: "0.07em",
    color: colors.textMuted,
    textTransform: "uppercase",
  },
  tableRow: {
    display: "grid",
    gridTemplateColumns:
      "minmax(200px, 2.15fr) minmax(115px, 0.95fr) minmax(176px, 1.3fr) minmax(96px, 0.8fr) minmax(88px, 0.75fr) minmax(108px, 0.85fr)",
    alignItems: "center",
    gap: "16px",
    padding: "16px 22px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    cursor: "pointer",
    backgroundColor: colors.bgSurface,
  },
  tableRowLast: {
    borderBottom: "none",
    borderBottomLeftRadius: "12px",
    borderBottomRightRadius: "12px",
  },
  cellProject: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    minWidth: 0,
  },
  projectMonogram: {
    width: "34px",
    height: "34px",
    borderRadius: "9px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    fontSize: "13px",
    fontWeight: "700",
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
  },
  projectMonogramMaintainer: {
    color: colors.maintainerTeal,
    backgroundColor: colors.maintainerSoft,
    borderColor: colors.maintainerBorder,
  },
  projectName: {
    fontSize: "14px",
    fontWeight: "600",
    color: colors.textPrimary,
    lineHeight: 1.3,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  projectSubtitle: {
    marginTop: "2px",
    fontSize: "12.5px",
    color: colors.textMuted,
    lineHeight: 1.35,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  cellDefault: {
    display: "flex",
    alignItems: "center",
    minWidth: 0,
  },
  roleMaintainerBadge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "3px 9px",
    borderRadius: "999px",
    fontSize: "12px",
    fontWeight: "600",
    color: colors.maintainerTeal,
    backgroundColor: colors.maintainerSoft,
    border: `1px solid ${colors.maintainerBorder}`,
    whiteSpace: "nowrap",
  },
  roleContributorBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 9px",
    borderRadius: "999px",
    fontSize: "12px",
    fontWeight: "500",
    color: colors.textSecondary,
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    whiteSpace: "nowrap",
  },
  roleDot: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: colors.contributorDot,
    flexShrink: 0,
  },
  codeCellGroup: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    flexWrap: "nowrap",
  },
  joinCodePill: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "4px 9px",
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    borderRadius: "7px",
    fontFamily: fonts.mono,
    fontSize: "12px",
    fontWeight: "500",
    color: colors.textPrimary,
    letterSpacing: "0.03em",
    cursor: "pointer",
    transition: "all 0.14s ease",
  },
  joinCodePillCopied: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
    color: colors.success,
  },
  qrPopoutBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "4px 8px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.borderStrong}`,
    borderRadius: "7px",
    fontFamily: fonts.sans,
    fontSize: "11.5px",
    fontWeight: "600",
    color: colors.textPrimary,
    cursor: "pointer",
    flexShrink: 0,
    whiteSpace: "nowrap",
    boxShadow: "0 1px 2px rgba(20, 21, 24, 0.06)",
  },
  dashMuted: {
    color: colors.textPlaceholder,
    fontSize: "14px",
  },
  cellMembers: {
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    color: colors.textSecondary,
    whiteSpace: "nowrap",
  },
  cellUpdated: {
    fontFamily: fonts.mono,
    fontSize: "12px",
    color: colors.textMuted,
    whiteSpace: "nowrap",
  },
  cellActions: {
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: "10px",
  },
  openCta: {
    fontSize: "12.5px",
    fontWeight: "600",
    color: colors.brandInk,
    whiteSpace: "nowrap",
  },
  dotMenuBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "28px",
    height: "28px",
    backgroundColor: "transparent",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "16px",
    lineHeight: 1,
    color: colors.textMuted,
    transition: "all 0.14s ease",
  },
  rowDropdownMenu: {
    position: "absolute",
    top: "calc(100% + 4px)",
    right: 0,
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "10px",
    boxShadow: shadows.popover,
    zIndex: 80,
    minWidth: "168px",
    padding: "6px 0",
    display: "flex",
    flexDirection: "column",
  },
  dropdownItem: {
    background: "none",
    border: "none",
    textAlign: "left",
    padding: "8px 14px",
    fontSize: "13px",
    fontWeight: "500",
    cursor: "pointer",
    color: colors.textPrimary,
    width: "100%",
  },
  dropdownDanger: {
    color: colors.danger,
  },
  renameInput: {
    width: "100%",
    maxWidth: "260px",
    fontSize: "14px",
    fontWeight: "600",
    padding: "5px 9px",
    color: colors.textPrimary,
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.primary}`,
    boxShadow: `0 0 0 3px ${colors.primaryRing}`,
    borderRadius: "7px",
    outline: "none",
  },
  quickClassSwitcher: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    marginBottom: "20px",
  },
  quickClassPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "7px 14px",
    fontSize: "13px",
    fontWeight: "500",
    color: colors.textSecondary,
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "999px",
    cursor: "pointer",
  },
  quickClassPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
    color: colors.brandInk,
    fontWeight: "600",
  },
  emptyState: {
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "14px",
    padding: "52px 28px",
    textAlign: "center",
    boxShadow: shadows.card,
  },
  emptyIconOuter: {
    width: "60px",
    height: "60px",
    margin: "0 auto 16px",
    borderRadius: "16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.borderSubtle}`,
  },
  emptyIconOuterError: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  emptyIcon: {
    width: "44px",
    height: "44px",
    borderRadius: "11px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: colors.brandInk,
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    boxShadow: shadows.card,
  },
  emptyIconError: {
    color: colors.danger,
    backgroundColor: colors.bgSurface,
    borderColor: colors.dangerBorder,
  },
  emptyText: {
    margin: 0,
    fontSize: "16px",
    fontWeight: "650",
    letterSpacing: "-0.015em",
    color: colors.brandInk,
  },
  emptySubtext: {
    margin: "7px auto 0",
    maxWidth: "400px",
    fontSize: "13.5px",
    color: colors.textMuted,
    lineHeight: 1.55,
  },
  emptyActions: {
    display: "flex",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: "10px",
    marginTop: "22px",
  },
  emptyFootnote: {
    marginTop: "20px",
    paddingTop: "16px",
    borderTop: `1px solid ${colors.borderSubtle}`,
    fontSize: "12px",
    color: colors.textPlaceholder,
  },
  errorBanner: {
    marginBottom: "18px",
    padding: "12px 14px",
    backgroundColor: colors.dangerBg,
    border: `1px solid ${colors.dangerBorder}`,
    borderRadius: "9px",
    color: colors.dangerText,
    fontSize: "13px",
  },
  stateCenter: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "12px",
    backgroundColor: colors.bgCanvas,
    color: colors.textSecondary,
  },
  spinner: {
    width: "28px",
    height: "28px",
    border: `3px solid ${colors.border}`,
    borderTopColor: colors.primary,
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
  },
  stateText: {
    margin: 0,
    fontSize: "14px",
    color: colors.textMuted,
  },
  eyebrow: {
    fontSize: "12.5px",
    fontWeight: "600",
    color: colors.maintainerTeal,
    letterSpacing: "0.01em",
    marginBottom: "6px",
  },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    gap: "14px",
    marginBottom: "26px",
  },
  statCard: {
    display: "flex",
    alignItems: "center",
    gap: "13px",
    padding: "15px 16px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "12px",
    boxShadow: shadows.card,
    minWidth: 0,
  },
  statIcon: {
    width: "38px",
    height: "38px",
    borderRadius: "10px",
    border: `1px solid ${colors.borderSubtle}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statLabel: {
    fontSize: "12px",
    fontWeight: "500",
    color: colors.textMuted,
  },
  statValue: {
    marginTop: "2px",
    fontSize: "20px",
    fontWeight: "700",
    fontVariantNumeric: "tabular-nums",
    letterSpacing: "-0.025em",
    color: colors.brandInk,
    lineHeight: 1.2,
  },
  statHint: {
    marginTop: "2px",
    fontSize: "11.5px",
    color: colors.textPlaceholder,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  dialogOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 1300,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
    backgroundColor: colors.overlay,
    backdropFilter: "blur(3px)",
  },
  dialog: {
    width: "100%",
    maxWidth: "420px",
    padding: "24px",
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "14px",
    boxShadow: shadows.modal,
  },
  dialogIcon: {
    width: "40px",
    height: "40px",
    borderRadius: "10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: colors.danger,
    backgroundColor: colors.dangerBg,
    border: `1px solid ${colors.dangerBorder}`,
    marginBottom: "14px",
  },
  dialogTitle: {
    margin: 0,
    fontSize: "17px",
    fontWeight: "650",
    color: colors.textPrimary,
  },
  dialogMessage: {
    margin: "8px 0 0",
    fontSize: "13.5px",
    lineHeight: 1.55,
    color: colors.textSecondary,
  },
  dialogActions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "10px",
    marginTop: "22px",
  },
  dangerBtn: {
    padding: "9px 16px",
    fontSize: "13.5px",
    fontWeight: "600",
    color: "#FFFFFF",
    backgroundColor: colors.danger,
    border: `1px solid ${colors.danger}`,
    borderRadius: "9px",
    boxShadow: "0 2px 5px rgba(197, 48, 48, 0.22)",
    transition: "background-color 0.14s ease",
  },
  toastStack: {
    position: "fixed",
    right: "20px",
    bottom: "20px",
    zIndex: 1400,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    maxWidth: "calc(100vw - 40px)",
    width: "340px",
    pointerEvents: "none",
  },
  toast: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "11px 12px 11px 14px",
    fontSize: "13px",
    color: colors.toastText,
    backgroundColor: colors.toastBg,
    border: `1px solid ${colors.toastBorder}`,
    borderRadius: "10px",
    boxShadow: "0 12px 28px rgba(20, 21, 24, 0.24)",
    pointerEvents: "auto",
  },
  toastDot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    flexShrink: 0,
  },
  toastClose: {
    border: "none",
    background: "transparent",
    color: colors.textPlaceholder,
    fontSize: "17px",
    lineHeight: 1,
    cursor: "pointer",
    padding: "0 2px",
  },
  deactivatedCard: {
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.dangerBorder}`,
    borderRadius: "12px",
    padding: "24px",
    maxWidth: "420px",
    textAlign: "center",
    boxShadow: shadows.card,
  },
};
