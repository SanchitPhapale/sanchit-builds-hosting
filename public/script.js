const $ = (selector) => document.querySelector(selector);
const loginView = $("#loginView");
const dashboardView = $("#dashboardView");
const logoutBtn = $("#logoutBtn");
const deployPanel = $("#deployPanel");
const deployForm = $("#deployForm");
const zipInput = $("#zipFile");
const siteFilesInput = $("#siteFiles");
const selectedFiles = $("#selectedFiles");
const deployMessage = $("#deployMessage");
let projects = [];
let toastTimer;

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function setMessage(message, type = "") {
  deployMessage.textContent = message;
  deployMessage.className = `message ${type}`;
}
async function api(url, options = {}) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : {};
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
function setAuthenticated(isAuthenticated) {
  loginView.classList.toggle("hidden", isAuthenticated);
  dashboardView.classList.toggle("hidden", !isAuthenticated);
  logoutBtn.classList.toggle("hidden", !isAuthenticated);
}
function setView(name) {
  const labels = { overview: "Overview", projects: "My websites", deploy: "New deployment" };
  $("#crumbName").textContent = labels[name] || "Overview";
  document.querySelectorAll(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.view === name));
  if (name === "deploy") {
    deployPanel.classList.remove("hidden");
    deployPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (name === "projects") {
    deployPanel.classList.add("hidden");
    $("#recentPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    deployPanel.classList.add("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}
function safeDate(date) {
  try { return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(new Date(date)); }
  catch { return "Recently"; }
}
function renderProjects() {
  $("#navCount").textContent = String(projects.length);
  $("#statSites").textContent = String(projects.length);
  $("#statDeployments").textContent = String(projects.length);
  const list = $("#projectList");
  list.innerHTML = "";
  $("#emptyState").classList.toggle("hidden", projects.length > 0);
  if (!projects.length) return;
  projects.slice(0, 5).forEach(project => {
    const row = document.createElement("article");
    row.className = "project-row";
    const icon = document.createElement("div");
    icon.className = "project-icon";
    icon.textContent = "</>";
    const info = document.createElement("div");
    info.className = "project-info";
    const title = document.createElement("strong");
    title.textContent = project.name;
    const meta = document.createElement("small");
    meta.textContent = `${project.slug} · ${project.files || 0} files · Published ${safeDate(project.createdAt)}`;
    info.append(title, meta);
    const projectMeta = document.createElement("div");
    projectMeta.className = "project-meta";
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = "● PUBLISHED";
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const open = document.createElement("a");
    open.className = "small-button";
    open.textContent = "Open ↗";
    open.href = project.url;
    open.target = "_blank";
    open.rel = "noreferrer";
    const remove = document.createElement("button");
    remove.className = "small-button danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => deleteProject(project.slug, project.name));
    actions.append(open, remove);
    projectMeta.append(badge, actions);
    row.append(icon, info, projectMeta);
    list.append(row);
  });
}
async function loadProjects() {
  const data = await api("/api/projects");
  projects = data.projects || [];
  renderProjects();
}
async function checkServer() {
  try {
    await api("/api/health");
    $("#serverStatus").textContent = "Ready to deploy";
  } catch {
    $("#serverStatus").textContent = "Connection issue";
  }
}
async function init() {
  await checkServer();
  try {
    const session = await api("/api/session");
    setAuthenticated(session.authenticated);
    if (session.authenticated) await loadProjects();
  } catch {
    setAuthenticated(false);
  }
}
$("#loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  $("#loginError").textContent = "";
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    await api("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#password").value }) });
    $("#password").value = "";
    setAuthenticated(true);
    await loadProjects();
    showToast("Welcome to your hosting workspace.");
  } catch (error) {
    $("#loginError").textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Unlock workspace <span>→</span>';
  }
});
logoutBtn.addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } catch { }
  setAuthenticated(false);
  projects = [];
  $("#projectList").innerHTML = "";
  showToast("You have logged out.");
});
function openDeploy() {
  deployPanel.classList.remove("hidden");
  deployPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}
$("#newDeployBtn").addEventListener("click", openDeploy);
$("#emptyDeployBtn").addEventListener("click", openDeploy);
$("#closeDeployBtn").addEventListener("click", () => deployPanel.classList.add("hidden"));
$("#viewAllBtn").addEventListener("click", () => setView("projects"));
document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));
$("#noticeClose").addEventListener("click", () => $(".notice").classList.add("hidden"));
$("#projectName").addEventListener("input", () => {
  if (!$("#projectSlug").dataset.edited) $("#projectSlug").value = slugify($("#projectName").value);
});
$("#projectSlug").addEventListener("input", event => {
  event.target.dataset.edited = "true";
  event.target.value = slugify(event.target.value);
});
function slugify(value) {
  return String(value || "").toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}
function showSelectedFiles() {
  const zip = zipInput.files[0];
  const files = Array.from(siteFilesInput.files || []);
  if (zip && files.length) {
    selectedFiles.textContent = "Choose either a ZIP file or individual files, not both.";
    selectedFiles.classList.remove("hidden");
    return;
  }
  if (zip) selectedFiles.textContent = `Selected ZIP: ${zip.name} (${(zip.size / 1024 / 1024).toFixed(2)} MB)`;
  else if (files.length) selectedFiles.textContent = `${files.length} individual file(s) selected: ${files.slice(0, 5).map(f => f.name).join(", ")}${files.length > 5 ? "…" : ""}`;
  else selectedFiles.textContent = "";
  selectedFiles.classList.toggle("hidden", !(zip || files.length));
}
zipInput.addEventListener("change", () => { if (zipInput.files.length) siteFilesInput.value = ""; showSelectedFiles(); });
siteFilesInput.addEventListener("change", () => { if (siteFilesInput.files.length) zipInput.value = ""; showSelectedFiles(); });
const dropzone = $("#dropzone");
dropzone.addEventListener("dragover", event => { event.preventDefault(); dropzone.classList.add("dragover"); });
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", event => {
  event.preventDefault();
  dropzone.classList.remove("dragover");
  const file = Array.from(event.dataTransfer.files).find(item => /\.zip$/i.test(item.name));
  if (!file) return showToast("Please drop a ZIP file.");
  const transfer = new DataTransfer();
  transfer.items.add(file);
  zipInput.files = transfer.files;
  siteFilesInput.value = "";
  showSelectedFiles();
});
deployForm.addEventListener("submit", async event => {
  event.preventDefault();
  setMessage("");
  const zip = zipInput.files[0];
  const files = Array.from(siteFilesInput.files || []);
  if (!zip && !files.length) return setMessage("Choose a ZIP file or individual website files first.", "error");
  if (zip && files.length) return setMessage("Choose either a ZIP file or individual files, not both.", "error");
  const formData = new FormData();
  formData.append("projectName", $("#projectName").value.trim());
  formData.append("projectSlug", $("#projectSlug").value.trim());
  if (zip) formData.append("zipFile", zip);
  files.forEach(file => formData.append("siteFiles", file, file.name));
  const button = $("#deploySubmit");
  button.disabled = true;
  button.textContent = "Uploading and publishing…";
  try {
    const result = await api("/api/projects", { method: "POST", body: formData });
    await loadProjects();
    deployForm.reset();
    delete $("#projectSlug").dataset.edited;
    showSelectedFiles();
    setMessage(`Published successfully! Your website is available at ${location.origin}${result.project.url}`, "success");
    showToast("Website published successfully.");
  } catch (error) {
    setMessage(error.message, "error");
  } finally {
    button.disabled = false;
    button.innerHTML = 'Upload &amp; publish <span>→</span>';
  }
});
async function deleteProject(slug, name) {
  if (!confirm(`Delete "${name}" and all of its uploaded files? This cannot be undone.`)) return;
  try {
    await api(`/api/projects/${encodeURIComponent(slug)}`, { method: "DELETE" });
    await loadProjects();
    showToast("Project deleted.");
  } catch (error) {
    showToast(error.message);
  }
}
init();
