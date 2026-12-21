// Default Color Schema: "Midnight Navy, Ocean Teal & Brushed Chrome"
// High-contrast dark midnight sidebar + panoramic scenic top bar + crisp light workspace canvas.

export const theme = {
  colors: {
    // Light Cool-Slate Sidebar Tokens
    sidebarBgTop: "#FFFFFF",
    sidebarBgBottom: "#F1F5F9",
    sidebarBorder: "#E2E8F0",
    sidebarActiveBg: "#E6EEF5",
    sidebarActiveBorder: "#CBD8E6",
    sidebarHoverBg: "#EDF2F7",
    sidebarTextPrimary: "#0F172A",
    sidebarTextSecondary: "#334155",
    sidebarIcon: "#64748B",
    sidebarSection: "#7B8A9B",
    sidebarBadgeBg: "#E2E8F0",
    sidebarBadgeText: "#334155",

    // Light Workspace Surfaces
    bgCanvas: "#F5F7FA",      // Cool crisp off-white workspace canvas
    bgSurface: "#FFFFFF",     // Elevated table card, modals, dropdowns
    bgSubtle: "#F8FAFC",      // Table header, join-code pill
    bgHover: "#F1F5F9",       // Table row hover & dropdown item hover
    bgActiveNav: "#EEF2F6",

    // Workspace Borders & Dividers
    border: "#E2E8F0",        // Card, input, and button borders
    borderSubtle: "#EDF1F6",  // Internal table row dividers
    borderStrong: "#CBD5E1",  // Hovered secondary button borders

    // Brand / Primary Accent (Deep Steel Navy & Ocean Teal)
    brandInk: "#0F1B2B",
    primary: "#213F5C",       // Primary CTA (+ Create Project), active tab underline, focus ring
    primaryHover: "#183047",  // Primary CTA hover
    primarySoft: "#E9F0F7",   // Soft steel-blue highlight
    primaryRing: "rgba(33, 63, 92, 0.14)",

    // Role & Status Accents
    maintainerTeal: "#1E7387", // Maintainer role text
    contributorDot: "#44AD7E", // Contributor dot & sidebar maintainer class dot

    // Workspace Typography
    textPrimary: "#0F172A",   // Headings, project names
    textSecondary: "#475569", // Body text, member counts
    textMuted: "#64748B",     // Subtitles, column headers, timestamps
    textSection: "#8A94A0",
    textPlaceholder: "#94A3B8",

    // Semantic Status
    success: "#15803D",
    successBg: "#ECFDF3",
    successBorder: "#BBF7D0",

    danger: "#DC2626",
    dangerHoverBg: "#FEF2F2",
    dangerBg: "#FEF2F2",
    dangerBorder: "#FEE2E2",
    dangerText: "#991B1B",
  },

  fonts: {
    sans: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  },

  shadows: {
    card: "0 1px 3px rgba(15, 23, 42, 0.04)",
    headerControl: "0 4px 14px rgba(15, 29, 46, 0.10), 0 1px 2px rgba(15, 29, 46, 0.06)",
    buttonSecondary: "0 1px 2px rgba(15, 23, 42, 0.04)",
    buttonPrimary: "0 2px 5px rgba(33, 63, 92, 0.24)",
    popover: "0 14px 30px rgba(15, 23, 42, 0.14)",
    modal: "0 20px 50px rgba(15, 23, 42, 0.18)",
  },
};

export default theme;
