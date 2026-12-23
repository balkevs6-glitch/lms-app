// Color Schema: "Meteorite Light — Mineral Alabaster, Light Gray & Obsidian"
// Pure neutral mineral palette derived from stony basalt & quartz:
// crisp white surfaces, darker-white / light-gray accents, neutral graphite borders,
// and obsidian ink. Zero warm brown tints.
// Includes a matching `darkTheme` preset ready for when dark mode is enabled.

export const lightTheme = {
  mode: "light",
  colors: {
    // Light Mineral-Gray Sidebar Tokens
    sidebarBgTop: "#FAFAFB",
    sidebarBgBottom: "#F1F2F4",
    sidebarBorder: "#E1E2E6",
    sidebarActiveBg: "#E6E7EB",
    sidebarActiveBorder: "#D0D2D7",
    sidebarHoverBg: "#EEEEF1",
    sidebarTextPrimary: "#151619",
    sidebarTextSecondary: "#45474D",
    sidebarIcon: "#6B6D75",
    sidebarSection: "#7C7E86",
    sidebarBadgeBg: "#E4E5E9",
    sidebarBadgeText: "#3A3C42",

    // Light Workspace Surfaces (Darker White / Light Gray & Pure White)
    bgCanvas: "#F2F3F5",      // Crisp darker-white / light-gray workspace canvas
    bgSurface: "#FFFFFF",     // Pure white elevated cards, table, modals, dropdowns
    bgSubtle: "#F6F6F8",      // Darker-white wash for table header, subtle chips, join-code pill
    bgHover: "#EDEEF1",       // Light-gray hover state
    bgActiveNav: "#E6E7EB",

    // Workspace Borders & Dividers
    border: "#DFE1E5",        // Fine mineral light-gray hairline
    borderSubtle: "#ECEEF1",  // Internal table row dividers
    borderStrong: "#C3C6CC",  // Hovered secondary borders

    // Dark Obsidian Top Header Tokens (high-contrast header over light workspace)
    headerBg: "#1D1F23",
    headerSurface: "#26292E",
    headerSurfaceHover: "#2E3239",
    headerBorder: "#383C44",
    headerBorderStrong: "#4C515C",
    headerText: "#F2F3F5",
    headerMuted: "#9BA0AA",
    headerAvatarBg: "#383C44",

    // Brand / Primary Accent (Meteorite Obsidian & Graphite)
    brandInk: "#111215",
    primary: "#1C1E22",       // Solid obsidian CTA (+ Create Project), active underline, focus anchor
    primaryHover: "#111216",  // Deep black hover
    primarySoft: "#EAEBEF",   // Darker-white / light-gray soft pill fill
    primaryRing: "rgba(28, 30, 34, 0.14)",

    // Neutral Mineral Role & Status Accents (Darker White / Light Gray & Mineral Jade)
    maintainerTeal: "#3A3D45",      // Dark mineral graphite text
    maintainerSoft: "#EAEBEF",      // Darker-white / light-gray pill bg
    maintainerBorder: "#D4D6DC",    // Clean light-gray pill border
    contributorDot: "#3D7A5E",      // Muted olivine / mineral jade dot
    contributorSoft: "#EDF5F0",     // Soft jade pill bg
    contributorBorder: "#CBE2D4",   // Soft jade pill border
    mineralPewter: "#565B64",       // Cool brushed silver-graphite
    mineralPewterSoft: "#EAEBEF",

    // Workspace Typography (Obsidian -> Basalt -> Volcanic Ash -> Silver Dust)
    textPrimary: "#151619",   // Headings, project names
    textSecondary: "#46484E", // Body text, member counts
    textMuted: "#686A72",     // Subtitles, column headers, timestamps
    textSection: "#7C7E86",
    textPlaceholder: "#8E9098",

    // Semantic Status
    success: "#2C6E4F",
    successBg: "#EDF7F2",
    successBorder: "#BFE0CE",

    danger: "#C53030",
    dangerHover: "#9B2C2C",
    dangerHoverBg: "#FDF2F2",
    dangerBg: "#FDF2F2",
    dangerBorder: "#F7D3D3",
    dangerText: "#9B2C2C",

    // Overlays & Toasts
    overlay: "rgba(20, 21, 24, 0.42)",
    toastBg: "#1B1D21",
    toastText: "#F5F5F7",
    toastBorder: "rgba(255, 255, 255, 0.10)",
    skeletonBase: "#E8E9ED",
    skeletonHighlight: "#F5F5F7",
  },

  fonts: {
    sans: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  },

  shadows: {
    card: "0 1px 2px rgba(20, 21, 24, 0.04), 0 1px 3px rgba(20, 21, 24, 0.02)",
    cardHover: "0 6px 18px rgba(20, 21, 24, 0.07), 0 1px 3px rgba(20, 21, 24, 0.04)",
    headerControl: "0 1px 3px rgba(0, 0, 0, 0.24)",
    buttonSecondary: "0 1px 2px rgba(20, 21, 24, 0.05)",
    buttonPrimary: "0 2px 6px rgba(20, 21, 24, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.08)",
    popover: "0 14px 32px rgba(20, 21, 24, 0.12), 0 2px 6px rgba(20, 21, 24, 0.05)",
    modal: "0 24px 56px rgba(20, 21, 24, 0.18), 0 4px 12px rgba(20, 21, 24, 0.06)",
  },
};

// Companion Meteorite Dark preset — kept ready for the upcoming dark mode toggle.
export const darkTheme = {
  mode: "dark",
  colors: {
    sidebarBgTop: "#131417",
    sidebarBgBottom: "#0E0F12",
    sidebarBorder: "#25272C",
    sidebarActiveBg: "#22242A",
    sidebarActiveBorder: "#343740",
    sidebarHoverBg: "#1B1D22",
    sidebarTextPrimary: "#F0F1F4",
    sidebarTextSecondary: "#B4B6BC",
    sidebarIcon: "#8B8E96",
    sidebarSection: "#72757E",
    sidebarBadgeBg: "#24262C",
    sidebarBadgeText: "#C7C8CE",

    bgCanvas: "#0F1013",
    bgSurface: "#17191D",
    bgSubtle: "#1D2026",
    bgHover: "#22252C",
    bgActiveNav: "#22242A",

    border: "#292C33",
    borderSubtle: "#21242A",
    borderStrong: "#3C404A",

    headerBg: "#131519",
    headerSurface: "#1E2127",
    headerSurfaceHover: "#262A32",
    headerBorder: "#30343E",
    headerBorderStrong: "#444956",
    headerText: "#F2F3F5",
    headerMuted: "#8F949E",
    headerAvatarBg: "#30343E",

    brandInk: "#F5F6F8",
    primary: "#E6E7EB",
    primaryHover: "#FFFFFF",
    primarySoft: "#25272E",
    primaryRing: "rgba(230, 231, 235, 0.18)",

    maintainerTeal: "#D0D3DA",
    maintainerSoft: "rgba(208, 211, 218, 0.12)",
    maintainerBorder: "rgba(208, 211, 218, 0.24)",
    contributorDot: "#5AB58A",
    contributorSoft: "rgba(90, 181, 138, 0.14)",
    contributorBorder: "rgba(90, 181, 138, 0.28)",
    mineralPewter: "#9A9FA9",
    mineralPewterSoft: "#22252C",

    textPrimary: "#F2F3F5",
    textSecondary: "#B8BAC0",
    textMuted: "#8C8F98",
    textSection: "#767982",
    textPlaceholder: "#666972",

    success: "#5AB58A",
    successBg: "rgba(90, 181, 138, 0.14)",
    successBorder: "rgba(90, 181, 138, 0.30)",

    danger: "#F87171",
    dangerHover: "#EF4444",
    dangerHoverBg: "rgba(248, 113, 113, 0.12)",
    dangerBg: "rgba(248, 113, 113, 0.12)",
    dangerBorder: "rgba(248, 113, 113, 0.28)",
    dangerText: "#FCA5A5",

    overlay: "rgba(0, 0, 0, 0.65)",
    toastBg: "#23262D",
    toastText: "#F2F3F5",
    toastBorder: "rgba(255, 255, 255, 0.10)",
    skeletonBase: "#1E2127",
    skeletonHighlight: "#272B33",
  },
  fonts: lightTheme.fonts,
  shadows: {
    card: "0 1px 3px rgba(0, 0, 0, 0.35)",
    cardHover: "0 8px 22px rgba(0, 0, 0, 0.45)",
    headerControl: "0 2px 6px rgba(0, 0, 0, 0.35)",
    buttonSecondary: "0 1px 2px rgba(0, 0, 0, 0.30)",
    buttonPrimary: "0 2px 8px rgba(0, 0, 0, 0.40)",
    popover: "0 16px 36px rgba(0, 0, 0, 0.55)",
    modal: "0 24px 60px rgba(0, 0, 0, 0.65)",
  },
};

export const theme = lightTheme;
export default theme;
