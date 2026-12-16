// .tmp_check.js
var MAX_STORAGE_MB = 50;
var MAX_FILE_MB = 50;
var SKILL_SUGGESTIONS = ["Python", "JavaScript", "HTML/CSS", "React", "UI Design", "Figma", "Graphic Design", "Video Editing", "Photography", "Data Analysis", "Excel", "Robotics", "Arduino", "3D Modeling", "Research Writing", "Public Speaking", "Canva"];
var me = null;
var profile = null;
var items = [];
var featuredItems = [];
var teacherReviews = [];
var featuredLoadError = "";
var reviewCounts = {};
var pendingDeleteId = null;
var archiveMode = "file";
var currentPreviewItem = null;
var currentPreviewView = "live";
var currentCategory = "all";
var currentSubject = "all";
var currentSkill = "all";
var currentTerm = "all";
var currentSearch = "";
var currentSort = "newest";
var uploadSuccessTimer = null;
function showUploadSuccess(title, text) {
  const overlay = document.getElementById("uploadSuccessOverlay");
  if (!overlay)
    return;
  document.getElementById("uploadSuccessTitle").textContent = title;
  document.getElementById("uploadSuccessText").textContent = text || "";
  overlay.classList.remove("show");
  overlay.offsetWidth;
  overlay.classList.add("show");
  clearTimeout(uploadSuccessTimer);
  uploadSuccessTimer = setTimeout(hideUploadSuccess, 2200);
}
function hideUploadSuccess() {
  clearTimeout(uploadSuccessTimer);
  const overlay = document.getElementById("uploadSuccessOverlay");
  if (overlay)
    overlay.classList.remove("show");
}
window.addEventListener("DOMContentLoaded", async () => {
  try {
    const session = await requireProfile();
    if (!session)
      return;
    me = session.user;
    profile = session.profile;
    const role = profile.role;
    if (role !== "student") {
      window.location.replace(loginDestForRole(role));
      return;
    }
    document.body.hidden = false;
    populateUploadTermOptions();
    await loadProjects();
  } catch (error) {
    console.error("Could not initialize My Projects:", error);
    alert("Could not load your projects. Please refresh and try again.");
  }
});
async function loadProjects() {
  const [projRes, revRes, featuredRes] = await Promise.all([
    sb.from("projects").select("*").eq("user_id", me.id).order("created_at", { ascending: false }),
    sb.from("teacher_reviews").select("*").eq("student_id", me.id).order("created_at", { ascending: false }),
    sb.from("featured").select("*").eq("user_id", me.id).order("slot", { ascending: true })
  ]);
  if (projRes.error) {
    alert("Could not load your projects. Please refresh the page.");
    return;
  }
  items = (projRes.data || []).map(mapProject);
  featuredItems = (featuredRes.data || []).map((row) => ({
    slot: Number(row.slot),
    imageUrl: safeUrl(row.image_url),
    caption: row.caption || "",
    date: row.created_at ? String(row.created_at).slice(0, 10) : ""
  }));
  featuredLoadError = featuredRes.error?.message || "";
  if (revRes.error)
    console.warn("Could not load teacher reviews:", revRes.error);
  teacherReviews = (revRes.data || []).map(mapTeacherReview);
  reviewCounts = {};
  teacherReviews.forEach((review) => {
    if (review.projectId == null)
      return;
    reviewCounts[review.projectId] = (reviewCounts[review.projectId] || 0) + 1;
  });
  renderDashboard();
}
function getAuthorName() {
  if (profile && (profile.fname || profile.lname)) {
    return `${profile.fname || ""} ${profile.lname || ""}`.trim();
  }
  return "CFSI Student";
}
function getTotalUsedMB() {
  return items.reduce((sum, item) => sum + Number(item.size), 0);
}
function getDomainFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "External Link";
  }
}
function liveCardMockHtml(url) {
  return `
                <div class="icon-preview live-card-preview">
                    <div class="live-browser-mock">
                        <div class="live-browser-bar"><i></i><i></i><i></i><em>${esc(getDomainFromUrl(url))}</em></div>
                        <div class="live-browser-body">
                            <i class="fa-solid fa-tower-broadcast"></i>
                            <strong>LIVE PREVIEW</strong>
                            <small>Click to run this app</small>
                        </div>
                    </div>
                </div>
            `;
}
function renderDashboard() {
  const grid = document.getElementById("main2");
  grid.innerHTML = "";
  let totalFiles = items.length;
  let totalMB = getTotalUsedMB();
  let countImages = items.filter((i) => i.category === "image").length;
  let countVideos = items.filter((i) => i.category === "video").length;
  let countPdfs = items.filter((i) => i.category === "pdf").length;
  let countDocs = items.filter((i) => i.category === "document" || i.category === "link").length;
  let countLive = items.filter((i) => !!getLivePreviewUrl(i)).length;
  document.getElementById("statTotalFiles").textContent = totalFiles;
  document.getElementById("statCountImages").textContent = countImages;
  document.getElementById("statCountVideos").textContent = countVideos;
  document.getElementById("statCountPdfs").textContent = countPdfs;
  document.getElementById("statCountDocs").textContent = countDocs;
  document.getElementById("statCountLive").textContent = countLive;
  updateStorageUI(totalMB, MAX_STORAGE_MB);
  updateSkillFilterOptions();
  updateTermFilterOptions();
  if (currentCategory === "featured") {
    renderFeaturedGrid();
    return;
  }
  let filteredItems = items.filter((item) => {
    const matchesCategory = currentCategory === "all" || (currentCategory === "live" ? !!getLivePreviewUrl(item) : item.category === currentCategory);
    const matchesSubject = currentSubject === "all" || item.subject === currentSubject;
    const matchesSkill = currentSkill === "all" || item.skills.some((s) => s.toLowerCase() === currentSkill.toLowerCase());
    const matchesTerm = currentTerm === "all" || item.term === currentTerm;
    const q = currentSearch.toLowerCase();
    const matchesSearch = !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || item.subject.toLowerCase().includes(q) || item.term.toLowerCase().includes(q) || item.fileUrl && item.fileUrl.toLowerCase().includes(q) || item.tags.some((t) => t.toLowerCase().includes(q)) || item.skills.some((s) => s.toLowerCase().includes(q));
    return matchesCategory && matchesSubject && matchesSkill && matchesTerm && matchesSearch;
  });
  filteredItems.sort((a, b) => {
    if (currentSort === "newest")
      return b.timestamp - a.timestamp;
    if (currentSort === "oldest")
      return a.timestamp - b.timestamp;
    if (currentSort === "name")
      return a.title.localeCompare(b.title);
    if (currentSort === "size")
      return b.size - a.size;
    return 0;
  });
  if (filteredItems.length === 0) {
    grid.innerHTML = `
                    <div class="empty-state">
                        <i class="fa-regular fa-folder-open"></i>
                        <h4>No project items found</h4>
                        <p>Click "Archive Item" to add works from Coding, Research, Visual Arts, or other subjects.</p>
                    </div>
                `;
    return;
  }
  filteredItems.forEach((item) => {
    let badgeClass = "photo-badge";
    let typeLabel = "Photo";
    let iconHtml = '<i class="fa-solid fa-image"></i>';
    let previewContent = "";
    let sizeDisplay = `${Number(item.size).toFixed(2)} MB`;
    let actionBtnLabel = '<i class="fa-solid fa-eye"></i> Preview';
    const liveUrl = getLivePreviewUrl(item);
    const teamsUrl = item.teamsUrl || "";
    const teamsMeta = teamsUrl ? teamsKindMeta(item.teamsKind || teamsArtifactKind(teamsUrl)) : null;
    if (item.category === "image") {
      badgeClass = "photo-badge";
      typeLabel = "Photo";
      iconHtml = '<i class="fa-solid fa-image"></i>';
      previewContent = item.fileUrl ? `<img src="${esc(item.fileUrl)}" alt="${esc(item.title)}" class="file-thumb-img">` : `<div class="icon-preview"><i class="fa-solid fa-image" style="font-size:40px;color:#059669;"></i></div>`;
    } else if (item.category === "pdf") {
      badgeClass = "pdf-badge";
      typeLabel = "PDF";
      iconHtml = '<i class="fa-solid fa-file-pdf"></i>';
      previewContent = `<div class="icon-preview"><i class="fa-solid fa-file-pdf pdf-large-icon"></i></div>`;
    } else if (item.category === "video") {
      badgeClass = "video-badge";
      typeLabel = "Video";
      iconHtml = '<i class="fa-solid fa-video"></i>';
      previewContent = `<div class="file-preview-box video-preview-box"><i class="fa-solid fa-circle-play video-play-icon"></i><div class="video-overlay-label">VIDEO</div></div>`;
    } else if (item.category === "document") {
      badgeClass = "doc-badge";
      typeLabel = "Document";
      iconHtml = '<i class="fa-solid fa-file-lines"></i>';
      previewContent = liveUrl ? liveCardMockHtml(liveUrl) : `<div class="icon-preview"><i class="fa-solid fa-file-code doc-large-icon"></i></div>`;
    } else if (item.category === "link") {
      badgeClass = teamsUrl ? "teams-badge" : "link-badge";
      typeLabel = teamsUrl ? "Teams" : "Link";
      iconHtml = teamsUrl ? '<i class="fa-brands fa-microsoft"></i>' : '<i class="fa-solid fa-link"></i>';
      sizeDisplay = "URL";
      actionBtnLabel = '<i class="fa-solid fa-arrow-up-right-from-square"></i> Details';
      previewContent = liveUrl ? liveCardMockHtml(liveUrl) : teamsUrl ? `
                        <div class="icon-preview teams-preview-box">
                            <i class="fa-brands fa-microsoft teams-large-icon"></i>
                            <span class="teams-kind-label">${esc(teamsMeta.label)}</span>
                            <em class="teams-domain-label">${esc(getDomainFromUrl(teamsUrl))}</em>
                        </div>
                    ` : `
                        <div class="icon-preview link-preview-box">
                            <i class="fa-solid fa-globe link-large-icon"></i>
                            <span class="link-domain-label">${esc(getDomainFromUrl(item.fileUrl))}</span>
                        </div>
                    `;
    }
    if (liveUrl) {
      actionBtnLabel = '<i class="fa-solid fa-tower-broadcast"></i> Live';
    }
    const tagsHtml = item.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("");
    const skillsHtml = item.skills.map((s) => `<span class="skill-chip"><i class="fa-solid fa-bolt"></i>${esc(s)}</span>`).join("");
    const visibility = item.visibility || (item.isPublic ? "public" : "private");
    const communityPill = `
                    <span style="display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:600; color:#475569;">
                        <i class="fa-solid fa-eye"></i>
                        <select onchange="changeVisibility(${item.id}, this.value)" title="Who can see this project"
                                style="font-size:10px; font-weight:600; color:#0B2545; border:1px solid #cbd5e1; border-radius:6px; padding:2px 4px; background:#ffffff; cursor:pointer;">
                            <option value="private"${visibility === "private" ? " selected" : ""}>Private draft</option>
                            <option value="teacher"${visibility === "teacher" ? " selected" : ""}>Teacher only</option>
                            <option value="parents"${visibility === "parents" ? " selected" : ""}>Parent-approved</option>
                            <option value="public"${visibility === "public" ? " selected" : ""}>School-featured</option>
                        </select>
                    </span>`;
    const card = document.createElement("div");
    card.className = "file-card";
    card.setAttribute("data-category", item.category);
    card.innerHTML = `
                    <div class="file-card-header">
                        <span class="file-type-badge ${badgeClass}">${iconHtml} ${typeLabel}</span>
                        <span class="header-meta">
                            ${teamsUrl ? `<span class="teams-chip" title="${esc(teamsMeta.label)}"><i class="fa-brands fa-microsoft"></i> TEAMS</span>` : ""}
                            ${liveUrl ? '<span class="live-chip" title="Has a live web/app preview"><span class="live-dot"></span> LIVE</span>' : ""}
                            <span class="file-size-tag">${sizeDisplay}</span>
                        </span>
                    </div>
                    <div class="file-preview-box" onclick="openPreview(${item.id})" style="cursor:pointer;" title="Click to view">
                        ${previewContent}
                    </div>
                    <div class="file-card-body">
                        <div class="subject-term-meta">
                            <span class="subject-tag-pill">${esc(item.subject)}</span>
                            <span class="term-tag-pill">${esc(item.term)}</span>
                        </div>
                        ${skillsHtml ? `<div class="skills-row">${skillsHtml}</div>` : ""}
                        <h4 class="file-title" title="${esc(item.title)}">${esc(item.title)}</h4>
                        <p class="file-desc">${esc(item.desc)}</p>
                        <div class="file-tags">${tagsHtml}</div>
                    </div>
                    <div class="file-card-footer">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                            <span class="archived-date" style="margin:0;"><i class="fa-regular fa-clock"></i> ${esc(item.date)}</span>
                            ${communityPill}
                        </div>
                        <button class="btn-review-view" type="button" onclick="openTeacherReviews(${item.id})">
                            <i class="fa-solid fa-clipboard-check"></i>
                            Teacher Reviews${reviewCounts[item.id] ? ` (${reviewCounts[item.id]})` : ""}
                        </button>
                        <div class="file-actions">
                            <button class="btn-preview" type="button" onclick="openPreview(${item.id})">${actionBtnLabel}</button>
                            <button class="btn-qr-card" type="button" onclick="openProjectQr(${item.id})" title="Create a shareable link and QR code"><i class="fa-solid fa-qrcode"></i></button>
                            <button class="btn-delete" type="button" onclick="promptDeleteItem(${item.id})"><i class="fa-solid fa-trash"></i> Delete</button>
                        </div>
                    </div>
                `;
    grid.appendChild(card);
  });
}
function featuredWorkTitle(record) {
  return record.caption.trim() || `Featured Work ${record.slot}`;
}
function reviewsForFeaturedSlot(slot) {
  return teacherReviews.filter((review) => String(review.studentId) === String(me.id) && Number(review.featuredSlot) === Number(slot)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}
function renderFeaturedGrid() {
  const grid = document.getElementById("main2");
  grid.innerHTML = "";
  if (featuredLoadError) {
    grid.innerHTML = `
                    <div class="empty-state">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <h4>Could not load featured works</h4>
                        <p>${esc(featuredLoadError)}</p>
                    </div>`;
    return;
  }
  const query = currentSearch.trim().toLowerCase();
  const visibleFeatured = featuredItems.filter((record) => !query || featuredWorkTitle(record).toLowerCase().includes(query)).sort((a, b) => a.slot - b.slot);
  if (!visibleFeatured.length) {
    grid.innerHTML = `
                    <div class="empty-state">
                        <i class="fa-regular fa-star"></i>
                        <h4>${featuredItems.length ? "No featured works match your search" : "No featured works yet"}</h4>
                        <p>${featuredItems.length ? "Try a different search." : "Add featured photos from My Portfolio to see teacher ratings here."}</p>
                    </div>`;
    return;
  }
  visibleFeatured.forEach((record) => {
    const title = featuredWorkTitle(record);
    const reviews = reviewsForFeaturedSlot(record.slot);
    const latestRatingReview = reviews.find((review) => review.kind === "rubric" && teacherRatingValue(review) > 0);
    const rating = teacherRatingValue(latestRatingReview);
    const preview = record.imageUrl ? `<img src="${esc(record.imageUrl)}" alt="${esc(title)}" class="file-thumb-img">` : '<div class="icon-preview"><i class="fa-solid fa-star" style="font-size:40px;color:#d97706;"></i></div>';
    const card = document.createElement("article");
    card.className = "file-card featured-rating-card";
    card.dataset.category = "featured";
    card.innerHTML = `
                    <div class="file-card-header">
                        <span class="file-type-badge doc-badge"><i class="fa-solid fa-star"></i> Featured</span>
                        <span class="file-size-tag">Slot ${record.slot}</span>
                    </div>
                    <button type="button" class="file-preview-box featured-preview-button" onclick="openFeaturedPreview(${record.slot})" title="View ${esc(title)} full size">
                        ${preview}
                    </button>
                    <div class="file-card-body">
                        <h4 class="file-title" title="${esc(title)}">${esc(title)}</h4>
                        <div class="featured-rating-summary">
                            <span class="featured-rating-label"><i class="fa-solid fa-clipboard-check"></i> Latest teacher rating</span>
                            ${rating ? `
                                <div class="featured-rating-value">${teacherStarsHtml(rating)} <strong>${rating}/5</strong></div>
                                <span class="featured-rating-by">by ${esc(latestRatingReview.teacherName)}</span>` : `
                                <div class="featured-rating-empty"><i class="fa-regular fa-star"></i> Not rated yet</div>`}
                        </div>
                    </div>
                    <div class="file-card-footer">
                        <button class="btn-review-view" type="button" onclick="openFeaturedTeacherReviews(${record.slot})">
                            <i class="fa-solid fa-comment-dots"></i>
                            Teacher Reviews${reviews.length ? ` (${reviews.length})` : ""}
                        </button>
                    </div>`;
    grid.appendChild(card);
  });
}
function updateSkillFilterOptions() {
  const select = document.getElementById("skillFilter");
  if (!select)
    return;
  const allSkills = Array.from(new Set(items.flatMap((i) => i.skills || []))).sort((a, b) => a.localeCompare(b));
  if (currentSkill !== "all" && !allSkills.some((s) => s.toLowerCase() === currentSkill.toLowerCase())) {
    currentSkill = "all";
  }
  select.innerHTML = '<option value="all">All Skills</option>' + allSkills.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
  select.value = currentSkill;
}
function termSortValue(term) {
  return academicTermRank(term);
}
function updateTermFilterOptions() {
  const select = document.getElementById("termFilter");
  if (!select)
    return;
  const allTerms = Array.from(new Set(items.map((i) => i.term).filter(Boolean))).sort((a, b) => termSortValue(b) - termSortValue(a));
  if (currentTerm !== "all" && !allTerms.includes(currentTerm)) {
    currentTerm = "all";
  }
  select.innerHTML = '<option value="all">All Terms</option>' + allTerms.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
  select.value = currentTerm;
}
var deleteConfirmModal = document.getElementById("deleteConfirmModal");
var deleteTargetName = document.getElementById("deleteTargetName");
var cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
var confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
function closeDeleteModal() {
  pendingDeleteId = null;
  deleteConfirmModal.classList.remove("active");
}
cancelDeleteBtn.addEventListener("click", closeDeleteModal);
confirmDeleteBtn.addEventListener("click", async () => {
  if (pendingDeleteId === null)
    return;
  const deleted = await deleteItem(pendingDeleteId);
  if (deleted)
    closeDeleteModal();
});
async function deleteItem(id) {
  const target = items.find((i) => i.id === id);
  if (!target)
    return false;
  try {
    const { error } = await sb.from("projects").delete().eq("id", id).eq("user_id", me.id);
    if (error)
      throw error;
  } catch (error) {
    console.warn("Could not delete project:", error);
    alert("Could not delete item: " + (error.message || "Please try again."));
    return false;
  }
  if (target.storagePath) {
    try {
      await removeFile(target.storagePath);
    } catch (cleanupError) {
      console.warn("Could not remove the deleted project file:", cleanupError);
      alert("Project deleted, but its file could not be removed from storage.");
    }
  }
  items = items.filter((item) => item.id !== id);
  renderDashboard();
  return true;
}
function updateStorageUI(usedMB, maxMB = 50) {
  const clampedMB = Math.max(0, Math.min(usedMB, maxMB));
  const percentage = Math.min(100, Math.round(clampedMB / maxMB * 100));
  const usedEl = document.getElementById("statStorageUsed");
  const percentEl = document.getElementById("statStoragePercent");
  const barEl = document.getElementById("storageProgressBar");
  if (usedEl)
    usedEl.textContent = `${usedMB.toFixed(1)} MB`;
  if (percentEl)
    percentEl.textContent = `${percentage}%`;
  if (barEl) {
    barEl.style.width = `${percentage}%`;
    barEl.classList.remove("warning", "danger");
    if (percentage >= 85)
      barEl.classList.add("danger");
    else if (percentage >= 65)
      barEl.classList.add("warning");
  }
}
var previewModal = document.getElementById("previewModal");
var closePreviewBtn = document.getElementById("closePreviewBtn");
var closePreviewFooterBtn = document.getElementById("closePreviewFooterBtn");
function closePreviewModal() {
  const activeVideo = document.querySelector("#previewStage video");
  if (activeVideo)
    activeVideo.pause();
  previewModal.classList.remove("active");
  const stageEl = document.getElementById("previewStage");
  if (stageEl) {
    stageEl.innerHTML = "";
    stageEl.classList.remove("live-stage");
  }
  currentPreviewItem = null;
  currentPreviewView = "live";
  document.getElementById("liveFrameNotice").style.display = "none";
  document.getElementById("previewViewTabs").style.display = "none";
}
closePreviewBtn.addEventListener("click", closePreviewModal);
closePreviewFooterBtn.addEventListener("click", closePreviewModal);
function normalizeHttpUrl(raw) {
  let value = String(raw || "").trim();
  if (!value)
    return "";
  if (!/^https?:\/\//i.test(value))
    value = "https://" + value;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}
var modal = document.getElementById("archiveModal");
var archiveBtn = document.getElementById("archiveBtn");
var closeModalBtn = document.getElementById("closeModalBtn");
var cancelModalBtn = document.getElementById("cancelModalBtn");
var archiveForm = document.getElementById("archiveForm");
var submitArchiveBtn = document.getElementById("submitArchiveBtn");
var modeFileBtn = document.getElementById("modeFileBtn");
var modeLinkBtn = document.getElementById("modeLinkBtn");
var modeTeamsBtn = document.getElementById("modeTeamsBtn");
var fileInputSection = document.getElementById("fileInputSection");
var linkInputSection = document.getElementById("linkInputSection");
var teamsInputSection = document.getElementById("teamsInputSection");
var itemFileInput = document.getElementById("itemFile");
var itemUrlInput = document.getElementById("itemUrl");
var itemTeamsUrlInput = document.getElementById("itemTeamsUrl");
var itemTeamsFileInput = document.getElementById("itemTeamsFile");
var teamsDetectNote = document.getElementById("teamsDetectNote");
var teamsFileNote = document.getElementById("teamsFileNote");
var itemLiveUrlInput = document.getElementById("itemLiveUrl");
var itemSkillsInput = document.getElementById("itemSkills");
var skillSuggestRow = document.getElementById("skillSuggestRow");
var skillFilter = document.getElementById("skillFilter");
var itemCategorySelect = document.getElementById("itemCategory");
var itemSizeInput = document.getElementById("itemSize");
var selectedFileName = document.getElementById("selectedFileName");
var uploadErrorMsg = document.getElementById("uploadErrorMsg");
var uploadPreviewPanel = document.getElementById("uploadPreviewPanel");
var uploadPreviewTabs = document.getElementById("uploadPreviewTabs");
var uploadPreviewStage = document.getElementById("uploadPreviewStage");
var uploadPreviewCount = document.getElementById("uploadPreviewCount");
var UPLOAD_TEXT_EXTS = ["txt", "md", "markdown", "csv", "json", "xml", "yml", "yaml", "log", "ini", "css", "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "java", "c", "cpp", "h", "rb", "php", "sql", "sh", "bat"];
var MAX_UPLOAD_TEXT_PREVIEW = 150000;
var uploadPreviewFiles = [];
var uploadPreviewIndex = 0;
var uploadPreviewToken = 0;
var uploadPreviewObjectUrl = "";
var uploadMammothPromise = null;
function uploadFileExt(file) {
  const match = String(file && file.name || "").match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}
function fmtPreviewSize(bytes) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function loadMammothForPreview() {
  if (window.mammoth)
    return Promise.resolve(window.mammoth);
  if (!uploadMammothPromise) {
    uploadMammothPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js";
      script.onload = () => resolve(window.mammoth);
      script.onerror = () => {
        uploadMammothPromise = null;
        reject(new Error("Document viewer failed to load"));
      };
      document.head.appendChild(script);
    });
  }
  return uploadMammothPromise;
}
function wordPreviewHtmlPage(innerHtml) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
                body { margin: 0; padding: 26px 30px 40px; font-family: 'Segoe UI', Calibri, Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #1e293b; background: #ffffff; }
                h1, h2, h3, h4, h5 { color: #0B2545; line-height: 1.3; margin: 1.2em 0 0.5em; }
                h1 { font-size: 22px; } h2 { font-size: 18px; } h3 { font-size: 15.5px; }
                p { margin: 0 0 0.9em; }
                img { max-width: 100%; height: auto; }
                table { border-collapse: collapse; width: 100%; margin: 0.9em 0; font-size: 13px; }
                td, th { border: 1px solid #cbd5e1; padding: 6px 9px; vertical-align: top; }
                th { background: #f1f5f9; text-align: left; }
                ul, ol { margin: 0 0 0.9em; padding-left: 22px; }
                blockquote { margin: 0.9em 0; padding: 4px 14px; border-left: 3px solid #cbd5e1; color: #475569; }
                code { font-family: Consolas, monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
            </style></head><body>${innerHtml}</body></html>`;
}
function revokeUploadPreviewUrl() {
  if (uploadPreviewObjectUrl) {
    URL.revokeObjectURL(uploadPreviewObjectUrl);
    uploadPreviewObjectUrl = "";
  }
}
function uploadPreviewPlaceholder(icon, title, hint) {
  uploadPreviewStage.classList.remove("doc-stage");
  uploadPreviewStage.innerHTML = `
                <div class="preview-doc-placeholder">
                    <i class="fa-solid ${icon}" style="font-size: 44px; color: #fbbf24;"></i>
                    <p><strong>${esc(title)}</strong></p>
                    <span>${esc(hint)}</span>
                </div>`;
}
function resetUploadPreview() {
  uploadPreviewToken++;
  uploadPreviewFiles = [];
  uploadPreviewIndex = 0;
  revokeUploadPreviewUrl();
  uploadPreviewPanel.style.display = "none";
  uploadPreviewTabs.innerHTML = "";
  uploadPreviewTabs.style.display = "none";
  uploadPreviewStage.innerHTML = "";
  uploadPreviewStage.className = "upload-preview-stage";
  uploadPreviewCount.textContent = "";
}
function renderUploadPreview(files) {
  resetUploadPreview();
  if (!files || !files.length)
    return;
  uploadPreviewFiles = Array.from(files);
  uploadPreviewPanel.style.display = "flex";
  const totalBytes = uploadPreviewFiles.reduce((sum, f) => sum + f.size, 0);
  uploadPreviewCount.textContent = uploadPreviewFiles.length > 1 ? `${uploadPreviewFiles.length} files · ${fmtPreviewSize(totalBytes)}` : fmtPreviewSize(totalBytes);
  uploadPreviewTabs.style.display = uploadPreviewFiles.length > 1 ? "flex" : "none";
  uploadPreviewFiles.forEach((file, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "upload-preview-tab";
    btn.textContent = `${idx + 1}. ${file.name}`;
    btn.title = file.name;
    btn.addEventListener("click", () => selectUploadPreview(idx));
    uploadPreviewTabs.appendChild(btn);
  });
  selectUploadPreview(0);
}
function selectUploadPreview(index) {
  uploadPreviewIndex = index;
  uploadPreviewTabs.querySelectorAll(".upload-preview-tab").forEach((btn, i) => {
    btn.classList.toggle("active", i === index);
  });
  renderUploadPreviewStage();
}
async function renderUploadPreviewStage() {
  const token = ++uploadPreviewToken;
  const file = uploadPreviewFiles[uploadPreviewIndex];
  if (!file)
    return;
  revokeUploadPreviewUrl();
  uploadPreviewStage.classList.remove("doc-stage");
  uploadPreviewStage.innerHTML = `<div class="preview-doc-placeholder"><span class="live-spinner"></span><p>Preparing preview…</p></div>`;
  const ext = uploadFileExt(file);
  const mime = String(file.type || "").toLowerCase();
  try {
    if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) {
      uploadPreviewObjectUrl = URL.createObjectURL(file);
      if (token !== uploadPreviewToken)
        return;
      uploadPreviewStage.innerHTML = `<img src="${uploadPreviewObjectUrl}" alt="${esc(file.name)}" class="upload-preview-media-img">`;
      return;
    }
    if (mime.startsWith("video/") || ["mp4", "webm", "ogv", "mov", "m4v"].includes(ext)) {
      uploadPreviewObjectUrl = URL.createObjectURL(file);
      if (token !== uploadPreviewToken)
        return;
      uploadPreviewStage.innerHTML = `<video controls playsinline class="upload-preview-media-video"><source src="${uploadPreviewObjectUrl}" type="${esc(file.type)}"></video>`;
      return;
    }
    if (mime === "application/pdf" || ext === "pdf") {
      uploadPreviewObjectUrl = URL.createObjectURL(file);
      if (token !== uploadPreviewToken)
        return;
      uploadPreviewStage.innerHTML = `<iframe src="${uploadPreviewObjectUrl}" class="upload-preview-pdf-frame" title="PDF preview of ${esc(file.name)}"></iframe>`;
      return;
    }
    const isWordDoc = ext === "docx" || mime.includes("wordprocessingml.document");
    if (isWordDoc) {
      const [mammoth, arrayBuffer] = await Promise.all([loadMammothForPreview(), file.arrayBuffer()]);
      if (token !== uploadPreviewToken)
        return;
      const result = await mammoth.convertToHtml({ arrayBuffer });
      if (token !== uploadPreviewToken)
        return;
      const page = wordPreviewHtmlPage(result.value || "<p><em>This document appears to be empty.</em></p>");
      uploadPreviewStage.classList.add("doc-stage");
      uploadPreviewStage.innerHTML = `
                        <div class="doc-frame-shell">
                            <div class="doc-viewer-bar"><i class="fa-solid fa-file-word"></i><span>${esc(file.name)}</span><em>Word document · read only</em></div>
                            <iframe sandbox="" title="Document preview of ${esc(file.name)}" srcdoc="${esc(page)}"></iframe>
                        </div>`;
      return;
    }
    if (ext === "doc") {
      uploadPreviewPlaceholder("fa-file-word", file.name, "Legacy .doc files cannot be previewed in the browser. The file will still upload normally.");
      return;
    }
    if (ext === "zip" || ext === "rar" || ext === "7z") {
      uploadPreviewPlaceholder("fa-file-zipper", file.name, "Archives cannot be previewed. The bundle will still upload normally.");
      return;
    }
    if (ext === "html" || ext === "htm" || mime === "text/html") {
      const html = await file.text();
      if (token !== uploadPreviewToken)
        return;
      uploadPreviewStage.classList.add("doc-stage");
      uploadPreviewStage.innerHTML = `
                        <div class="doc-frame-shell">
                            <div class="doc-viewer-bar"><i class="fa-solid fa-code"></i><span>${esc(file.name)}</span><em>Interactive page preview</em></div>
                            <iframe sandbox="allow-scripts allow-forms allow-modals allow-popups" title="Page preview of ${esc(file.name)}" srcdoc="${esc(html)}"></iframe>
                        </div>`;
      return;
    }
    if (UPLOAD_TEXT_EXTS.includes(ext) || mime.startsWith("text/")) {
      let text = await file.text();
      if (token !== uploadPreviewToken)
        return;
      const truncated = text.length > MAX_UPLOAD_TEXT_PREVIEW;
      if (truncated)
        text = text.slice(0, MAX_UPLOAD_TEXT_PREVIEW);
      const lineCount = text ? text.split(`
`).length : 0;
      uploadPreviewStage.classList.add("doc-stage");
      uploadPreviewStage.innerHTML = `
                        <div class="doc-viewer">
                            <div class="doc-viewer-bar"><i class="fa-solid fa-file-code"></i><span>${esc(file.name)}</span><em>${lineCount} line${lineCount === 1 ? "" : "s"}${truncated ? " · preview truncated" : ""}</em></div>
                            <pre class="doc-viewer-code">${text ? esc(text) : "This file is empty."}</pre>
                        </div>`;
      return;
    }
    uploadPreviewPlaceholder("fa-file-code", file.name, "Preview is not available for this file type. The file will still upload normally.");
  } catch (err) {
    if (token !== uploadPreviewToken)
      return;
    uploadPreviewPlaceholder("fa-triangle-exclamation", file.name, "Preview could not be generated for this file. The file will still upload normally.");
  }
}
function setArchiveMode(mode) {
  archiveMode = mode;
  uploadErrorMsg.style.display = "none";
  [modeFileBtn, modeLinkBtn, modeTeamsBtn].forEach((btn) => btn.classList.remove("active"));
  fileInputSection.style.display = "none";
  linkInputSection.style.display = "none";
  teamsInputSection.style.display = "none";
  itemFileInput.required = false;
  itemUrlInput.required = false;
  itemTeamsUrlInput.required = false;
  if (mode === "file") {
    modeFileBtn.classList.add("active");
    fileInputSection.style.display = "flex";
    itemFileInput.required = true;
    itemCategorySelect.value = "image";
    itemCategorySelect.disabled = false;
    itemSizeInput.value = "";
  } else if (mode === "link") {
    modeLinkBtn.classList.add("active");
    linkInputSection.style.display = "flex";
    itemUrlInput.required = true;
    itemCategorySelect.value = "link";
    itemCategorySelect.disabled = true;
    itemSizeInput.value = "0.00";
  } else {
    modeTeamsBtn.classList.add("active");
    teamsInputSection.style.display = "flex";
    itemTeamsUrlInput.required = true;
    itemCategorySelect.value = "link";
    itemCategorySelect.disabled = true;
    itemSizeInput.value = "0.00";
  }
}
modeFileBtn.addEventListener("click", () => setArchiveMode("file"));
modeLinkBtn.addEventListener("click", () => setArchiveMode("link"));
modeTeamsBtn.addEventListener("click", () => setArchiveMode("teams"));
function updateTeamsDetection() {
  const raw = itemTeamsUrlInput.value.trim();
  teamsDetectNote.classList.remove("is-valid", "is-invalid");
  if (!raw) {
    teamsDetectNote.innerHTML = '<i class="fa-solid fa-circle-info"></i> <span>In Teams, open the finished work, choose <strong>Copy link</strong>, and paste it here. Teams, SharePoint, OneDrive, and Microsoft Forms links are accepted.</span>';
    return;
  }
  const url = normalizeTeamsUrl(raw);
  if (!url) {
    teamsDetectNote.classList.add("is-invalid");
    teamsDetectNote.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> <span>That does not look like a Microsoft Teams, SharePoint, OneDrive, or Microsoft Forms link. Use <strong>Link / Hosted App</strong> for other sites.</span>';
    return;
  }
  const meta = teamsKindMeta(teamsArtifactKind(url));
  teamsDetectNote.classList.add("is-valid");
  teamsDetectNote.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>Recognized: <strong>${esc(meta.label)}</strong> from ${esc(new URL(url).hostname)}.</span>`;
}
if (itemTeamsUrlInput)
  itemTeamsUrlInput.addEventListener("input", updateTeamsDetection);
if (itemTeamsFileInput) {
  itemTeamsFileInput.addEventListener("change", () => {
    const files = Array.from(itemTeamsFileInput.files || []);
    if (!files.length) {
      teamsFileNote.textContent = "No copy attached — only the Teams link will be archived.";
      itemSizeInput.value = "0.00";
      return;
    }
    const totalSizeMB = files.reduce((sum, f) => sum + f.size / (1024 * 1024), 0);
    teamsFileNote.textContent = `${files.length} file${files.length > 1 ? "s" : ""} attached · ${Math.max(0.01, Number(totalSizeMB.toFixed(2)))} MB total. The Teams link stays attached as the source.`;
    itemSizeInput.value = Math.max(0.01, Number(totalSizeMB.toFixed(2)));
  });
}
function renderSkillSuggestions() {
  if (!skillSuggestRow || !itemSkillsInput)
    return;
  const selected = new Set(parseSkillInput(itemSkillsInput.value).map((s) => s.toLowerCase()));
  skillSuggestRow.innerHTML = "";
  SKILL_SUGGESTIONS.forEach((skill) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "skill-suggest-chip" + (selected.has(skill.toLowerCase()) ? " active" : "");
    btn.textContent = skill;
    btn.addEventListener("click", () => {
      const list = parseSkillInput(itemSkillsInput.value);
      const idx = list.findIndex((s) => s.toLowerCase() === skill.toLowerCase());
      if (idx >= 0)
        list.splice(idx, 1);
      else
        list.push(skill);
      itemSkillsInput.value = list.join(", ");
      renderSkillSuggestions();
    });
    skillSuggestRow.appendChild(btn);
  });
}
if (itemSkillsInput) {
  itemSkillsInput.addEventListener("input", renderSkillSuggestions);
  renderSkillSuggestions();
}
var REFLECTION_PROMPTS = {
  "Coding & ICT": [
    { id: "problem", prompt: "What problem did this project solve, and for whom?", hint: "Name the user, need, or task behind it." },
    { id: "challenge", prompt: "What was the hardest bug or design decision, and how did you handle it?", hint: "What went wrong, and what did you try?" },
    { id: "revision", prompt: "What changed between your first version and the final one?", hint: "Features, code, or structure you revised." }
  ],
  "Research & Capstone": [
    { id: "question", prompt: "What question or problem does this research answer?", hint: "Why does it matter to your community or field?" },
    { id: "evidence", prompt: "What evidence or method supports your conclusion?", hint: "Surveys, experiments, sources, or data you gathered." },
    { id: "revision", prompt: "What changed after feedback, peer review, or your first draft?", hint: "Arguments, data, or sections you reworked." }
  ],
  "Visual Arts & Media": [
    { id: "message", prompt: "What message or feeling was this piece meant to communicate?", hint: "The idea behind the work, not just the subject." },
    { id: "choices", prompt: "Which creative choices (color, composition, edit, sound) carry that message?", hint: "Explain two specific decisions." },
    { id: "revision", prompt: "What changed in your revision, and why?", hint: "Drafts, cuts, or layouts you replaced." }
  ],
  Entrepreneurship: [
    { id: "problem", prompt: "What customer problem does this venture or plan address?", hint: "Who is the customer and what do they need?" },
    { id: "evidence", prompt: "What feedback, sales, or research validated the idea?", hint: "Any customer interviews, surveys, or trial results." },
    { id: "revision", prompt: "What did you change in your plan after learning that?", hint: "Pricing, product, or target market shifts." }
  ],
  "Science & STEM": [
    { id: "question", prompt: "What question or hypothesis did you investigate?", hint: "State it as a clear, testable claim." },
    { id: "findings", prompt: "What did your results or prototype show, and how do you know?", hint: "Compare data, trials, or observations." },
    { id: "revision", prompt: "What would you change in your procedure, materials, or design next time?", hint: "A concrete improvement for a repeat run." }
  ],
  "Humanities & Advocacy": [
    { id: "issue", prompt: "What issue or perspective does this work bring forward?", hint: "Who is affected, and why now?" },
    { id: "evidence", prompt: "Which sources, experiences, or examples support your position?", hint: "Cite the strongest evidence you used." },
    { id: "revision", prompt: "How did your argument or approach change after feedback?", hint: "What you cut, added, or reframed." }
  ]
};
var DESCRIPTION_TEMPLATES = {
  "Coding & ICT": `The Problem:

My Solution:

How It Works:

Revision & Improvements:

What I Learned:`,
  "Research & Capstone": `Research Question:

Method & Evidence:

Key Findings:

Revision After Feedback:

Contribution:`,
  "Visual Arts & Media": `Concept & Message:

Creative Choices:

Process:

Revision:

What I Learned:`,
  Entrepreneurship: `Customer Problem:

Proposed Solution:

Validation & Evidence:

Revision:

Next Steps:`,
  "Science & STEM": `Question / Hypothesis:

Procedure & Materials:

Results:

Revision:

Conclusion:`,
  "Humanities & Advocacy": `Issue & Perspective:

Evidence & Sources:

Audience & Purpose:

Revision:

Call to Action:`
};
var reflectionPromptsHolder = document.getElementById("reflectionPrompts");
var reflectionProgressEl = document.getElementById("reflectionProgress");
var reflectionSubjectLabel = document.getElementById("reflectionSubjectLabel");
var reflectionTemplateBtn = document.getElementById("reflectionTemplateBtn");
var itemSubjectSelect = document.getElementById("itemSubject");
var itemDescInput = document.getElementById("itemDesc");
var reflectionDrafts = {};
var reflectionDraftSubject = null;
function reflectionSubject() {
  return itemSubjectSelect.value || "Coding & ICT";
}
function reflectionPromptsFor(subject) {
  return REFLECTION_PROMPTS[subject] || REFLECTION_PROMPTS["Coding & ICT"];
}
function captureReflectionDraft() {
  if (!reflectionDraftSubject)
    return;
  const answers = {};
  reflectionPromptsHolder.querySelectorAll("textarea[data-prompt-id]").forEach((ta) => {
    if (ta.value.trim())
      answers[ta.getAttribute("data-prompt-id")] = ta.value;
  });
  reflectionDrafts[reflectionDraftSubject] = answers;
}
function updateReflectionProgress() {
  const boxes = Array.from(reflectionPromptsHolder.querySelectorAll("textarea"));
  const answered = boxes.filter((t) => t.value.trim()).length;
  reflectionProgressEl.textContent = `${answered} of ${boxes.length} answered`;
  reflectionProgressEl.classList.toggle("complete", boxes.length > 0 && answered === boxes.length);
}
function renderReflectionPrompts() {
  captureReflectionDraft();
  const subject = reflectionSubject();
  reflectionDraftSubject = subject;
  reflectionSubjectLabel.textContent = subject;
  const drafts = reflectionDrafts[subject] || {};
  reflectionPromptsHolder.innerHTML = "";
  reflectionPromptsFor(subject).forEach((p) => {
    const wrap = document.createElement("div");
    wrap.className = "reflection-item";
    const fieldId = `reflect_${p.id}`;
    wrap.innerHTML = `
                    <label for="${fieldId}"><i class="fa-solid fa-circle-question"></i> ${esc(p.prompt)}</label>
                    <textarea id="${fieldId}" data-prompt-id="${p.id}" rows="2" placeholder="${esc(p.hint)}"></textarea>`;
    reflectionPromptsHolder.appendChild(wrap);
    const ta = wrap.querySelector("textarea");
    ta.value = drafts[p.id] || "";
    ta.addEventListener("input", updateReflectionProgress);
  });
  updateReflectionProgress();
}
function collectReflection() {
  captureReflectionDraft();
  const subject = reflectionSubject();
  const drafts = reflectionDrafts[subject] || {};
  return reflectionPromptsFor(subject).map((p) => ({ prompt: p.prompt, answer: String(drafts[p.id] || "").trim() })).filter((entry) => entry.answer);
}
function resetReflection() {
  Object.keys(reflectionDrafts).forEach((k) => delete reflectionDrafts[k]);
  reflectionDraftSubject = null;
  renderReflectionPrompts();
}
function encodeReflectionTag(json) {
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}
if (itemSubjectSelect) {
  itemSubjectSelect.addEventListener("change", renderReflectionPrompts);
  renderReflectionPrompts();
}
if (reflectionTemplateBtn) {
  reflectionTemplateBtn.addEventListener("click", () => {
    const template = DESCRIPTION_TEMPLATES[reflectionSubject()] || DESCRIPTION_TEMPLATES["Coding & ICT"];
    if (itemDescInput.value.trim() && !confirm("Replace your current description with this subject template?"))
      return;
    itemDescInput.value = template;
    itemDescInput.focus();
    itemDescInput.setSelectionRange(template.length, template.length);
  });
}
function populateUploadTermOptions() {
  const select = document.getElementById("itemTerm");
  if (!select)
    return;
  const options = academicTermOptions();
  const current = currentAcademicTerm();
  select.innerHTML = options.map((term) => `<option value="${esc(term)}">${esc(term)}</option>`).join("");
  if (current && options.includes(current))
    select.value = current;
  const hint = document.getElementById("termAutoHint");
  if (hint) {
    hint.textContent = current ? `Auto-selected from today's date (${current}). Change it if this work belongs to another term.` : "Choose the academic term this work belongs to.";
  }
}
archiveBtn.addEventListener("click", () => {
  setArchiveMode("file");
  populateUploadTermOptions();
  modal.classList.add("active");
});
closeModalBtn.addEventListener("click", () => modal.classList.remove("active"));
cancelModalBtn.addEventListener("click", () => modal.classList.remove("active"));
itemUrlInput.addEventListener("blur", () => {
  const urlVal = itemUrlInput.value.trim();
  const titleInput = document.getElementById("itemTitle");
  if (urlVal && !titleInput.value.trim()) {
    titleInput.value = getDomainFromUrl(urlVal);
  }
});
itemFileInput.addEventListener("change", (e) => {
  const files = e.target.files;
  uploadErrorMsg.style.display = "none";
  if (!files || files.length === 0) {
    selectedFileName.textContent = "Click or drag file(s) here (Max 50 MB per file, 50 MB total)";
    itemSizeInput.value = "";
    resetUploadPreview();
    return;
  }
  if (files.length === 1) {
    selectedFileName.textContent = files[0].name;
    const titleInput = document.getElementById("itemTitle");
    if (!titleInput.value.trim()) {
      titleInput.value = files[0].name;
    }
  } else {
    selectedFileName.textContent = `${files.length} files selected`;
    const titleInput = document.getElementById("itemTitle");
    if (!titleInput.value.trim()) {
      titleInput.value = `Project Bundle (${files.length} files)`;
    }
  }
  let totalSizeMB = 0;
  for (let f of files) {
    totalSizeMB += f.size / (1024 * 1024);
  }
  const formattedSize = Math.max(0.01, Number(totalSizeMB.toFixed(2)));
  itemSizeInput.value = formattedSize;
  const biggestFile = files.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
  if (biggestFile) {
    uploadErrorMsg.textContent = `"${biggestFile.name}" is ${(biggestFile.size / (1024 * 1024)).toFixed(1)} MB. One file can be up to ${MAX_FILE_MB} MB. Put big videos on YouTube or Drive and paste the link instead.`;
    uploadErrorMsg.style.display = "block";
  }
  const firstType = files[0].type;
  if (firstType.startsWith("image/")) {
    itemCategorySelect.value = "image";
  } else if (firstType.startsWith("video/")) {
    itemCategorySelect.value = "video";
  } else if (firstType === "application/pdf" || files[0].name.toLowerCase().endsWith(".pdf")) {
    itemCategorySelect.value = "pdf";
  } else {
    itemCategorySelect.value = "document";
  }
  if (getTotalUsedMB() + formattedSize > MAX_STORAGE_MB) {
    uploadErrorMsg.textContent = `Storage limit exceeded! You only have ${(MAX_STORAGE_MB - getTotalUsedMB()).toFixed(2)} MB remaining.`;
    uploadErrorMsg.style.display = "block";
  }
  renderUploadPreview(files);
});
async function insertProjectRow(payload) {
  let row = { ...payload };
  let { error } = await sb.from("projects").insert(row);
  let guard = 0;
  while (error && guard < 6) {
    guard++;
    let changed = false;
    if (/live_url/i.test(error.message) && "live_url" in row) {
      if (row.live_url) {
        row.tags = Array.from(new Set([...row.tags || [], "live:" + row.live_url]));
      }
      delete row.live_url;
      changed = true;
    } else if (/visibility/i.test(error.message) && "visibility" in row) {
      delete row.visibility;
      changed = true;
    } else if (/skills/i.test(error.message) && "skills" in row) {
      if (row.skills && row.skills.length) {
        row.tags = Array.from(new Set([...row.tags || [], ...row.skills.map((s) => "skill:" + s)]));
      }
      delete row.skills;
      changed = true;
    } else if (/subject/i.test(error.message) && "subject" in row) {
      delete row.subject;
      changed = true;
    } else if (/term/i.test(error.message) && "term" in row) {
      delete row.term;
      changed = true;
    } else if (/reflection/i.test(error.message) && "reflection" in row) {
      if (row.reflection && row.reflection.length) {
        const compact = JSON.stringify(row.reflection.map((e) => [e.prompt, e.answer]));
        row.tags = Array.from(new Set([...row.tags || [], "reflect:" + encodeReflectionTag(compact)]));
      }
      delete row.reflection;
      changed = true;
    }
    if (!changed)
      break;
    ({ error } = await sb.from("projects").insert(row));
  }
  if (error)
    throw error;
}
function missingSchoolFields() {
  const missing = [];
  if (!String(profile?.grade || "").trim())
    missing.push("grade level");
  if (!String(profile?.strand || "").trim())
    missing.push("strand");
  if (!String(profile?.section || "").trim())
    missing.push("section");
  return missing;
}
async function confirmSchoolConnection() {
  const missing = missingSchoolFields();
  if (!missing.length)
    return true;
  const proceed = await showSchoolConnectionWarning(missing);
  if (!proceed) {
    uploadErrorMsg.textContent = "Complete your grade level, strand, and section in My Portfolio before publishing.";
    uploadErrorMsg.style.display = "block";
  }
  return proceed;
}
async function confirmDescriptionSafety(title, desc) {
  if (!String(desc || "").trim())
    return true;
  const verdict = await checkTextSafety(desc, { context: "project", title, desc });
  if (verdict.flagged) {
    await showSafetyWarning(verdict.reasons);
    return false;
  }
  if (verdict.academic && verdict.academic.relevant === false) {
    await showAcademicWarning(verdict.academic.reason);
    return false;
  }
  return true;
}
function safetyCheckUnavailable(verdict) {
  if (!verdict || !verdict.unavailable)
    return false;
  uploadErrorMsg.textContent = verdict.reasons && verdict.reasons[0] || "The safety check could not finish for this file. Nothing was uploaded. Please try again in a moment.";
  uploadErrorMsg.style.display = "block";
  return true;
}
async function confirmOriginality(files, text, title) {
  submitArchiveBtn.textContent = "Checking originality...";
  const result = await checkPlagiarism(files, text, { title });
  if (plagiarismNeedsReview(result))
    return showPlagiarismWarning(result);
  if (plagiarismPictureUnchecked(result))
    return showUncheckedPictureWarning(result);
  return true;
}
archiveForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  uploadErrorMsg.style.display = "none";
  if (!await confirmSchoolConnection())
    return;
  const title = document.getElementById("itemTitle").value.trim();
  const subject = document.getElementById("itemSubject").value;
  const term = document.getElementById("itemTerm").value;
  const desc = document.getElementById("itemDesc").value.trim();
  const isPublic = document.getElementById("shareCommunity").checked;
  const tagsInput = document.getElementById("itemTags").value;
  const rawTags = parseTagInput(tagsInput);
  const subjectTag = "#" + subject.replace(/[^a-zA-Z0-9]/g, "");
  let tags = dedupeTags([subjectTag, ...rawTags]);
  const skills = parseSkillInput(document.getElementById("itemSkills").value);
  const reflection = collectReflection();
  const author = getAuthorName();
  const batchId = "bundle_" + Date.now();
  const rawLiveUrl = itemLiveUrlInput.value.trim();
  const liveUrl = rawLiveUrl ? normalizeHttpUrl(rawLiveUrl) : "";
  if (rawLiveUrl && !liveUrl) {
    uploadErrorMsg.textContent = "Live demo URL must be a valid http:// or https:// link.";
    uploadErrorMsg.style.display = "block";
    return;
  }
  let teamsUrl = "";
  if (archiveMode === "teams") {
    teamsUrl = normalizeTeamsUrl(itemTeamsUrlInput.value);
    if (!teamsUrl) {
      uploadErrorMsg.textContent = 'Paste a valid Microsoft Teams, SharePoint, OneDrive, or Microsoft Forms link. Use "Link / Hosted App" for other sites.';
      uploadErrorMsg.style.display = "block";
      return;
    }
  } else if (archiveMode === "link") {
    teamsUrl = normalizeTeamsUrl(itemUrlInput.value);
  }
  if (teamsUrl) {
    tags = dedupeTags([...tags, "#MicrosoftTeams", "teams:" + teamsUrl]);
  }
  if (!await confirmDescriptionSafety(title, desc))
    return;
  submitArchiveBtn.disabled = true;
  submitArchiveBtn.textContent = "Archiving...";
  let archivedCount = 0;
  const pendingUploadPaths = [];
  try {
    if (archiveMode === "teams") {
      const files = itemTeamsFileInput.files;
      const safetyText = [title, desc, tags.join(" "), skills.join(" "), reflection.map((e) => e.answer).join(" "), teamsUrl].join(`
`);
      if (files && files.length > 0) {
        const fileList = Array.from(files);
        const bigFile = fileList.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
        if (bigFile) {
          uploadErrorMsg.textContent = `"${bigFile.name}" is ${(bigFile.size / (1024 * 1024)).toFixed(1)} MB. One file can be up to ${MAX_FILE_MB} MB. Link big videos instead.`;
          uploadErrorMsg.style.display = "block";
          return;
        }
        const totalBatchSize = fileList.reduce((sum, f) => sum + f.size / (1024 * 1024), 0);
        if (getTotalUsedMB() + totalBatchSize > MAX_STORAGE_MB) {
          uploadErrorMsg.textContent = `Cannot import: exceeds ${MAX_STORAGE_MB} MB limit (${(MAX_STORAGE_MB - getTotalUsedMB()).toFixed(2)} MB free). Link the Teams artifact only, or upload a smaller copy.`;
          uploadErrorMsg.style.display = "block";
          return;
        }
        submitArchiveBtn.textContent = "Checking safety...";
        const verdict = await checkUploadSafety(fileList, safetyText);
        if (verdict.flagged) {
          await showSafetyWarning(verdict.reasons);
          return;
        }
        if (safetyCheckUnavailable(verdict))
          return;
        if (verdict.academic && verdict.academic.relevant === false) {
          submitArchiveBtn.textContent = "Choose another file";
          await showAcademicWarning(verdict.academic.reason);
          return;
        }
        if (!await confirmOriginality(fileList, safetyText, title))
          return;
        submitArchiveBtn.textContent = "Importing from Teams...";
        for (let i = 0;i < fileList.length; i++) {
          const file = fileList[i];
          const up = await uploadFile(file, me.id, "projects");
          pendingUploadPaths.push(up.path);
          const fileSizeMB = Math.max(0.01, Number((file.size / (1024 * 1024)).toFixed(4)));
          let fCategory = "document";
          if (file.type.startsWith("image/"))
            fCategory = "image";
          else if (file.type.startsWith("video/"))
            fCategory = "video";
          else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))
            fCategory = "pdf";
          await insertProjectRow({
            user_id: me.id,
            author,
            title: fileList.length > 1 ? `${title} (${i + 1}/${fileList.length})` : title,
            group_title: title,
            batch_id: fileList.length > 1 ? batchId : null,
            file_name: file.name,
            category: fCategory,
            subject,
            term,
            size_mb: fileSizeMB,
            description: desc,
            tags,
            skills,
            reflection: reflection.length ? reflection : null,
            file_url: up.url,
            live_url: liveUrl || null,
            storage_path: up.path,
            mime_type: file.type || "application/octet-stream",
            is_public: isPublic,
            visibility: isPublic ? "public" : "private"
          });
          pendingUploadPaths.splice(pendingUploadPaths.indexOf(up.path), 1);
          archivedCount++;
        }
      } else {
        submitArchiveBtn.textContent = "Checking safety...";
        const verdict = await checkUploadSafety([], safetyText);
        if (verdict.flagged) {
          await showSafetyWarning(verdict.reasons);
          return;
        }
        if (safetyCheckUnavailable(verdict))
          return;
        if (verdict.academic && verdict.academic.relevant === false) {
          submitArchiveBtn.textContent = "Choose another file";
          await showAcademicWarning(verdict.academic.reason);
          return;
        }
        if (!await confirmOriginality([], safetyText, title))
          return;
        submitArchiveBtn.textContent = "Archiving...";
        await insertProjectRow({
          user_id: me.id,
          author,
          title,
          group_title: title,
          batch_id: batchId,
          file_name: teamsUrl,
          category: "link",
          subject,
          term,
          size_mb: 0,
          description: desc,
          tags,
          skills,
          reflection: reflection.length ? reflection : null,
          file_url: teamsUrl,
          live_url: liveUrl || null,
          mime_type: "text/uri-list",
          is_public: isPublic,
          visibility: isPublic ? "public" : "private"
        });
        archivedCount = 1;
      }
    } else if (archiveMode === "link") {
      let rawUrl = itemUrlInput.value.trim();
      if (!rawUrl)
        return;
      if (!/^https?:\/\//i.test(rawUrl)) {
        rawUrl = "https://" + rawUrl;
      }
      const payload = {
        user_id: me.id,
        author,
        title,
        group_title: title,
        batch_id: batchId,
        file_name: rawUrl,
        category: "link",
        subject,
        term,
        size_mb: 0,
        description: desc,
        tags,
        skills,
        reflection: reflection.length ? reflection : null,
        file_url: teamsUrl || rawUrl,
        live_url: liveUrl || null,
        mime_type: "text/uri-list",
        is_public: isPublic,
        visibility: isPublic ? "public" : "private"
      };
      submitArchiveBtn.textContent = "Checking safety...";
      const verdict = await checkUploadSafety([], [title, desc, tags.join(" "), skills.join(" "), reflection.map((e) => e.answer).join(" "), rawUrl].join(`
`));
      if (verdict.flagged) {
        await showSafetyWarning(verdict.reasons);
        return;
      }
      if (safetyCheckUnavailable(verdict))
        return;
      if (verdict.academic && verdict.academic.relevant === false) {
        submitArchiveBtn.textContent = "Choose another file";
        await showAcademicWarning(verdict.academic.reason);
        return;
      }
      if (!await confirmOriginality([], [title, desc, tags.join(" "), skills.join(" "), reflection.map((e) => e.answer).join(" "), rawUrl].join(`
`), title))
        return;
      submitArchiveBtn.textContent = "Archiving...";
      await insertProjectRow(payload);
      archivedCount = 1;
    } else {
      const files = itemFileInput.files;
      if (!files || files.length === 0)
        return;
      const tooBigFile = Array.from(files).find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
      if (tooBigFile) {
        uploadErrorMsg.textContent = `"${tooBigFile.name}" is ${(tooBigFile.size / (1024 * 1024)).toFixed(1)} MB. One file can be up to ${MAX_FILE_MB} MB. Link big videos instead.`;
        uploadErrorMsg.style.display = "block";
        return;
      }
      let totalBatchSize = parseFloat(itemSizeInput.value);
      const currentUsed = getTotalUsedMB();
      if (currentUsed + totalBatchSize > MAX_STORAGE_MB) {
        uploadErrorMsg.textContent = `Cannot upload: exceeds ${MAX_STORAGE_MB} MB limit (${(MAX_STORAGE_MB - currentUsed).toFixed(2)} MB free).`;
        uploadErrorMsg.style.display = "block";
        return;
      }
      const category = itemCategorySelect.value;
      submitArchiveBtn.textContent = "Checking safety...";
      const verdict = await checkUploadSafety(Array.from(files), [title, desc, tags.join(" "), skills.join(" "), reflection.map((e) => e.answer).join(" "), liveUrl].join(`
`));
      if (verdict.flagged) {
        await showSafetyWarning(verdict.reasons);
        return;
      }
      if (safetyCheckUnavailable(verdict))
        return;
      if (verdict.academic && verdict.academic.relevant === false) {
        submitArchiveBtn.textContent = "Choose another file";
        await showAcademicWarning(verdict.academic.reason);
        return;
      }
      const originalityText = [title, desc, tags.join(" "), skills.join(" "), reflection.map((e) => e.answer).join(" "), liveUrl].join(`
`);
      if (!await confirmOriginality(Array.from(files), originalityText, title))
        return;
      submitArchiveBtn.textContent = "Archiving...";
      for (let i = 0;i < files.length; i++) {
        const file = files[i];
        const up = await uploadFile(file, me.id, "projects");
        pendingUploadPaths.push(up.path);
        const fileSizeMB = Math.max(0.01, Number((file.size / (1024 * 1024)).toFixed(4)));
        let fCategory = category;
        if (file.type.startsWith("image/"))
          fCategory = "image";
        else if (file.type.startsWith("video/"))
          fCategory = "video";
        else if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))
          fCategory = "pdf";
        const payload = {
          user_id: me.id,
          author,
          title: files.length > 1 ? `${title} (${i + 1}/${files.length})` : title,
          group_title: title,
          batch_id: files.length > 1 ? batchId : null,
          file_name: file.name,
          category: fCategory,
          subject,
          term,
          size_mb: fileSizeMB,
          description: desc,
          tags,
          skills,
          reflection: reflection.length ? reflection : null,
          file_url: up.url,
          live_url: liveUrl || null,
          storage_path: up.path,
          mime_type: file.type || "application/octet-stream",
          is_public: isPublic,
          visibility: isPublic ? "public" : "private"
        };
        await insertProjectRow(payload);
        pendingUploadPaths.splice(pendingUploadPaths.indexOf(up.path), 1);
        archivedCount++;
      }
    }
    await loadProjects();
    archiveForm.reset();
    if (archiveMode === "teams") {
      teamsFileNote.textContent = "No copy attached — only the Teams link will be archived.";
      itemSizeInput.value = "0.00";
      updateTeamsDetection();
    }
    document.getElementById("shareCommunity").checked = true;
    selectedFileName.textContent = "Click or drag file(s) here (Max 50 MB per file, 50 MB total)";
    resetUploadPreview();
    renderSkillSuggestions();
    resetReflection();
    modal.classList.remove("active");
    showUploadSuccess("Successfully Archived!", archivedCount > 1 ? `${archivedCount} projects were added to your portfolio.` : "Your project is now in your portfolio.");
  } catch (err) {
    let cleanupFailed = false;
    if (pendingUploadPaths.length) {
      const cleanupResults = await Promise.allSettled(pendingUploadPaths.map((path) => removeFile(path)));
      cleanupFailed = cleanupResults.some((result) => result.status === "rejected");
    }
    if (archivedCount > 0) {
      try {
        await loadProjects();
      } catch (loadError) {
        console.warn("Could not refresh partially archived projects:", loadError);
      }
    }
    const prefix = archivedCount > 0 ? `Archive failed after adding ${archivedCount} item(s). ` : "Archive failed: ";
    uploadErrorMsg.textContent = prefix + (err.message || err) + (cleanupFailed ? " Some uploaded files could not be cleaned up." : "");
    uploadErrorMsg.style.display = "block";
  } finally {
    submitArchiveBtn.disabled = false;
    submitArchiveBtn.textContent = "Archive Item(s)";
  }
});
document.getElementById("searchInput").addEventListener("input", (e) => {
  currentSearch = e.target.value;
  renderDashboard();
});
document.getElementById("clearSearchBtn").addEventListener("click", () => {
  document.getElementById("searchInput").value = "";
  currentSearch = "";
  renderDashboard();
});
document.getElementById("subjectFilter").addEventListener("change", (e) => {
  currentSubject = e.target.value;
  renderDashboard();
});
document.getElementById("termFilter").addEventListener("change", (e) => {
  currentTerm = e.target.value;
  renderDashboard();
});
skillFilter.addEventListener("change", (e) => {
  currentSkill = e.target.value;
  renderDashboard();
});
document.querySelectorAll(".filter-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentCategory = btn.getAttribute("data-category");
    renderDashboard();
  });
});
document.getElementById("sortSelect").addEventListener("change", (e) => {
  currentSort = e.target.value;
  renderDashboard();
});
