require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const AdmZip = require("adm-zip");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const MAX_UPLOAD_MB = Math.max(1, Number(process.env.MAX_UPLOAD_MB || 50));
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const DATA_DIR = path.join(__dirname, "data");
const SITES_DIR = path.join(DATA_DIR, "sites");
const META_FILE = path.join(DATA_DIR, "projects.json");

if (!ADMIN_PASSWORD || !SESSION_SECRET) {
  console.error("Missing ADMIN_PASSWORD or SESSION_SECRET. Copy .env.example to .env and configure both values.");
  process.exit(1);
}
if (ADMIN_PASSWORD.length < 12 || SESSION_SECRET.length < 32) {
  console.error("For safety, ADMIN_PASSWORD must be at least 12 characters and SESSION_SECRET at least 32 characters.");
  process.exit(1);
}

fs.mkdirSync(SITES_DIR, { recursive: true });
if (!fs.existsSync(META_FILE)) fs.writeFileSync(META_FILE, "[]", "utf8");

function readProjects() {
  try {
    const value = JSON.parse(fs.readFileSync(META_FILE, "utf8"));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
function writeProjects(projects) {
  fs.writeFileSync(META_FILE, JSON.stringify(projects, null, 2), "utf8");
}
function safeSlug(input) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
function isAuthenticated(req) {
  return Boolean(req.session && req.session.authenticated === true);
}
function requireAuth(req, res, next) {
  if (!isAuthenticated(req)) return res.status(401).json({ error: "Please log in to continue." });
  next();
}
function isSafeRelativePath(name) {
  if (!name || name.includes("\0") || name.includes("\\")) return false;
  const normalized = path.posix.normalize(name);
  return !normalized.startsWith("../") &&
    normalized !== ".." &&
    !path.posix.isAbsolute(normalized) &&
    !normalized.split("/").some(part => part === "." || part === "..");
}
function ensureInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}
function removeDirectory(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: "100kb" }));
app.use(session({
  name: "sb_hosting_session",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1000, fields: 10 }
});

app.get("/api/health", (req, res) => res.json({ ok: true, service: "Sanchit Builds Hosting" }));
app.get("/api/session", (req, res) => res.json({ authenticated: isAuthenticated(req) }));

app.post("/api/login", loginLimiter, (req, res, next) => {
  const password = String((req.body && req.body.password) || "");
  const expected = Buffer.from(ADMIN_PASSWORD);
  const supplied = Buffer.from(password);
  const matches = expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
  if (!matches) return res.status(401).json({ error: "Incorrect password." });
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.authenticated = true;
    req.session.save(err2 => {
      if (err2) return next(err2);
      res.json({ ok: true });
    });
  });
});
app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("sb_hosting_session", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    res.json({ ok: true });
  });
});

app.get("/api/projects", requireAuth, (req, res) => {
  const projects = readProjects().map(p => ({
    ...p,
    url: `/sites/${encodeURIComponent(p.slug)}/`
  }));
  res.json({ projects });
});

function findIndexHtml(root) {
  const direct = path.join(root, "index.html");
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return root;
  const entries = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory());
  if (entries.length === 1) {
    const nested = path.join(root, entries[0].name);
    const nestedIndex = path.join(nested, "index.html");
    if (fs.existsSync(nestedIndex) && fs.statSync(nestedIndex).isFile()) return nested;
  }
  return root;
}

function writeUploadedFiles(files, targetDir) {
  let written = 0;
  for (const file of files) {
    const original = String(file.originalname || "").replace(/\\/g, "/");
    const clean = path.posix.basename(original);
    if (!clean || clean.startsWith(".") || !isSafeRelativePath(clean)) continue;
    const destination = path.join(targetDir, clean);
    if (!ensureInside(targetDir, destination)) continue;
    fs.writeFileSync(destination, file.buffer);
    written++;
  }
  return written;
}

app.post("/api/projects", requireAuth, upload.fields([
  { name: "zipFile", maxCount: 1 },
  { name: "siteFiles", maxCount: 1000 }
]), (req, res) => {
  let displayName = String(req.body.projectName || "").trim().slice(0, 60);
  let slug = safeSlug(req.body.projectSlug || displayName);
  if (!displayName || !slug) return res.status(400).json({ error: "Enter a valid project name." });

  const projects = readProjects();
  if (projects.some(p => p.slug === slug)) return res.status(409).json({ error: "That project URL is already in use. Choose another project name." });

  const zipFiles = (req.files && req.files.zipFile) || [];
  const siteFiles = (req.files && req.files.siteFiles) || [];
  if (zipFiles.length === 0 && siteFiles.length === 0) return res.status(400).json({ error: "Choose a ZIP file or at least one website file." });
  if (zipFiles.length && siteFiles.length) return res.status(400).json({ error: "Upload either a ZIP file or individual files, not both at once." });

  const staging = path.join(SITES_DIR, `.staging-${crypto.randomBytes(8).toString("hex")}`);
  fs.mkdirSync(staging, { recursive: true });
  try {
    if (zipFiles.length) {
      const zipFile = zipFiles[0];
      if (!/\.zip$/i.test(zipFile.originalname)) throw new Error("The uploaded file must have a .zip extension.");
      let zip;
      try { zip = new AdmZip(zipFile.buffer); } catch { throw new Error("The ZIP file could not be opened."); }
      const entries = zip.getEntries();
      if (entries.length > 5000) throw new Error("The ZIP contains too many files (maximum 5,000).");
      let totalExpanded = 0;
      for (const entry of entries) {
        const rawName = String(entry.entryName || "").replace(/\\/g, "/");
        if (entry.isDirectory) continue;
        if (!isSafeRelativePath(rawName) || rawName.startsWith(".") || rawName.split("/").some(p => p.startsWith("."))) {
          throw new Error("The ZIP contains an unsafe path or hidden file.");
        }
        const data = entry.getData();
        totalExpanded += data.length;
        if (totalExpanded > MAX_UPLOAD_BYTES * 4) throw new Error("The uncompressed ZIP is too large.");
        const destination = path.join(staging, ...rawName.split("/"));
        if (!ensureInside(staging, destination)) throw new Error("The ZIP contains an unsafe path.");
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, data, { flag: "wx" });
      }
    } else {
      const written = writeUploadedFiles(siteFiles, staging);
      if (!written) throw new Error("No valid website files were uploaded. Use a ZIP to preserve folders and assets.");
    }

    const siteRoot = findIndexHtml(staging);
    const indexPath = path.join(siteRoot, "index.html");
    if (!fs.existsSync(indexPath) || !fs.statSync(indexPath).isFile()) {
      throw new Error("Could not find index.html. Put index.html at the ZIP root, or inside one top-level folder.");
    }

  const finalDir = path.join(SITES_DIR, slug);

if (fs.existsSync(finalDir)) {
  throw new Error("A project with that URL already exists.");
}

// Calculate the website root relative to the staging directory
// BEFORE renaming the staging directory.
const storedRoot = path.relative(staging, siteRoot) || ".";

// Move the uploaded website into its permanent project directory.
fs.renameSync(staging, finalDir);

const project = {
  id: crypto.randomUUID(),
  name: displayName,
  slug,
  createdAt: new Date().toISOString(),
  files: countFiles(path.join(finalDir, storedRoot)),
  root: storedRoot
};

projects.unshift(project);
writeProjects(projects);

res.status(201).json({
  ok: true,
  project: {
    ...project,
    url: `/sites/${encodeURIComponent(slug)}/`
  }
});

    projects.unshift(project);
    writeProjects(projects);
    res.status(201).json({ ok: true, project: { ...project, url: `/sites/${encodeURIComponent(slug)}/` } });
  } catch (error) {
    removeDirectory(staging);
    res.status(400).json({ error: error.message || "Upload failed." });
  }
});

function countFiles(dir) {
  let count = 0;
  function walk(current) {
    for (const item of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, item.name);
      if (item.isDirectory()) walk(full);
      else count++;
    }
  }
  walk(dir);
  return count;
}

app.delete("/api/projects/:slug", requireAuth, (req, res) => {
  const slug = safeSlug(req.params.slug);
  const projects = readProjects();
  const index = projects.findIndex(p => p.slug === slug);
  if (index < 0) return res.status(404).json({ error: "Project not found." });
  const dir = path.join(SITES_DIR, slug);
  removeDirectory(dir);
  projects.splice(index, 1);
  writeProjects(projects);
  res.json({ ok: true });
});

app.use("/sites/:slug", (req, res, next) => {
  const slug = safeSlug(req.params.slug);
  const project = readProjects().find(p => p.slug === slug);
  if (!project) return res.status(404).send("Website not found.");
  const siteDir = path.resolve(SITES_DIR, slug, project.root || ".");
  if (!ensureInside(SITES_DIR, siteDir) && siteDir !== SITES_DIR) return res.status(404).send("Website not found.");
  express.static(siteDir, {
    index: "index.html",
    dotfiles: "deny",
    fallthrough: true,
    setHeaders: (res, filePath) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (/\.html?$/i.test(filePath)) res.setHeader("Content-Security-Policy", "default-src 'self' data: blob: https:; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https:; script-src 'self' 'unsafe-inline' https:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    }
  })(req, res, next);
}, (req, res) => res.status(404).send("File not found."));

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE" ? `File too large. Maximum upload size is ${MAX_UPLOAD_MB} MB.` : "Upload limit reached.";
    return res.status(400).json({ error: message });
  }
  console.error(err);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

app.listen(PORT, () => console.log(`Sanchit Builds Hosting running on port ${PORT}`));
