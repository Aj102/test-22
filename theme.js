/* ============================================================
   CFSI Student Portfolio - Site-wide color theme settings
   ============================================================ */
(function () {
    "use strict";

    if (window.__cfsiThemeLoaded) return;
    window.__cfsiThemeLoaded = true;

    const STORAGE_KEY = "cfsi_theme";
    const DEFAULT_THEME = "blue";
    const THEMES = [
        { id: "blue", label: "School Blue" },
        { id: "white", label: "White" },
        { id: "black", label: "Black" },
        { id: "red", label: "Red" },
        { id: "pink", label: "Pink" },
        { id: "green", label: "Green" },
        { id: "yellow", label: "Yellow" },
        { id: "orange", label: "Orange" },
        { id: "purple", label: "Purple" },
        { id: "teal", label: "Teal" }
    ];
    const THEME_IDS = new Set(THEMES.map(theme => theme.id));
    const AUTH_PAGE_CLASSES = ["page-login", "page-signup", "page-signup1", "page-parent-signup", "page-teacher-signup"];

    const MODE_KEY = "cfsi_theme_mode";
    const DEFAULT_MODE = "system";
    const MODES = [
        { id: "system", label: "System", icon: "fa-circle-half-stroke" },
        { id: "light", label: "Light", icon: "fa-sun" },
        { id: "dark", label: "Dark", icon: "fa-moon" }
    ];
    const MODE_IDS = new Set(MODES.map(mode => mode.id));
    const darkQuery = typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const COLOR_RULES = [
        ["#0c5cbe", "--brand"],
        ["#1360ab", "--brand"],
        ["#21527d", "--brand"],
        ["#0a4d9e", "--brand-dark"],
        ["#094694", "--brand-dark"],
        ["#0b2545", "--ink"],
        ["#dc9e24", "--accent"],
        ["#f7f0dd", "--cream"],
        ["#f2ecca", "--cream"],
        ["#fef3c7", "--accent-soft"],
        ["#eff6ff", "--tint"],
        ["#dbeafe", "--tint-2"],
        ["#bfdbfe", "--tint-border"],
        ["#93c5fd", "--tint-border"],
        ["#60a5fa", "--brand-light"],
        ["#3b82f6", "--brand-light"],
        ["#2563eb", "--brand-light"],
        ["#1d4ed8", "--brand-light"],
        ["#f8fafc", "--surface-2"],
        ["#fafafa", "--surface-2"],
        ["#f1f5f9", "--surface-3"],
        ["#e2e8f0", "--border"],
        ["#cbd5e1", "--border-strong"],
        ["#0f172a", "--text"],
        ["#334155", "--text-soft"],
        ["#475569", "--text-soft"],
        ["#64748b", "--text-muted"],
        ["#94a3b8", "--text-faint"]
    ].flatMap(([hex, token]) => {
        const channels = hex.slice(1).match(/.{2}/g).map(value => parseInt(value, 16));
        const rgbPattern = "rgb\\(\\s*" + channels.join("\\s*,\\s*") + "\\s*\\)";
        return [
            [new RegExp(hex + "(?![0-9a-fA-F])", "gi"), "var(" + token + ")"],
            [new RegExp(rgbPattern, "gi"), "var(" + token + ")"]
        ];
    });

    let lastFocused = null;
    let currentUserRole = "";

    const TUTORIALS = {
        student: {
            label: "Student",
            icon: "fa-user-graduate",
            subtitle: "Student Portfolio & Academic Hub",
            intro: "Build your Senior High School portfolio, organize project files, share your work with teachers, parents, and visitors, and track reviews.",
            navigation: [
                {
                    icon: "fa-house",
                    label: "Home",
                    where: "Top Bar",
                    desc: "Go back to the main landing page where you can search learners and browse Featured Student Portfolios."
                },
                {
                    icon: "fa-bell",
                    label: "Notification",
                    where: "Top Bar",
                    desc: "Check alerts when a teacher rates or comments on your work, or when a parent sends a link request. Click Mark all read to clear unread badges."
                },
                {
                    icon: "fa-id-card",
                    label: "My Portfolio",
                    where: "Navigation Tab",
                    desc: "Your main dashboard with your Student Profile, Completion Status meter, Parent Access, Portfolio QR, and 4 Featured Project slots."
                },
                {
                    icon: "fa-users-viewfinder",
                    label: "Community Showcase",
                    where: "Navigation Tab",
                    desc: "Explore public student works by grade, strand, subject, or term, open multi-file bundles, and star-rate classmates' projects."
                },
                {
                    icon: "fa-folder-open",
                    label: "My Projects",
                    where: "Navigation Tab",
                    desc: "Your personal 50 MB archive for uploading documents, images, videos, live web links, and Microsoft Teams artifacts."
                },
                {
                    icon: "fa-circle-info",
                    label: "About",
                    where: "Navigation Tab",
                    desc: "Read about the CFSI Student Portfolio, school philosophy, mission, vision, core values, and project team."
                },
                {
                    icon: "fa-gear",
                    label: "Settings",
                    where: "Top Bar",
                    desc: "Switch Light, Dark, or System mode, pick a color theme, review your Recent Activities log, open this guide, or Log out."
                }
            ],
            actions: [
                {
                    icon: "fa-camera",
                    button: "Photo / Profile Avatar",
                    where: "My Portfolio",
                    steps: "Click your profile photo or the Photo button to view your picture full size, upload a new photo, or remove your current picture."
                },
                {
                    icon: "fa-pencil",
                    button: "View Profile, Edit Profile & Update Introduction",
                    where: "My Portfolio",
                    steps: "Review your school details, update your personal info, or write a short bio so your Completion Status reaches 100%."
                },
                {
                    icon: "fa-qrcode",
                    button: "Share Portfolio QR",
                    where: "My Portfolio / Community / My Projects",
                    steps: "Generate a scannable QR code and public link so guests can view your public projects without signing in, or click Save QR PNG."
                },
                {
                    icon: "fa-user-shield",
                    button: "Parent Access",
                    where: "My Portfolio",
                    steps: "Copy your Parent Link Code to give to your parent/guardian, then Approve or Decline incoming link requests."
                },
                {
                    icon: "fa-cloud-arrow-up",
                    button: "Upload Featured Project (Slots 1–4)",
                    where: "My Portfolio",
                    steps: "Click Upload Featured Project or an empty Add Photo slot to add up to 4 highlighted works with captions. Use Reviews to read teacher feedback or Delete to remove one."
                },
                {
                    icon: "fa-folder-plus",
                    button: "Archive Item",
                    where: "My Projects",
                    steps: "Click Archive Item to upload files, live links, or Teams links, add subject, skills, #tags, guided reflections, and choose visibility (Private, Teachers Only, Parents & Family, or Public)."
                }
            ]
        },
        teacher: {
            label: "Teacher",
            icon: "fa-chalkboard-user",
            subtitle: "Teacher Review Desk",
            intro: "Review Senior High School student portfolios, filter works by grade, strand, and section, preview files, and leave star ratings with feedback.",
            navigation: [
                {
                    icon: "fa-house",
                    label: "Home",
                    where: "Top Bar",
                    desc: "Visit the main portal landing page to search learners and browse Featured Student Portfolios across the school."
                },
                {
                    icon: "fa-star",
                    label: "Review Desk",
                    where: "Navigation Tab",
                    desc: "Your primary workspace for inspecting posted student projects and featured works, giving 1–5 star ratings, and leaving comments."
                },
                {
                    icon: "fa-circle-info",
                    label: "About",
                    where: "Navigation Tab",
                    desc: "Learn about the CFSI Student Portfolio system, school mission, vision, core values, and development team."
                },
                {
                    icon: "fa-gear",
                    label: "Settings",
                    where: "Top Bar",
                    desc: "Change between Light, Dark, or System mode, switch accent colors, open this tutorial, or Log out of your account."
                }
            ],
            actions: [
                {
                    icon: "fa-layer-group",
                    button: "Posted Projects & Featured Works Tabs",
                    where: "Review Desk Toolbar",
                    steps: "Switch between Posted Projects (full student project uploads shared with teachers/public) and Featured Works (students' 4 highlighted showcase photos)."
                },
                {
                    icon: "fa-filter",
                    button: "Search & Class Filters",
                    where: "Review Desk Toolbar",
                    steps: "Type a student name, project title, or subject in Search. On Posted Projects, narrow down students by Grade (11/12), Strand (ABM, HUMSS, ICT), and Section."
                },
                {
                    icon: "fa-star-half-stroke",
                    button: "Rate & Comment on Student Work",
                    where: "Project / Featured Cards",
                    steps: "Click any card to open the Review Modal, preview images, documents, or live links, pick 1 to 5 stars, write optional feedback, and save—students receive a notification."
                },
                {
                    icon: "fa-camera",
                    button: "Profile Avatar & Name Button",
                    where: "Review Desk Toolbar",
                    steps: "Click your avatar and name next to the search bar to View Photo, Choose Another Photo, or Remove Photo."
                },
                {
                    icon: "fa-chart-simple",
                    button: "Summary Counters",
                    where: "Top Banner",
                    steps: "Quickly see the total number of Posted Projects, Featured Works, and Ratings Given from your desk."
                }
            ]
        },
        parent: {
            label: "Parent",
            icon: "fa-user-shield",
            subtitle: "Parent Portal",
            intro: "Connect securely with your child using their Parent Link Code, view their approved shared projects, and encourage their progress with star ratings.",
            navigation: [
                {
                    icon: "fa-house",
                    label: "Home",
                    where: "Top Bar",
                    desc: "Return to the main CFSI landing page to view public featured student portfolios and search learners."
                },
                {
                    icon: "fa-children",
                    label: "Parent Portal (My Children)",
                    where: "Main Workspace",
                    desc: "Your home dashboard showing linked children, pending link requests, and all projects your child shared with parents or the public."
                },
                {
                    icon: "fa-gear",
                    label: "Settings",
                    where: "Top Bar",
                    desc: "Switch between Light, Dark, or System mode, choose your preferred accent color, open this tutorial, or Log out."
                }
            ],
            actions: [
                {
                    icon: "fa-link",
                    button: "Parent Link Code & Send",
                    where: "Connect a Child Panel",
                    steps: "Ask your child to open My Portfolio → Parent Access and share their Parent Link Code. Type the code in the box and click Send."
                },
                {
                    icon: "fa-hourglass-half",
                    button: "Requests Status List",
                    where: "Connect a Child Panel",
                    steps: "Monitor pending link requests here until your child clicks Approve inside their Student Dashboard."
                },
                {
                    icon: "fa-eye",
                    button: "Child Project Items",
                    where: "Your Children Panel",
                    steps: "Once approved, click any listed project under your child's card to open the preview window, inspect files or Open Live / Open File links."
                },
                {
                    icon: "fa-star",
                    button: "Star Rating",
                    where: "Project Preview Modal",
                    steps: "Inside any project preview, click 1 to 5 stars under Rate this student's work to celebrate and rate your child's output."
                },
                {
                    icon: "fa-link-slash",
                    button: "Unlink",
                    where: "Child Card Header",
                    steps: "Click Unlink on a child's card anytime if you want to remove access to that student's linked portfolio."
                }
            ]
        }
    };

    function detectRoleSync(user, profile) {
        const fromProfile = profile && profile.role;
        const fromMeta = user && user.user_metadata && user.user_metadata.role;
        const fromCache = typeof window.getCachedRole === "function" ? window.getCachedRole() : "";
        let role = fromProfile || fromMeta || fromCache || "";

        if (!role && document.body) {
            const cls = document.body.classList;
            if (cls.contains("page-parent") || cls.contains("parent-view") || document.body.dataset.aboutRole === "parent") {
                role = "parent";
            } else if (cls.contains("page-teacher") || cls.contains("teacher-view") || document.body.dataset.aboutRole === "teacher") {
                role = "teacher";
            } else if (cls.contains("page-admin") || cls.contains("admin-view")) {
                role = "admin";
            } else if (cls.contains("page-welcome") || cls.contains("page-projects")) {
                role = "student";
            }
        }
        return role;
    }

    function applyColorTokens(text) {
        if (!text || (text.indexOf("#") === -1 && !/rgb\(/i.test(text))) return text;
        return COLOR_RULES.reduce(
            (value, [pattern, replacement]) => value.replace(pattern, replacement),
            text
        );
    }

    function themeInlineElement(element) {
        const current = element.getAttribute("style");
        if (!current) return;
        const next = applyColorTokens(current);
        if (next !== current) element.setAttribute("style", next);
    }

    function themeInlineStyles(root) {
        if (!root) return;
        if (root.nodeType === 1 && root.hasAttribute("style")) themeInlineElement(root);
        if (root.querySelectorAll) root.querySelectorAll("[style]").forEach(themeInlineElement);
    }

    function themeStyleBlocks() {
        document.querySelectorAll("style").forEach(element => {
            if (element.dataset.cfsiThemed === "true") return;
            const current = element.textContent;
            const next = applyColorTokens(current);
            if (next !== current) element.textContent = next;
            element.dataset.cfsiThemed = "true";
        });
    }

    function readSavedTheme() {
        try {
            return localStorage.getItem(STORAGE_KEY);
        } catch (error) {
            return null;
        }
    }

    function saveTheme(id) {
        try {
            localStorage.setItem(STORAGE_KEY, id);
        } catch (error) {
            /* Private mode or storage disabled: the theme still applies for this visit. */
        }
    }

    function readSavedMode() {
        try {
            return localStorage.getItem(MODE_KEY);
        } catch (error) {
            return null;
        }
    }

    function saveMode(id) {
        try {
            localStorage.setItem(MODE_KEY, id);
        } catch (error) {
            /* The selected mode still applies when storage is unavailable. */
        }
    }

    function normalizeMode(id) {
        return MODE_IDS.has(id) ? id : DEFAULT_MODE;
    }

    function resolveMode(id) {
        const mode = normalizeMode(id);
        if (mode === "system") return darkQuery && darkQuery.matches ? "dark" : "light";
        return mode;
    }

    function modeLabel(id) {
        const found = MODES.find(mode => mode.id === id);
        return found ? found.label : "System";
    }

    function normalizeTheme(id) {
        return THEME_IDS.has(id) ? id : DEFAULT_THEME;
    }

    function themeLabel(id) {
        const found = THEMES.find(theme => theme.id === id);
        return found ? found.label : "School Blue";
    }

    const initialTheme = normalizeTheme(readSavedTheme());
    const initialMode = normalizeMode(readSavedMode());
    document.documentElement.setAttribute("data-theme", initialTheme);
    document.documentElement.setAttribute("data-theme-mode", initialMode);
    document.documentElement.setAttribute("data-mode", resolveMode(initialMode));

    function updateMetaColor() {
        let meta = document.querySelector('meta[name="theme-color"]');
        if (!meta) {
            meta = document.createElement("meta");
            meta.setAttribute("name", "theme-color");
            document.head.appendChild(meta);
        }

        const styles = getComputedStyle(document.documentElement);
        const mode = document.documentElement.getAttribute("data-mode");
        const color = styles.getPropertyValue(mode === "dark" ? "--app-bg" : "--brand").trim();
        if (color) meta.setAttribute("content", color);
    }

    function updateOptions(theme) {
        document.querySelectorAll(".cfsi-theme-option").forEach(option => {
            option.setAttribute("aria-checked", String(option.dataset.theme === theme));
        });
    }

    function updateModeOptions(mode) {
        document.querySelectorAll(".cfsi-mode-option").forEach(option => {
            option.setAttribute("aria-checked", String(option.dataset.mode === mode));
        });
    }

    function updateSettingsButton(mode) {
        const button = document.getElementById("cfsiThemeBtn");
        if (!button) return;
        const label = modeLabel(mode) + " appearance";
        button.title = label;
        button.setAttribute("aria-label", label);
    }

    function applyMode(id, options) {
        const settings = options || {};
        const mode = normalizeMode(id);
        const resolved = resolveMode(mode);

        document.documentElement.setAttribute("data-theme-mode", mode);
        document.documentElement.setAttribute("data-mode", resolved);

        if (settings.persist !== false) saveMode(mode);

        updateModeOptions(mode);
        updateSettingsButton(mode);
        updateMetaColor();

        const status = document.getElementById("cfsiThemeStatus");
        if (status && settings.announceText) status.textContent = settings.announceText;
    }

    function applyTheme(id, options) {
        const settings = options || {};
        const theme = normalizeTheme(id);

        document.documentElement.setAttribute("data-theme", theme);

        if (settings.persist !== false) saveTheme(theme);

        updateOptions(theme);
        updateMetaColor();

        const status = document.getElementById("cfsiThemeStatus");
        if (status && settings.announceText) status.textContent = settings.announceText;
    }

    function buildSettingsButton() {
        const button = document.createElement("button");
        button.type = "button";
        button.id = "cfsiThemeBtn";
        button.className = "cfsi-theme-btn";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", "cfsiThemeModal");
        button.title = "Appearance settings";
        button.innerHTML =
            '<i class="fa-solid fa-gear" aria-hidden="true"></i><span>Settings</span>';
        button.addEventListener("click", openModal);
        return button;
    }

    function mountSettingsButton() {
        if (document.getElementById("cfsiThemeBtn")) return;
        if (AUTH_PAGE_CLASSES.some(name => document.body.classList.contains(name))) return;

        const button = buildSettingsButton();
        const homeGroup = document.getElementById("hp");
        if (homeGroup) {
            homeGroup.appendChild(button);
            return;
        }

        const landingNav = document.querySelector(".navbar .nav");
        if (landingNav) {
            landingNav.appendChild(button);
            return;
        }

        const sharedHeader = document.querySelector(".shared-header");
        if (sharedHeader) {
            sharedHeader.appendChild(button);
            return;
        }

        button.classList.add("cfsi-theme-floating");
        document.body.appendChild(button);
    }

    function buildModal() {
        if (document.getElementById("cfsiThemeModal")) return;

        const wrapper = document.createElement("div");
        wrapper.id = "cfsiThemeModal";
        wrapper.className = "cfsi-theme-modal";
        wrapper.setAttribute("aria-hidden", "true");
        wrapper.innerHTML = [
            '<div class="cfsi-theme-backdrop" data-cfsi-close></div>',
            '<div class="cfsi-theme-dialog" role="dialog" aria-modal="true" aria-labelledby="cfsiThemeTitle" aria-describedby="cfsiThemeDesc">',
            '  <div class="cfsi-theme-head">',
            '    <div>',
            '      <h2 id="cfsiThemeTitle">Settings</h2>',
            '      <p id="cfsiThemeDesc">Choose light, dark, or match your device, or pick an accent color.</p>',
            '    </div>',
            '    <button type="button" class="cfsi-theme-close" data-cfsi-close aria-label="Close settings">&times;</button>',
            '  </div>',
            '  <div class="cfsi-settings-section">',
            '    <h3>Appearance</h3>',
            '    <div class="cfsi-mode-grid" role="radiogroup" aria-label="Appearance mode"></div>',
            '  </div>',
            '  <div class="cfsi-settings-section">',
            '    <h3>Accent color</h3>',
            '    <div class="cfsi-theme-grid" role="radiogroup" aria-label="Color themes"></div>',
            '  </div>',
            '  <div class="cfsi-settings-section cfsi-activity-section" id="cfsiActivitySection" hidden>',
            '    <h3>Recent Activities</h3>',
            '    <button type="button" id="cfsiActivityToggleBtn" class="cfsi-activity-toggle" aria-expanded="false" aria-controls="cfsiActivityPanel">',
            '      <span class="cfsi-activity-toggle-main">',
            '        <i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i><span>Recent Activities</span>',
            '      </span>',
            '      <i class="fa-solid fa-chevron-down cfsi-activity-chevron" aria-hidden="true"></i>',
            '    </button>',
            '    <div id="cfsiActivityPanel" class="cfsi-activity-panel" hidden>',
            '      <div id="cfsiRecentActivityCard" class="cfsi-activity-card" role="region" aria-label="Recent Activity">',
            '        <div class="cfsi-activity-card-head">Recent Activity</div>',
            '        <div id="cfsiActivityList" class="cfsi-activity-list">',
            '          <div class="no-activity-msg">No recent actions logged yet.</div>',
            '        </div>',
            '      </div>',
            '    </div>',
            '  </div>',
            '  <div class="cfsi-theme-foot">',
            '    <div class="cfsi-theme-foot-actions">',
            '      <div class="cfsi-theme-foot-left">',
            '        <button type="button" id="cfsiHelpBtn" class="cfsi-help-btn" title="Portal Navigation & Button Tutorial" aria-label="Open navigation and button tutorial" aria-haspopup="dialog" aria-controls="cfsiTutorialModal">',
            '          <i class="fa-solid fa-question" aria-hidden="true"></i>',
            '        </button>',
            '        <button type="button" id="cfsiThemeReset">Reset to school blue</button>',
            '      </div>',
            '      <button type="button" id="cfsiLogoutBtn" class="cfsi-logout-btn" hidden>',
            '        <i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i><span>Log out</span>',
            '      </button>',
            '    </div>',
            '    <span id="cfsiThemeStatus" role="status" aria-live="polite"></span>',
            '  </div>',
            '</div>'
        ].join("");

        document.body.appendChild(wrapper);

        const modeGrid = wrapper.querySelector(".cfsi-mode-grid");
        MODES.forEach(mode => {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "cfsi-mode-option";
            option.dataset.mode = mode.id;
            option.setAttribute("role", "radio");
            option.setAttribute("aria-checked", "false");
            option.innerHTML =
                '<i class="fa-solid ' + mode.icon + '" aria-hidden="true"></i><span>' + mode.label + "</span>";
            option.addEventListener("click", () => {
                applyMode(mode.id, {
                    persist: true,
                    announceText: mode.id === "system"
                        ? "Appearance now follows your device setting."
                        : mode.label + " mode applied."
                });
            });
            modeGrid.appendChild(option);
        });

        const grid = wrapper.querySelector(".cfsi-theme-grid");
        THEMES.forEach(theme => {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "cfsi-theme-option";
            option.dataset.theme = theme.id;
            option.setAttribute("role", "radio");
            option.setAttribute("aria-checked", "false");
            option.innerHTML =
                '<span class="cfsi-swatch" aria-hidden="true"></span><span>' + theme.label + "</span>";
            option.addEventListener("click", () => {
                applyTheme(theme.id, {
                    persist: true,
                    announceText: theme.label + " theme applied."
                });
            });
            grid.appendChild(option);
        });

        [modeGrid, grid].forEach(group => {
            group.addEventListener("keydown", event => {
                const options = Array.from(group.querySelectorAll('[role="radio"]'));
                const currentIndex = options.indexOf(document.activeElement);
                if (currentIndex < 0) return;

                let nextIndex = null;
                if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                    nextIndex = (currentIndex + 1) % options.length;
                } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                    nextIndex = (currentIndex - 1 + options.length) % options.length;
                } else if (event.key === "Home") {
                    nextIndex = 0;
                } else if (event.key === "End") {
                    nextIndex = options.length - 1;
                }

                if (nextIndex !== null) {
                    event.preventDefault();
                    options[nextIndex].focus();
                }
            });
        });

        wrapper.querySelectorAll("[data-cfsi-close]").forEach(element => {
            element.addEventListener("click", closeModal);
        });

        wrapper.querySelector("#cfsiThemeReset").addEventListener("click", () => {
            applyTheme(DEFAULT_THEME, {
                persist: true,
                announceText: "School Blue theme restored."
            });
        });

        const helpBtn = wrapper.querySelector("#cfsiHelpBtn");
        if (helpBtn) helpBtn.addEventListener("click", openTutorialModal);

        const logoutBtn = wrapper.querySelector("#cfsiLogoutBtn");
        if (logoutBtn) logoutBtn.addEventListener("click", handleLogout);

        const activityBtn = wrapper.querySelector("#cfsiActivityToggleBtn");
        if (activityBtn) activityBtn.addEventListener("click", toggleActivityPanel);

        wrapper.addEventListener("keydown", trapFocus);
    }

    function applyRoleVisibility(isLoggedIn, role) {
        const logoutBtn = document.getElementById("cfsiLogoutBtn");
        const activitySection = document.getElementById("cfsiActivitySection");
        const activityPanel = document.getElementById("cfsiActivityPanel");
        const activityToggle = document.getElementById("cfsiActivityToggleBtn");
        const desc = document.getElementById("cfsiThemeDesc");

        const isStudent = !!isLoggedIn && role === "student";

        if (logoutBtn) logoutBtn.hidden = !isLoggedIn;
        if (activitySection) activitySection.hidden = !isStudent;
        if (!isStudent) {
            if (activityPanel) activityPanel.hidden = true;
            if (activityToggle) activityToggle.setAttribute("aria-expanded", "false");
        }
        if (desc) {
            desc.textContent = isStudent
                ? "Choose light, dark, or match your device, pick an accent color, or view your recent activities."
                : "Choose light, dark, or match your device, or pick an accent color.";
        }
    }

    async function refreshAccountSection() {
        const logoutBtn = document.getElementById("cfsiLogoutBtn");
        const activitySection = document.getElementById("cfsiActivitySection");
        if (!logoutBtn && !activitySection) return;

        const syncRole = detectRoleSync();
        if (syncRole) currentUserRole = syncRole;

        if (typeof window.getUser !== "function") {
            applyRoleVisibility(false, syncRole);
            return;
        }

        try {
            const user = await window.getUser();
            if (!user) {
                currentUserRole = "";
                applyRoleVisibility(false, "");
                return;
            }

            let role = detectRoleSync(user);
            if (!role && typeof window.getMyProfile === "function") {
                const profile = await window.getMyProfile();
                role = detectRoleSync(user, profile);
            }
            currentUserRole = role;
            applyRoleVisibility(true, role);
        } catch (error) {
            currentUserRole = "";
            applyRoleVisibility(false, "");
        }
    }

    async function handleLogout() {
        if (typeof window.logoutAccount !== "function") return;

        const button = document.getElementById("cfsiLogoutBtn");
        if (button) button.disabled = true;

        try {
            await window.logoutAccount();
            window.location.replace("login.html");
        } catch (error) {
            if (button) button.disabled = false;
            const status = document.getElementById("cfsiThemeStatus");
            if (status) status.textContent = (error && error.message) || "Could not log out. Please try again.";
        }
    }

    function cfsiEsc(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    async function loadModalActivities() {
        const list = document.getElementById("cfsiActivityList");
        if (!list) return;

        if (typeof window.getUser !== "function" || typeof sb === "undefined") {
            list.innerHTML = '<div class="no-activity-msg">Activity log is unavailable here.</div>';
            return;
        }

        try {
            const user = await window.getUser();
            if (!user) {
                list.innerHTML = '<div class="no-activity-msg">Sign in to see your activity.</div>';
                return;
            }

            const { data, error } = await sb.from("activities")
                .select("*")
                .eq("user_id", user.id)
                .order("created_at", { ascending: false })
                .limit(20);

            if (error) throw error;

            if (!data || data.length === 0) {
                list.innerHTML = '<div class="no-activity-msg">No recent actions logged yet.</div>';
                return;
            }

            list.innerHTML = data.map(act => {
                const d = new Date(act.created_at);
                const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
                    ", " + d.toLocaleDateString([], { month: "short", day: "numeric" });
                return (
                    '<div class="activity-item">' +
                        '<div class="activity-icon-badge"><i class="' + cfsiEsc(act.icon) + '"></i></div>' +
                        '<div class="activity-details">' +
                            '<div class="activity-title">' + cfsiEsc(act.title) + '</div>' +
                            '<div class="activity-desc">' + cfsiEsc(act.descr) + '</div>' +
                            '<div class="activity-time">' + cfsiEsc(time) + '</div>' +
                        '</div>' +
                    '</div>'
                );
            }).join("");
        } catch (error) {
            console.error("Could not load recent activity:", error);
            list.innerHTML = '<div class="no-activity-msg">Could not load recent activity.</div>';
        }
    }

    async function toggleActivityPanel() {
        const panel = document.getElementById("cfsiActivityPanel");
        const btn = document.getElementById("cfsiActivityToggleBtn");
        if (!panel || !btn) return;

        const willShow = panel.hidden;
        panel.hidden = !willShow;
        btn.setAttribute("aria-expanded", willShow ? "true" : "false");

        if (willShow) {
            const list = document.getElementById("cfsiActivityList");
            if (list) list.innerHTML = '<div class="no-activity-msg">Loading recent activity...</div>';
            await loadModalActivities();
            const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            panel.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
        }
    }

    window.cfsiRefreshModalActivities = async function () {
        const panel = document.getElementById("cfsiActivityPanel");
        if (panel && !panel.hidden) {
            await loadModalActivities();
        }
    };

    function buildTutorialModal() {
        if (document.getElementById("cfsiTutorialModal")) return;

        const modal = document.createElement("div");
        modal.id = "cfsiTutorialModal";
        modal.className = "cfsi-tutorial-modal";
        modal.setAttribute("aria-hidden", "true");
        modal.innerHTML = [
            '<div class="cfsi-theme-backdrop" data-cfsi-tutorial-close></div>',
            '<div class="cfsi-tutorial-dialog" role="dialog" aria-modal="true" aria-labelledby="cfsiTutorialTitle" aria-describedby="cfsiTutorialRoleNote">',
            '  <div class="cfsi-tutorial-head">',
            '    <div>',
            '      <h2 id="cfsiTutorialTitle"><i class="fa-solid fa-circle-question" aria-hidden="true"></i><span>Portal Navigation &amp; Tutorial</span></h2>',
            '      <p id="cfsiTutorialRoleNote">Learn how to navigate pages and use buttons across the system.</p>',
            '    </div>',
            '    <button type="button" class="cfsi-theme-close" data-cfsi-tutorial-close aria-label="Close tutorial">&times;</button>',
            '  </div>',
            '  <div class="cfsi-tutorial-tabs" role="tablist" aria-label="Select user role guide"></div>',
            '  <div id="cfsiTutorialBody" class="cfsi-tutorial-body"></div>',
            '  <div class="cfsi-tutorial-foot">',
            '    <button type="button" id="cfsiTutorialBackBtn" class="cfsi-tut-back-btn">',
            '      <i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>Back to Settings</span>',
            '    </button>',
            '    <button type="button" id="cfsiTutorialDoneBtn" class="cfsi-tut-done-btn" data-cfsi-tutorial-close>',
            '      <span>Got it</span>',
            '    </button>',
            '  </div>',
            '</div>'
        ].join("");

        document.body.appendChild(modal);

        const tabsContainer = modal.querySelector(".cfsi-tutorial-tabs");
        ["student", "teacher", "parent"].forEach(roleKey => {
            const spec = TUTORIALS[roleKey];
            const tab = document.createElement("button");
            tab.type = "button";
            tab.className = "cfsi-tutorial-tab";
            tab.dataset.role = roleKey;
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-selected", "false");
            tab.innerHTML =
                '<i class="fa-solid ' + spec.icon + '" aria-hidden="true"></i>' +
                '<span>' + spec.label + '</span>' +
                '<span class="cfsi-tutorial-you-badge" hidden>You</span>';
            tab.addEventListener("click", () => renderTutorialRole(roleKey));
            tabsContainer.appendChild(tab);
        });

        tabsContainer.addEventListener("keydown", event => {
            const tabs = Array.from(tabsContainer.querySelectorAll('[role="tab"]'));
            const currentIndex = tabs.indexOf(document.activeElement);
            if (currentIndex < 0) return;

            let nextIndex = null;
            if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                nextIndex = (currentIndex + 1) % tabs.length;
            } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            } else if (event.key === "Home") {
                nextIndex = 0;
            } else if (event.key === "End") {
                nextIndex = tabs.length - 1;
            }

            if (nextIndex !== null) {
                event.preventDefault();
                tabs[nextIndex].focus();
                renderTutorialRole(tabs[nextIndex].dataset.role);
            }
        });

        modal.querySelectorAll("[data-cfsi-tutorial-close]").forEach(el => {
            el.addEventListener("click", () => closeTutorialModal(false));
        });

        const backBtn = modal.querySelector("#cfsiTutorialBackBtn");
        if (backBtn) {
            backBtn.addEventListener("click", () => closeTutorialModal(true));
        }

        modal.addEventListener("keydown", event => {
            if (event.key !== "Tab") return;
            const focusable = Array.from(
                modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
            ).filter(element => !element.disabled && element.offsetParent !== null);

            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
    }

    function defaultTutorialRole() {
        const role = currentUserRole || detectRoleSync();
        if (role === "teacher" || role === "parent" || role === "student") return role;
        return "student";
    }

    function renderTutorialRole(roleKey) {
        const key = TUTORIALS[roleKey] ? roleKey : "student";
        const spec = TUTORIALS[key];
        const activeAccountRole = currentUserRole || detectRoleSync();
        const modal = document.getElementById("cfsiTutorialModal");
        if (!modal) return;

        modal.querySelectorAll(".cfsi-tutorial-tab").forEach(tab => {
            const isSelected = tab.dataset.role === key;
            tab.setAttribute("aria-selected", String(isSelected));
            const youBadge = tab.querySelector(".cfsi-tutorial-you-badge");
            if (youBadge) {
                youBadge.hidden = !(activeAccountRole && tab.dataset.role === activeAccountRole);
            }
        });

        const note = document.getElementById("cfsiTutorialRoleNote");
        if (note) {
            if (activeAccountRole && TUTORIALS[activeAccountRole]) {
                note.textContent = "Showing the " + spec.label + " guide. Your signed-in account is " + TUTORIALS[activeAccountRole].label + ".";
            } else {
                note.textContent = "Choose Student, Teacher, or Parent to learn how navigation and buttons work.";
            }
        }

        const body = document.getElementById("cfsiTutorialBody");
        if (!body) return;

        const navCards = spec.navigation.map(item => (
            '<div class="cfsi-tut-card">' +
                '<div class="cfsi-tut-card-head">' +
                    '<span class="cfsi-tut-icon"><i class="fa-solid ' + cfsiEsc(item.icon) + '" aria-hidden="true"></i></span>' +
                    '<div class="cfsi-tut-card-title">' +
                        '<strong>' + cfsiEsc(item.label) + '</strong>' +
                        '<span class="cfsi-tut-where">' + cfsiEsc(item.where) + '</span>' +
                    '</div>' +
                '</div>' +
                '<p>' + cfsiEsc(item.desc) + '</p>' +
            '</div>'
        )).join("");

        const actionCards = spec.actions.map((item, index) => (
            '<div class="cfsi-tut-step">' +
                '<div class="cfsi-tut-step-badge">' + (index + 1) + '</div>' +
                '<div class="cfsi-tut-step-content">' +
                    '<div class="cfsi-tut-step-title">' +
                        '<i class="fa-solid ' + cfsiEsc(item.icon) + '" aria-hidden="true"></i>' +
                        '<strong>' + cfsiEsc(item.button) + '</strong>' +
                        '<span class="cfsi-tut-where">' + cfsiEsc(item.where) + '</span>' +
                    '</div>' +
                    '<p>' + cfsiEsc(item.steps) + '</p>' +
                '</div>' +
            '</div>'
        )).join("");

        body.innerHTML = [
            '<div class="cfsi-tut-intro">',
            '  <div class="cfsi-tut-intro-icon"><i class="fa-solid ' + cfsiEsc(spec.icon) + '" aria-hidden="true"></i></div>',
            '  <div>',
            '    <h3>' + cfsiEsc(spec.label) + ' &mdash; ' + cfsiEsc(spec.subtitle) + '</h3>',
            '    <p>' + cfsiEsc(spec.intro) + '</p>',
            '  </div>',
            '</div>',
            '<section class="cfsi-tut-section">',
            '  <h4><i class="fa-solid fa-compass" aria-hidden="true"></i> System Navigation</h4>',
            '  <div class="cfsi-tut-grid">' + navCards + '</div>',
            '</section>',
            '<section class="cfsi-tut-section">',
            '  <h4><i class="fa-solid fa-hand-pointer" aria-hidden="true"></i> Buttons &amp; How to Do Things</h4>',
            '  <div class="cfsi-tut-steps-list">' + actionCards + '</div>',
            '</section>'
        ].join("");

        body.scrollTop = 0;
    }

    function openTutorialModal() {
        buildTutorialModal();
        const settingsModal = document.getElementById("cfsiThemeModal");
        const tutorialModal = document.getElementById("cfsiTutorialModal");
        if (!tutorialModal) return;

        if (settingsModal && settingsModal.classList.contains("open")) {
            settingsModal.classList.remove("open");
            settingsModal.setAttribute("aria-hidden", "true");
        }

        renderTutorialRole(defaultTutorialRole());
        tutorialModal.classList.add("open");
        tutorialModal.setAttribute("aria-hidden", "false");
        document.body.classList.add("cfsi-theme-modal-open");

        const activeTab = tutorialModal.querySelector('.cfsi-tutorial-tab[aria-selected="true"]')
            || tutorialModal.querySelector(".cfsi-tutorial-tab");
        if (activeTab) activeTab.focus();
    }

    function closeTutorialModal(returnToSettings) {
        const tutorialModal = document.getElementById("cfsiTutorialModal");
        if (!tutorialModal) return;

        tutorialModal.classList.remove("open");
        tutorialModal.setAttribute("aria-hidden", "true");

        if (returnToSettings) {
            const settingsModal = document.getElementById("cfsiThemeModal");
            if (settingsModal) {
                settingsModal.classList.add("open");
                settingsModal.setAttribute("aria-hidden", "false");
                document.body.classList.add("cfsi-theme-modal-open");
                const helpBtn = document.getElementById("cfsiHelpBtn");
                if (helpBtn) helpBtn.focus();
                return;
            }
        }

        document.body.classList.remove("cfsi-theme-modal-open");
        const fallback = document.getElementById("cfsiThemeBtn");
        const target = lastFocused && lastFocused !== document.body ? lastFocused : fallback;
        if (target && typeof target.focus === "function") target.focus();
    }

    function trapFocus(event) {
        if (event.key !== "Tab") return;

        const modal = document.getElementById("cfsiThemeModal");
        if (!modal) return;

        const focusable = Array.from(
            modal.querySelectorAll(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            )
        ).filter(element => !element.disabled && element.offsetParent !== null);

        if (!focusable.length) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function openModal() {
        const modal = document.getElementById("cfsiThemeModal");
        if (!modal) return;

        lastFocused = document.activeElement;
        modal.classList.add("open");
        modal.setAttribute("aria-hidden", "false");
        document.body.classList.add("cfsi-theme-modal-open");

        refreshAccountSection();

        const selected =
            modal.querySelector('.cfsi-mode-option[aria-checked="true"]') ||
            modal.querySelector(".cfsi-mode-option");

        if (selected) selected.focus();
    }

    function closeModal() {
        const modal = document.getElementById("cfsiThemeModal");
        if (!modal) return;

        modal.classList.remove("open");
        modal.setAttribute("aria-hidden", "true");
        document.body.classList.remove("cfsi-theme-modal-open");

        const panel = document.getElementById("cfsiActivityPanel");
        const activityBtn = document.getElementById("cfsiActivityToggleBtn");
        if (panel) panel.hidden = true;
        if (activityBtn) activityBtn.setAttribute("aria-expanded", "false");

        const fallback = document.getElementById("cfsiThemeBtn");
        const target = lastFocused && lastFocused !== document.body ? lastFocused : fallback;
        if (target && typeof target.focus === "function") target.focus();
    }

    function initThemeUI() {
        mountSettingsButton();
        buildModal();
        buildTutorialModal();
        applyMode(document.documentElement.getAttribute("data-theme-mode"), { persist: false });
        applyTheme(document.documentElement.getAttribute("data-theme"), { persist: false });
        themeInlineStyles(document);
        themeStyleBlocks();
        refreshAccountSection();

        const modal = document.getElementById("cfsiThemeModal");
        if (modal) {
            modal.addEventListener("click", event => {
                if (event.target === modal) closeModal();
            });
        }

        if (window.MutationObserver) {
            const observer = new MutationObserver(records => {
                records.forEach(record => {
                    if (record.type === "attributes") {
                        themeInlineElement(record.target);
                        return;
                    }

                    record.addedNodes.forEach(node => {
                        if (!node || node.nodeType !== 1) return;
                        if (node.tagName === "STYLE") {
                            themeStyleBlocks();
                            return;
                        }
                        themeInlineStyles(node);
                        if (node.querySelector && node.querySelector("style")) themeStyleBlocks();
                    });
                });
            });

            observer.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["style"]
            });
        }
    }

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        const tutorialModal = document.getElementById("cfsiTutorialModal");
        if (tutorialModal && tutorialModal.classList.contains("open")) {
            closeTutorialModal(false);
            return;
        }
        const modal = document.getElementById("cfsiThemeModal");
        if (modal && modal.classList.contains("open")) {
            closeModal();
        }
    });

    window.addEventListener("storage", event => {
        if (event.key === STORAGE_KEY && THEME_IDS.has(event.newValue)) {
            applyTheme(event.newValue, {
                persist: false,
                announceText: themeLabel(event.newValue) + " theme updated in another tab."
            });
        }
        if (event.key === MODE_KEY) {
            applyMode(normalizeMode(event.newValue), {
                persist: false,
                announceText: modeLabel(normalizeMode(event.newValue)) + " appearance updated in another tab."
            });
        }
    });

    function handleSystemModeChange(event) {
        if (document.documentElement.getAttribute("data-theme-mode") !== "system") return;
        applyMode("system", {
            persist: false,
            announceText: event.matches ? "Device dark mode applied." : "Device light mode applied."
        });
    }

    if (darkQuery) {
        if (typeof darkQuery.addEventListener === "function") {
            darkQuery.addEventListener("change", handleSystemModeChange);
        } else if (typeof darkQuery.addListener === "function") {
            darkQuery.addListener(handleSystemModeChange);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initThemeUI);
    } else {
        initThemeUI();
    }
})();
/* ---------- page loading animation ---------- */
(function pageLoader() {
    if (window.__cfsiPageLoaderStarted) return;
    window.__cfsiPageLoaderStarted = true;

    var startedAt = Date.now();
    var loader = document.getElementById("pageLoader");
    if (!loader) {
        loader = document.createElement("div");
        loader.id = "pageLoader";
        loader.setAttribute("role", "status");
        loader.setAttribute("aria-label", "Loading the page");
        loader.innerHTML =
            '<div class="page-loader-box">' +
            '<div class="page-loader-mark">' +
            '<img class="page-loader-logo" src="cfsi logo.png" alt="Children of Fatima School logo">' +
            '<span class="page-loader-ring" aria-hidden="true"></span>' +
            '</div>' +
            '<span class="page-loader-text">Loading</span>' +
            "</div>";
        (document.body || document.documentElement).appendChild(loader);

        // If the logo file is missing, show only the ring.
        var logo = loader.querySelector(".page-loader-logo");
        if (logo) {
            logo.addEventListener("error", function () {
                logo.style.display = "none";
            });
        }
    }

    var hidden = false;
    function hideLoader() {
        if (hidden) return;
        hidden = true;
        // Keep the animation visible for a moment, so it does not flash.
        var rest = Math.max(0, 450 - (Date.now() - startedAt));
        setTimeout(function () {
            loader.classList.add("hide");
            setTimeout(function () {
                if (loader.parentNode) loader.parentNode.removeChild(loader);
            }, 500);
        }, rest);
    }

    if (document.readyState === "complete") hideLoader();
    else window.addEventListener("load", hideLoader, { once: true });

    // Never hold the page longer than 8 seconds.
    setTimeout(hideLoader, 8000);
})();

/* ---------- welcome animation for the landing page ---------- */
(function () {
    function showWelcomeIntro() {
        var body = document.body;
        if (!body || !body.classList.contains("page-index")) return;

        // Play once per browser session, not on every page visit.
        try {
            if (sessionStorage.getItem("cfsiWelcomeSeen") === "1") return;
        } catch (e) { /* storage blocked */ }

        // No animation for users who ask for less motion.
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        var intro = document.createElement("div");
        intro.id = "welcomeIntro";
        intro.setAttribute("aria-hidden", "true");
        intro.innerHTML =
            '<div class="welcome-intro-inner">' +
            '<img class="welcome-intro-logo" src="cfsi logo.png" alt="">' +
            '<p class="welcome-intro-kicker">Children of Fatima School, Inc.</p>' +
            '<h1 class="welcome-intro-title">Welcome</h1>' +
            '<p class="welcome-intro-sub">Student Portal &amp; Academic Hub</p>' +
            "</div>";
        body.appendChild(intro);

        try { sessionStorage.setItem("cfsiWelcomeSeen", "1"); } catch (e) { /* ignore */ }

        var timer = setTimeout(close, 2300);
        function close() {
            clearTimeout(timer);
            if (!intro.parentNode) return;
            intro.classList.add("hide");
            setTimeout(function () {
                if (intro.parentNode) intro.parentNode.removeChild(intro);
            }, 600);
        }

        // A click or the Escape key closes it early.
        intro.addEventListener("click", close);
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape") close();
        }, { once: true });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", showWelcomeIntro);
    } else {
        showWelcomeIntro();
    }
})();
