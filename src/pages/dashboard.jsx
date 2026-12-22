import CreateProjectModal from "../features/projects/CreateProjectModal";
import JoinProjectModal from "../features/projects/JoinProjectModal";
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

function StatCard({ label, value, hint, icon, accent }) {
  return (
    <div className="dashboard-stat-card" style={styles.statCard}>
      <div style={{ ...styles.statIcon, color: accent, backgroundColor: `${accent}14` }}>
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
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
      <div style={styles.tableHeaderRow}>
        {["PROJECT", "ROLE", "JOIN CODE", "MEMBERS", "UPDATED", "ACTIONS"].map((label, i) => (
          <div key={label} style={{ ...styles.colHeader, textAlign: i === 5 ? "right" : "left" }}>
            {label}
          </div>
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          style={{ ...styles.tableRow, cursor: "default", ...(i === rows - 1 ? styles.tableRowLast : {}) }}
        >
          <div>
            <div className="dashboard-skeleton" style={{ width: "55%", height: 12 }} />
            <div className="dashboard-skeleton" style={{ width: "78%", height: 10, marginTop: 8 }} />
          </div>
          <div className="dashboard-skeleton" style={{ width: 84, height: 12 }} />
          <div className="dashboard-skeleton" style={{ width: 72, height: 22, borderRadius: 6 }} />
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

function EmptyState({ icon, title, description, actions, tone = "default" }) {
  return (
    <div style={styles.emptyState}>
      <div style={{ ...styles.emptyIcon, ...(tone === "error" ? styles.emptyIconError : {}) }}>
        {icon}
      </div>
      <p style={styles.emptyText}>{title}</p>
      {description && <p style={styles.emptySubtext}>{description}</p>}
      {actions && <div style={styles.emptyActions}>{actions}</div>}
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

function MetallicLogo({ size = 24 }) {
  return (
    <svg
      className="ramp-metallic-logo"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={colors.textPrimary}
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

function ScenicHeaderBanner() {
  const uid = useId().replace(/:/g, "");

  return (
    <svg
      viewBox="0 0 1440 88"
      preserveAspectRatio="xMidYMid slice"
      style={styles.scenicBannerSvg}
      aria-hidden="true"
    >
      <defs>
        {/* Atmospheric Nordic Fjord & Horizon Sky */}
        <linearGradient id={`sky-${uid}`} x1="0" y1="0" x2="1440" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#173047" />
          <stop offset="22%" stopColor="#265A74" />
          <stop offset="50%" stopColor="#4F96AB" />
          <stop offset="70%" stopColor="#77BDC9" />
          <stop offset="88%" stopColor="#2E6F85" />
          <stop offset="100%" stopColor="#193B52" />
        </linearGradient>

        {/* Warm horizon sun glow */}
        <radialGradient id={`sunGlow-${uid}`} cx="0.58" cy="0.32" r="0.34">
          <stop offset="0%" stopColor="#FFFDF7" stopOpacity="0.92" />
          <stop offset="28%" stopColor="#E6F7F7" stopOpacity="0.55" />
          <stop offset="65%" stopColor="#8FD0D8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#4F96AB" stopOpacity="0" />
        </radialGradient>

        {/* Distant misty ridge */}
        <linearGradient id={`farRidge-${uid}`} x1="720" y1="22" x2="720" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5AA3B5" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#2D687E" stopOpacity="0.92" />
        </linearGradient>

        {/* Mid-ground alpine peaks */}
        <linearGradient id={`midRidge-${uid}`} x1="900" y1="18" x2="900" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2E748A" />
          <stop offset="100%" stopColor="#19445A" />
        </linearGradient>

        {/* Sunlit snow/glacier facet highlight */}
        <linearGradient id={`facetLight-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#CBEFF2" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#4A95AA" stopOpacity="0.12" />
        </linearGradient>

        {/* Foreground deep navy-spruce silhouette */}
        <linearGradient id={`nearRidge-${uid}`} x1="0" y1="30" x2="1440" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#12263A" />
          <stop offset="50%" stopColor="#1A465C" />
          <stop offset="100%" stopColor="#122B3E" />
        </linearGradient>
      </defs>

      {/* Base sky & horizon glow */}
      <rect width="1440" height="88" fill={`url(#sky-${uid})`} />
      <rect width="1440" height="88" fill={`url(#sunGlow-${uid})`} />

      {/* Subtle diagonal atmospheric light beams */}
      <polygon points="620,0 710,0 590,88 490,88" fill="#FFFFFF" fillOpacity="0.06" />
      <polygon points="760,0 870,0 770,88 660,88" fill="#FFFFFF" fillOpacity="0.07" />
      <polygon points="910,0 980,0 905,88 835,88" fill="#FFFFFF" fillOpacity="0.04" />

      {/* Celestial sun disc & soft outer halo */}
      <circle cx="836" cy="26" r="22" fill="#FFFFFF" fillOpacity="0.16" />
      <circle cx="836" cy="26" r="11.5" fill="#FFFDF8" fillOpacity="0.92" />

      {/* Soft high-altitude mist bands */}
      <path
        d="M180 38C270 30 370 33 470 40C570 47 670 44 760 37C670 48 555 51 450 46C345 41 255 44 180 38Z"
        fill="#E8F8F9"
        fillOpacity="0.22"
      />
      <path
        d="M930 30C1010 24 1105 26 1190 34C1105 37 1015 36 930 30Z"
        fill="#E8F8F9"
        fillOpacity="0.2"
      />

      {/* Distant mountain range */}
      <path
        d="M0 70L110 48L215 64L345 42L470 66L605 49L735 68L880 45L1010 65L1145 34L1275 58L1385 38L1440 50V88H0V70Z"
        fill={`url(#farRidge-${uid})`}
      />

      {/* Mid-ground sculpted alpine peaks (left & right framing the search & profile controls) */}
      <path
        d="M0 62L78 36L164 60L258 44L365 74L495 58L620 79L770 61L920 77L1068 38L1182 66L1292 24L1398 56L1440 44V88H0V62Z"
        fill={`url(#midRidge-${uid})`}
      />

      {/* Crisp sunlit glacier facets on prominent peaks */}
      <polygon points="78,36 118,60 76,62" fill={`url(#facetLight-${uid})`} />
      <polygon points="1068,38 1118,66 1062,68" fill={`url(#facetLight-${uid})`} />
      <polygon points="1292,24 1348,58 1286,62" fill={`url(#facetLight-${uid})`} />

      {/* Low valley mist veil */}
      <rect x="0" y="58" width="1440" height="30" fill="#DDF4F6" fillOpacity="0.10" />

      {/* Foreground deep ridge anchoring bottom edge */}
      <path
        d="M0 74L135 55L265 77L420 68L575 82L760 72L945 83L1120 60L1248 76L1368 52L1440 66V88H0V74Z"
        fill={`url(#nearRidge-${uid})`}
        fillOpacity="0.88"
      />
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
  const [showJoinModal, setShowJoinModal] = useState(false);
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

  // Filter & sort state
  const [roleFilter, setRoleFilter] = useState("all");
  const [sortBy, setSortBy] = useState("updated");
  const [showSortMenu, setShowSortMenu] = useState(false);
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

  useEffect(() => {
    loadProjects();
  }, [userId]);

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

  useEffect(() => {
    async function loadProfile() {
      if (!userId) return;

      setLoading(true);
      setError(null);

      const { data, error: profileErr } = await getUserProfile(userId);

      if (profileErr) {
        console.error("Error fetching public.users profile:", profileErr);
        setError(profileErr.message);
      } else {
        setProfile(data);
      }

      setLoading(false);
    }

    loadProfile();
  }, [userId]);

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
  const isActive = profile?.is_active !== false;
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const searchedProjects = useMemo(() => {
    if (!normalizedSearch) return projects;
    return projects.filter(({ projects: project }) => {
      const matchName = project?.name?.toLowerCase().includes(normalizedSearch);
      const matchDesc = project?.description?.toLowerCase().includes(normalizedSearch);
      const matchCode = project?.join_code?.toLowerCase().includes(normalizedSearch);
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

  if (!isActive) {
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
      label: "Projects",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
        </svg>
      ),
    },
    {
      id: "chat",
      label: "Live Chat",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      ),
    },
    {
      id: "files",
      label: "Files & Folders",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7l-2-2H5a2 2 0 0 0-2 2Z" />
          <line x1="3" y1="11" x2="21" y2="11" />
        </svg>
      ),
    },
    {
      id: "feed",
      label: "Feed",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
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
          opacity: 0.85;
        }

        .sidebar-dark-nav-btn {
          transition: background-color 0.14s ease, color 0.14s ease;
        }

        .sidebar-dark-nav-btn:hover {
          background-color: ${colors.sidebarHoverBg} !important;
          color: ${colors.sidebarTextPrimary} !important;
        }

        .sidebar-dark-nav-btn-active:hover {
          background-color: ${colors.sidebarActiveBg} !important;
        }

        .sidebar-dark-toggle-btn {
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }

        .sidebar-dark-toggle-btn:hover {
          background-color: ${colors.bgHover} !important;
          border-color: ${colors.borderStrong} !important;
          color: ${colors.textPrimary} !important;
        }

        .dashboard-search-box input::placeholder {
          color: ${colors.textPlaceholder};
        }

        .dashboard-search-box:focus-within {
          background-color: #FFFFFF !important;
          border-color: #FFFFFF !important;
          box-shadow: 0 6px 20px rgba(15, 29, 46, 0.18), 0 0 0 3px rgba(255, 255, 255, 0.32) !important;
        }

        .dashboard-primary-btn:hover {
          background-color: ${colors.primaryHover} !important;
          border-color: ${colors.primaryHover} !important;
        }

        .dashboard-secondary-btn:hover {
          background-color: ${colors.bgSubtle} !important;
          border-color: ${colors.borderStrong} !important;
        }

        .project-table-row {
          transition: background-color 0.14s ease;
        }

        .project-table-row:hover {
          background-color: ${colors.bgHover} !important;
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
          background: linear-gradient(90deg, #EDF1F6 0%, #F7F9FB 40%, #EDF1F6 80%);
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
          animation: dashboardFade 0.25s ease-out;
        }

        .dashboard-stat-card {
          transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
        }

        .dashboard-stat-card:hover {
          border-color: ${colors.borderStrong} !important;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06) !important;
          transform: translateY(-1px);
        }

        .dashboard-danger-btn:hover:not(:disabled) {
          background-color: #B91C1C !important;
        }

        .dashboard-menu-item[data-active="true"] {
          background-color: ${colors.bgHover} !important;
        }

        .project-table-row:focus-visible {
          outline: none;
          background-color: ${colors.bgHover} !important;
          box-shadow: inset 3px 0 0 ${colors.primary};
        }

        .dashboard-shell button:focus-visible,
        .dashboard-shell a:focus-visible {
          outline: 2px solid ${colors.maintainerTeal};
          outline-offset: 2px;
        }

        @media (max-width: 1100px) {
          .dashboard-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }

        @media (max-width: 520px) {
          .dashboard-stats {
            grid-template-columns: 1fr !important;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .dashboard-skeleton,
          .dashboard-toast,
          .dashboard-dialog,
          .dashboard-main > * {
            animation: none !important;
          }
        }

        .dashboard-account-glass:hover {
          background-color: rgba(255, 255, 255, 0.98) !important;
        }

        .dashboard-mobile-backdrop {
          display: none;
        }

        @media (max-width: 900px) {
          .dashboard-sidebar {
            position: fixed !important;
            top: 0;
            left: 0;
            bottom: 0;
            z-index: 200;
            box-shadow: 0 20px 45px rgba(0, 0, 0, 0.42);
          }

          .dashboard-mobile-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background-color: rgba(10, 18, 28, 0.45);
            z-index: 190;
          }

          .dashboard-header-inner {
            padding: 0 16px !important;
            gap: 10px !important;
          }

          .dashboard-header-search {
            flex: 1 1 auto !important;
            width: auto !important;
            max-width: none !important;
          }

          .dashboard-main {
            padding: 28px 16px 48px !important;
          }

          .dashboard-hero {
            flex-direction: column;
            align-items: flex-start !important;
            gap: 16px !important;
          }

          .dashboard-table-scroll {
            overflow-x: auto;
          }

          .dashboard-table-inner {
            min-width: 720px;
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

      {/* Dark Midnight-Navy Collapsible Left Sidebar */}
      {sidebarOpen && (
        <aside className="dashboard-sidebar" style={styles.sidebar} aria-label="Primary navigation">
          {/* Top Brand Header + Top Sidebar Toggle */}
          <div style={styles.sidebarHeader}>
            <button
              type="button"
              className="ramp-brand-lockup"
              onClick={() => setActiveNav("projects")}
              style={styles.brandButton}
            >
              <MetallicLogo size={24} />
              <span style={styles.brandWordmarkDark}>ramp-up</span>
            </button>

            <button
              type="button"
              className="sidebar-dark-toggle-btn"
              onClick={() => setSidebarOpen(false)}
              style={styles.sidebarToggleBtnDark}
              title="Collapse sidebar (Ctrl+B)"
              aria-label="Collapse sidebar"
            >
              <SidebarToggleIcon collapsed={false} />
            </button>
          </div>

          {/* Scrollable Middle Navigation */}
          <div style={styles.sidebarBody}>
            {/* MAIN Section */}
            <div style={styles.sidebarSection}>
              <div style={styles.sidebarSectionLabel}>MAIN</div>
              <nav style={styles.sidebarNavList}>
                {mainNavItems.map((item) => {
                  const isItemActive = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`sidebar-dark-nav-btn ${isItemActive ? "sidebar-dark-nav-btn-active" : ""}`}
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
                          color: isItemActive ? colors.primary : colors.sidebarIcon,
                        }}
                      >
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* YOUR CLASSES Section */}
            <div style={{ ...styles.sidebarSection, marginTop: "20px" }}>
              <div style={styles.sidebarSectionLabel}>YOUR CLASSES</div>
              {projectsLoading ? (
                <div style={styles.sidebarMutedNote}>Loading classes...</div>
              ) : projects.length === 0 ? (
                <div style={styles.sidebarMutedNote}>No classes joined yet</div>
              ) : (
                <div style={styles.sidebarNavList}>
                  {projects.map((membership) => {
                    const proj = membership.projects;
                    const isMaintainer = membership.role === "maintainer";
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        className="sidebar-dark-nav-btn"
                        onClick={() => openProject(proj.id)}
                        style={styles.sidebarClassItem}
                        title={`Open ${proj.name}`}
                      >
                        <span style={styles.classIconWrap} aria-hidden="true">
                          {isMaintainer ? (
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="4" y="3" width="16" height="18" rx="2.5" />
                              <line x1="4" y1="16" x2="20" y2="16" />
                            </svg>
                          ) : (
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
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

          {/* Bottom Sidebar Footer */}
          <div style={styles.sidebarFooter}>
            <button
              type="button"
              className={`sidebar-dark-nav-btn ${activeNav === "call" ? "sidebar-dark-nav-btn-active" : ""}`}
              onClick={() => handleNavSelect("call")}
              style={{
                ...styles.sidebarNavItem,
                ...(activeNav === "call" ? styles.sidebarNavItemActive : {}),
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  color: activeNav === "call" ? colors.primary : colors.sidebarIcon,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="23 7 16 12 23 17 23 7" />
                  <rect x="1" y="5" width="15" height="14" rx="2.5" ry="2.5" />
                </svg>
              </span>
              <span style={{ flex: 1, textAlign: "left" }}>Voice / Video</span>
              <span style={styles.jitsiBadge}>Jitsi</span>
            </button>

            <button
              type="button"
              className="sidebar-dark-nav-btn"
              onClick={() => setShowEditProfile(true)}
              style={styles.sidebarNavItem}
            >
              <span style={{ display: "inline-flex", color: colors.sidebarIcon }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </span>
              <span>Settings</span>
            </button>
          </div>
        </aside>
      )}

      {/* Right Workspace Column */}
      <div style={styles.workspaceColumn}>
        {/* Panoramic Scenic Top Header Bar */}
        <header style={styles.headerBannerWrap}>
          <ScenicHeaderBanner />

          <div className="dashboard-header-inner" style={styles.headerInner}>
            <div style={styles.headerLeft}>
              {/* Collapsed top-left Toggle + Metallic Brand Capsule */}
              {!sidebarOpen && (
                <div style={styles.collapsedBrandCapsule}>
                  <button
                    type="button"
                    className="sidebar-dark-toggle-btn"
                    onClick={() => setSidebarOpen(true)}
                    style={styles.sidebarToggleBtnDark}
                    title="Expand sidebar (Ctrl+B)"
                    aria-label="Expand sidebar"
                  >
                    <SidebarToggleIcon collapsed />
                  </button>
                  <button
                    type="button"
                    className="ramp-brand-lockup"
                    onClick={() => setActiveNav("projects")}
                    style={styles.brandButton}
                  >
                    <MetallicLogo size={22} />
                    <span style={{ ...styles.brandWordmarkDark, fontSize: "15.5px" }}>
                      ramp-up
                    </span>
                  </button>
                </div>
              )}

              <div className="dashboard-header-search" style={styles.headerSearch}>
                <div className="dashboard-search-box" style={styles.searchBar}>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={colors.textPlaceholder}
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
                    <kbd style={styles.kbd} aria-hidden="true">{SHORTCUT_LABEL}</kbd>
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

            {/* Frosted-Glass Top-Right User Account Menu */}
            <div ref={accountMenuRef} style={{ position: "relative", flexShrink: 0 }}>
              <button
                type="button"
                className="dashboard-account-glass"
                onClick={() => setShowAccountMenu((prev) => !prev)}
                style={styles.accountBtn}
                title="Account menu"
              >
                <div style={styles.avatarCircle}>
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={name} style={styles.avatarImg} />
                  ) : (
                    <div style={styles.avatarInitial}>{name[0]?.toUpperCase() || "?"}</div>
                  )}
                </div>
                <span style={styles.accountName}>{name}</span>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={colors.textSecondary}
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
                <div>
                  <div style={styles.eyebrow}>
                    {getGreeting()}, {name.split(" ")[0]}
                  </div>
                  <div style={styles.titleRow}>
                    <h2 style={styles.pageTitle}>Projects [{projects.length}]</h2>
                  </div>
                  <p style={styles.pageSubtitle}>
                    Create a project to share code, or join one with a maintainer code.
                  </p>
                </div>

                <div style={styles.heroActions}>
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    onClick={() => setShowJoinModal(true)}
                    style={styles.secondaryBtn}
                  >
                    Join Project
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

              {/* Overview Stats */}
              {!projectsLoading && !projectsError && projects.length > 0 && (
                <div className="dashboard-stats" style={styles.statsGrid}>
                  <StatCard
                    label="Total projects"
                    value={counts.all}
                    hint={`${counts.contributor} as contributor`}
                    accent="#213F5C"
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
                    accent="#1E7387"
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
                    accent="#2F8F68"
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
                    accent="#B7791F"
                    icon={
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    }
                  />
                </div>
              )}

              {/* Filter Tabs & Sort Bar */}
              <div style={styles.filterBar}>
                <div style={styles.tabsRow} role="tablist" aria-label="Filter projects by role">
                  {[
                    { id: "all", label: `All (${counts.all})` },
                    { id: "maintainer", label: `Maintainer (${counts.maintainer})` },
                    { id: "contributor", label: `Contributor (${counts.contributor})` },
                  ].map((tab) => {
                    const active = roleFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setRoleFilter(tab.id)}
                        style={{
                          ...styles.filterTab,
                          ...(active ? styles.filterTabActive : {}),
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div ref={sortRef} style={{ position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => setShowSortMenu((prev) => !prev)}
                    style={styles.sortBtn}
                  >
                    <span>Sort: {activeSortLabel}</span>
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
                            fontWeight: sortBy === option.id ? 600 : 400,
                            color: sortBy === option.id ? colors.primary : colors.textSecondary,
                          }}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Projects Table Card */}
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
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                      <line x1="12" y1="11" x2="12" y2="17" />
                      <line x1="9" y1="14" x2="15" y2="14" />
                    </svg>
                  }
                  actions={
                    <>
                      <button type="button" className="dashboard-secondary-btn" onClick={() => setShowJoinModal(true)} style={styles.secondaryBtn}>
                        Join with code
                      </button>
                      <button type="button" className="dashboard-primary-btn" onClick={() => setShowCreateModal(true)} style={styles.primaryBtn}>
                        + Create Project
                      </button>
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
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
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
              ) : (
                <div style={styles.tableCard} ref={menuRef}>
                  <div className="dashboard-table-scroll">
                    <div className="dashboard-table-inner">
                      {/* Table Header */}
                      <div style={styles.tableHeaderRow}>
                        <div style={styles.colHeader}>PROJECT</div>
                        <div style={styles.colHeader}>ROLE</div>
                        <div style={styles.colHeader}>JOIN CODE</div>
                        <div style={styles.colHeader}>MEMBERS</div>
                        <div style={styles.colHeader}>UPDATED</div>
                        <div style={{ ...styles.colHeader, textAlign: "right" }}>ACTIONS</div>
                      </div>

                      {/* Table Rows */}
                      {displayedProjects.map((membership, index) => {
                        const proj = membership.projects;
                        const isMaintainer = membership.role === "maintainer";
                        const isMenuOpen = openMenuId === proj.id;
                        const isRenaming = renamingId === proj.id;
                        const isLastRow = index === displayedProjects.length - 1;
                        const memberCount = membership.memberCount || 1;
                        const descriptionText = proj.description?.trim() || "School Project";
                        const isCopied = copiedProjectId === proj.id;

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
                            <div style={styles.cellProject}>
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

                            {/* ROLE */}
                            <div style={styles.cellDefault}>
                              {isMaintainer ? (
                                <span style={styles.roleMaintainer}>Maintainer</span>
                              ) : (
                                <span style={styles.roleContributor}>
                                  <span style={styles.roleDot} aria-hidden="true" />
                                  Contributor
                                </span>
                              )}
                            </div>

                            {/* JOIN CODE */}
                            <div style={styles.cellDefault}>
                              {isMaintainer && proj.join_code ? (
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
                              ) : (
                                <span style={styles.dashMuted}>—</span>
                              )}
                            </div>

                            {/* MEMBERS */}
                            <div style={styles.cellMembers}>
                              {memberCount} {memberCount === 1 ? "member" : "members"}
                            </div>

                            {/* UPDATED */}
                            <div style={styles.cellUpdated}>
                              {formatRelativeTime(membership.updatedAt)}
                            </div>

                            {/* ACTIONS */}
                            <div style={styles.cellActions}>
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
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Quick Sidebar Views: Live Chat, Files & Folders, Feed, Voice / Video */
            <div>
              <div className="dashboard-hero" style={styles.heroRow}>
                <div>
                  <h2 style={styles.pageTitle}>
                    {activeNav === "chat" && "Live Chat"}
                    {activeNav === "files" && "Files & Folders"}
                    {activeNav === "feed" && "Feed"}
                    {activeNav === "call" && "Voice / Video (Jitsi)"}
                  </h2>
                  <p style={styles.pageSubtitle}>
                    {projects.length > 0
                      ? "Switch between your joined classes below or open the full project workspace."
                      : "Join or create a project first to access class tools."}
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
                <div style={styles.emptyState}>
                  <p style={styles.emptyText}>No classes joined yet.</p>
                  <p style={styles.emptySubtext}>
                    Head back to Projects to create or join your first class.
                  </p>
                </div>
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
                    <div style={styles.emptyState}>
                      <p style={styles.emptyText}>
                        {activeQuickMembership.projects.name} — Jitsi Meet Room
                      </p>
                      <p style={styles.emptySubtext}>
                        Launch an instant voice & video room scoped to this class.
                      </p>
                      <div style={{ marginTop: "18px" }}>
                        <a
                          href={`https://meet.jit.si/ramp-up-class-${activeQuickMembership.projects.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dashboard-primary-btn"
                          style={{ ...styles.primaryBtn, textDecoration: "none" }}
                        >
                          Join Jitsi Room ↗
                        </a>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {showCreateModal && (
        <CreateProjectModal
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            setShowCreateModal(false);
            loadProjects();
          }}
        />
      )}

      {showJoinModal && (
        <JoinProjectModal
          onClose={() => setShowJoinModal(false)}
          onJoined={() => {
            setShowJoinModal(false);
            loadProjects();
          }}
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
    width: "242px",
    flexShrink: 0,
    background: `linear-gradient(180deg, ${colors.sidebarBgTop} 0%, ${colors.sidebarBgBottom} 100%)`,
    borderRight: `1px solid ${colors.sidebarBorder}`,
    display: "flex",
    flexDirection: "column",
    position: "sticky",
    top: 0,
    height: "100vh",
    color: colors.sidebarTextPrimary,
  },
  sidebarHeader: {
    height: "68px",
    padding: "0 14px 0 18px",
    borderBottom: `1px solid ${colors.sidebarBorder}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexShrink: 0,
  },
  brandButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: "10px",
    padding: 0,
    border: "none",
    backgroundColor: "transparent",
    cursor: "pointer",
  },
  brandWordmarkDark: {
    fontSize: "17px",
    fontWeight: "700",
    letterSpacing: "-0.025em",
    background: "linear-gradient(180deg, #0F172A 0%, #334155 100%)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    color: colors.sidebarTextPrimary,
  },
  sidebarToggleBtnDark: {
    width: "30px",
    height: "30px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "7px",
    border: `1px solid ${colors.border}`,
    backgroundColor: colors.bgSurface,
    color: colors.textSecondary,
    cursor: "pointer",
    padding: 0,
    flexShrink: 0,
  },
  sidebarBody: {
    flex: 1,
    overflowY: "auto",
    padding: "18px 12px 12px",
  },
  sidebarSection: {
    display: "flex",
    flexDirection: "column",
  },
  sidebarSectionLabel: {
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.07em",
    color: colors.sidebarSection,
    padding: "0 10px 8px",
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
    gap: "11px",
    width: "100%",
    padding: "9px 11px",
    border: "1px solid transparent",
    borderRadius: "8px",
    backgroundColor: "transparent",
    color: colors.sidebarTextSecondary,
    fontSize: "13.5px",
    fontWeight: "500",
    textAlign: "left",
    cursor: "pointer",
  },
  sidebarNavItemActive: {
    backgroundColor: colors.sidebarActiveBg,
    borderColor: colors.sidebarActiveBorder,
    color: colors.primary,
    fontWeight: "600",
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
  },
  sidebarClassItem: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    width: "100%",
    padding: "8px 11px",
    border: "none",
    borderRadius: "8px",
    backgroundColor: "transparent",
    color: colors.sidebarTextSecondary,
    fontSize: "13.5px",
    fontWeight: "500",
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
    width: "7px",
    height: "7px",
    borderRadius: "50%",
    backgroundColor: colors.contributorDot,
    boxShadow: "0 0 6px rgba(68, 173, 126, 0.45)",
    flexShrink: 0,
  },
  sidebarMutedNote: {
    padding: "6px 11px",
    fontSize: "12.5px",
    color: colors.sidebarSection,
  },
  sidebarFooter: {
    padding: "10px 12px 14px",
    borderTop: `1px solid ${colors.sidebarBorder}`,
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    flexShrink: 0,
  },
  jitsiBadge: {
    padding: "2px 7px",
    fontSize: "11px",
    fontWeight: "500",
    color: colors.sidebarBadgeText,
    backgroundColor: colors.sidebarBadgeBg,
    border: `1px solid ${colors.border}`,
    borderRadius: "5px",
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
    height: "68px",
    flexShrink: 0,
    borderBottom: "1px solid rgba(15, 29, 46, 0.12)",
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
    gap: "20px",
    padding: "0 32px",
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    minWidth: 0,
    flex: 1,
  },
  collapsedBrandCapsule: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "5px 12px 5px 6px",
    borderRadius: "10px",
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    backdropFilter: "blur(10px)",
    WebkitBackdropFilter: "blur(10px)",
    border: "1px solid rgba(255, 255, 255, 0.85)",
    boxShadow: shadows.headerControl,
    flexShrink: 0,
  },
  headerSearch: {
    position: "relative",
    width: "440px",
    maxWidth: "100%",
  },
  searchBar: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    height: "38px",
    padding: "0 11px 0 13px",
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    backdropFilter: "blur(10px)",
    WebkitBackdropFilter: "blur(10px)",
    border: "1px solid rgba(255, 255, 255, 0.85)",
    borderRadius: "9px",
    boxShadow: shadows.headerControl,
    transition: "all 0.15s ease",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    padding: "4px 0",
    fontSize: "13.5px",
    color: colors.textPrimary,
    backgroundColor: "transparent",
    border: "none",
    outline: "none",
  },
  kbd: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "2px 6px",
    fontSize: "11px",
    fontFamily: fonts.mono,
    color: colors.textMuted,
    backgroundColor: "rgba(241, 245, 249, 0.85)",
    border: `1px solid ${colors.border}`,
    borderRadius: "4px",
    lineHeight: 1.1,
    flexShrink: 0,
  },
  clearSearch: {
    border: "none",
    background: "transparent",
    color: colors.textMuted,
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
    color: colors.primary,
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
    fontSize: "13px",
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
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    backdropFilter: "blur(10px)",
    WebkitBackdropFilter: "blur(10px)",
    border: "1px solid rgba(255, 255, 255, 0.80)",
    borderRadius: "999px",
    boxShadow: shadows.headerControl,
    cursor: "pointer",
    transition: "background-color 0.14s ease",
  },
  avatarCircle: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    overflow: "hidden",
    border: `1px solid ${colors.border}`,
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
    backgroundColor: colors.primary,
    color: "#FFFFFF",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: "600",
    fontSize: "12.5px",
  },
  accountName: {
    fontSize: "13.5px",
    fontWeight: "600",
    color: colors.textPrimary,
  },
  accountDropdown: {
    position: "absolute",
    top: "calc(100% + 8px)",
    right: 0,
    minWidth: "195px",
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
    maxWidth: "1020px",
    margin: "0 auto",
    padding: "42px 36px 64px",
  },
  heroRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "20px",
    marginBottom: "28px",
  },
  titleRow: {
    display: "flex",
    alignItems: "baseline",
    gap: "8px",
  },
  pageTitle: {
    margin: 0,
    fontSize: "27px",
    fontWeight: "700",
    letterSpacing: "-0.025em",
    color: colors.textPrimary,
  },
  pageSubtitle: {
    margin: "7px 0 0",
    fontSize: "14px",
    color: colors.textMuted,
    lineHeight: 1.45,
  },
  heroActions: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexShrink: 0,
    paddingTop: "2px",
  },
  secondaryBtn: {
    padding: "9px 16px",
    fontSize: "13.5px",
    fontWeight: "500",
    backgroundColor: colors.bgSurface,
    color: colors.textPrimary,
    border: `1px solid ${colors.border}`,
    borderRadius: "8px",
    cursor: "pointer",
    boxShadow: shadows.buttonSecondary,
    transition: "all 0.14s ease",
  },
  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "9px 17px",
    fontSize: "13.5px",
    fontWeight: "500",
    backgroundColor: colors.primary,
    color: "#ffffff",
    border: `1px solid ${colors.primary}`,
    borderRadius: "8px",
    cursor: "pointer",
    boxShadow: shadows.buttonPrimary,
    transition: "background-color 0.14s ease, border-color 0.14s ease",
  },
  filterBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "16px",
    borderBottom: `1px solid ${colors.border}`,
    marginBottom: "18px",
  },
  tabsRow: {
    display: "flex",
    alignItems: "center",
    gap: "22px",
  },
  filterTab: {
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
    transition: "color 0.14s ease",
  },
  filterTabActive: {
    color: colors.textPrimary,
    fontWeight: "600",
    borderBottomColor: colors.primary,
  },
  sortBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 4px",
    fontSize: "13px",
    color: colors.textSecondary,
    backgroundColor: "transparent",
    border: "none",
    cursor: "pointer",
  },
  sortDropdown: {
    position: "absolute",
    top: "calc(100% + 4px)",
    right: 0,
    minWidth: "175px",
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
    borderRadius: "10px",
    boxShadow: shadows.card,
  },
  tableHeaderRow: {
    display: "grid",
    gridTemplateColumns: "minmax(210px, 2.2fr) minmax(120px, 1fr) minmax(125px, 1fr) minmax(105px, 0.9fr) minmax(95px, 0.85fr) minmax(115px, 0.85fr)",
    alignItems: "center",
    gap: "16px",
    padding: "13px 24px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    backgroundColor: colors.bgSubtle,
    borderTopLeftRadius: "10px",
    borderTopRightRadius: "10px",
  },
  colHeader: {
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.06em",
    color: colors.textMuted,
    textTransform: "uppercase",
  },
  tableRow: {
    display: "grid",
    gridTemplateColumns: "minmax(210px, 2.2fr) minmax(120px, 1fr) minmax(125px, 1fr) minmax(105px, 0.9fr) minmax(95px, 0.85fr) minmax(115px, 0.85fr)",
    alignItems: "center",
    gap: "16px",
    padding: "17px 24px",
    borderBottom: `1px solid ${colors.borderSubtle}`,
    cursor: "pointer",
    backgroundColor: colors.bgSurface,
  },
  tableRowLast: {
    borderBottom: "none",
    borderBottomLeftRadius: "10px",
    borderBottomRightRadius: "10px",
  },
  cellProject: {
    minWidth: 0,
  },
  projectName: {
    fontSize: "14.5px",
    fontWeight: "600",
    color: colors.textPrimary,
    lineHeight: 1.3,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  projectSubtitle: {
    marginTop: "3px",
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
  roleMaintainer: {
    fontSize: "13.5px",
    fontWeight: "600",
    color: colors.maintainerTeal,
  },
  roleContributor: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    fontSize: "13.5px",
    fontWeight: "400",
    color: colors.textSecondary,
  },
  roleDot: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: colors.contributorDot,
    flexShrink: 0,
  },
  joinCodePill: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "4px 9px",
    backgroundColor: colors.bgSubtle,
    border: `1px solid ${colors.border}`,
    borderRadius: "6px",
    fontFamily: fonts.mono,
    fontSize: "12px",
    fontWeight: "500",
    color: colors.textPrimary,
    letterSpacing: "0.02em",
    cursor: "pointer",
    transition: "all 0.14s ease",
  },
  joinCodePillCopied: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
    color: colors.success,
  },
  dashMuted: {
    color: colors.textPlaceholder,
    fontSize: "14px",
  },
  cellMembers: {
    fontSize: "13.5px",
    color: colors.textSecondary,
  },
  cellUpdated: {
    fontFamily: fonts.mono,
    fontSize: "12.5px",
    color: colors.textMuted,
  },
  cellActions: {
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: "12px",
  },
  openCta: {
    fontSize: "13px",
    fontWeight: "600",
    color: colors.primary,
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
    minWidth: "165px",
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
    borderRadius: "6px",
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
    color: colors.primary,
    fontWeight: "600",
  },
  emptyState: {
    backgroundColor: colors.bgSurface,
    border: `1px solid ${colors.border}`,
    borderRadius: "10px",
    padding: "44px 20px",
    textAlign: "center",
    boxShadow: shadows.card,
  },
  emptyText: {
    margin: 0,
    fontSize: "15px",
    fontWeight: "600",
    color: colors.textPrimary,
  },
  emptySubtext: {
    margin: "6px 0 0",
    fontSize: "13.5px",
    color: colors.textMuted,
  },
  errorBanner: {
    marginBottom: "18px",
    padding: "12px 14px",
    backgroundColor: colors.dangerBg,
    border: `1px solid ${colors.dangerBorder}`,
    borderRadius: "8px",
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
    borderRadius: "10px",
    boxShadow: shadows.card,
    minWidth: 0,
  },
  statIcon: {
    width: "38px",
    height: "38px",
    borderRadius: "9px",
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
    letterSpacing: "-0.02em",
    color: colors.textPrimary,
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
  emptyIcon: {
    width: "48px",
    height: "48px",
    margin: "0 auto 14px",
    borderRadius: "12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  emptyIconError: {
    color: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  emptyActions: {
    display: "flex",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: "10px",
    marginTop: "18px",
  },
  dialogOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 1300,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
    backgroundColor: "rgba(10, 18, 28, 0.45)",
    backdropFilter: "blur(2px)",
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
    borderRadius: "8px",
    boxShadow: "0 2px 5px rgba(220, 38, 38, 0.22)",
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
    color: "#F8FAFC",
    backgroundColor: "#132235",
    border: "1px solid rgba(255, 255, 255, 0.08)",
    borderRadius: "10px",
    boxShadow: "0 12px 28px rgba(10, 18, 28, 0.28)",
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
    color: "#94A3B8",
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
