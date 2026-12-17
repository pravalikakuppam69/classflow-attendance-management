require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

if (!SESSION_SECRET || SESSION_SECRET.length < 24) {
  console.error("Set SESSION_SECRET in your .env file (at least 24 characters).");
  process.exit(1);
}

const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "attendance.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    roll_no TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    class_name TEXT NOT NULL,
    email TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    attendance_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Present', 'Absent')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(student_id, attendance_date),
    FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE
  );
`);

const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword || adminPassword.length < 8) {
  console.error("Set ADMIN_PASSWORD in .env (at least 8 characters).");
  process.exit(1);
}
const existingAdmin = db.prepare("SELECT id FROM users WHERE username = ?").get(adminUsername);
if (!existingAdmin) {
  const hash = bcrypt.hashSync(adminPassword, 12);
  db.prepare("INSERT INTO users (username, password_hash) VALUES (?, ?)").run(adminUsername, hash);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  name: "attendance.sid",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 4
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again later." }
});

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Please log in." });
  next();
}
function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value + "T00:00:00Z"));
}
function cleanText(value, max = 100) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function today() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// Authentication
app.post("/api/login", loginLimiter, (req, res) => {
  const username = cleanText(req.body.username, 80);
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: "Could not start session." });
    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ message: "Logged in.", username: user.username });
  });
});

app.post("/api/logout", requireAuth, (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: "Could not log out." });
    res.clearCookie("attendance.sid");
    res.json({ message: "Logged out." });
  });
});

app.get("/api/me", (req, res) => {
  if (!req.session.userId) return res.json({ authenticated: false });
  res.json({ authenticated: true, username: req.session.username });
});

// All routes below this point require an authenticated admin.
app.use("/api", (req, res, next) => {
  if (req.path === "/login" || req.path === "/me") return next();
  requireAuth(req, res, next);
});

// Students
app.get("/api/students", (req, res) => {
  const q = cleanText(req.query.q, 100);
  const className = cleanText(req.query.className, 80);
  let sql = `SELECT s.*,
    (SELECT COUNT(*) FROM attendance a WHERE a.student_id=s.id AND a.status='Present') AS present_count,
    (SELECT COUNT(*) FROM attendance a WHERE a.student_id=s.id) AS total_marked
    FROM students s WHERE 1=1`;
  const params = [];
  if (q) {
    sql += " AND (s.name LIKE ? OR s.roll_no LIKE ? OR s.email LIKE ?)";
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (className) {
    sql += " AND s.class_name = ?";
    params.push(className);
  }
  sql += " ORDER BY s.roll_no COLLATE NOCASE";
  res.json(db.prepare(sql).all(...params));
});

app.post("/api/students", (req, res) => {
  const rollNo = cleanText(req.body.roll_no, 30);
  const name = cleanText(req.body.name, 100);
  const className = cleanText(req.body.class_name, 80);
  const email = cleanText(req.body.email, 120);
  if (!rollNo || !name || !className) {
    return res.status(400).json({ error: "Roll number, name and class are required." });
  }
  try {
    const result = db.prepare(
      "INSERT INTO students (roll_no, name, class_name, email) VALUES (?, ?, ?, ?)"
    ).run(rollNo, name, className, email || null);
    res.status(201).json({ id: result.lastInsertRowid, message: "Student added." });
  } catch (err) {
    if (String(err.code).includes("CONSTRAINT")) return res.status(409).json({ error: "That roll number already exists." });
    res.status(500).json({ error: "Could not add student." });
  }
});

app.put("/api/students/:id", (req, res) => {
  const id = Number(req.params.id);
  const rollNo = cleanText(req.body.roll_no, 30);
  const name = cleanText(req.body.name, 100);
  const className = cleanText(req.body.class_name, 80);
  const email = cleanText(req.body.email, 120);
  if (!Number.isInteger(id) || id < 1 || !rollNo || !name || !className) {
    return res.status(400).json({ error: "Enter valid student details." });
  }
  try {
    const result = db.prepare(
      "UPDATE students SET roll_no=?, name=?, class_name=?, email=? WHERE id=?"
    ).run(rollNo, name, className, email || null, id);
    if (!result.changes) return res.status(404).json({ error: "Student not found." });
    res.json({ message: "Student updated." });
  } catch (err) {
    if (String(err.code).includes("CONSTRAINT")) return res.status(409).json({ error: "That roll number already exists." });
    res.status(500).json({ error: "Could not update student." });
  }
});

app.delete("/api/students/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid student ID." });
  const result = db.prepare("DELETE FROM students WHERE id=?").run(id);
  if (!result.changes) return res.status(404).json({ error: "Student not found." });
  res.json({ message: "Student and associated attendance deleted." });
});

// Attendance
app.get("/api/attendance", (req, res) => {
  const date = req.query.date || today();
  if (!validDate(date)) return res.status(400).json({ error: "Invalid date." });
  const rows = db.prepare(`
    SELECT s.id, s.roll_no, s.name, s.class_name, a.status
    FROM students s LEFT JOIN attendance a
      ON a.student_id=s.id AND a.attendance_date=?
    ORDER BY s.roll_no COLLATE NOCASE
  `).all(date);
  res.json({ date, students: rows });
});

app.post("/api/attendance", (req, res) => {
  const date = req.body.date;
  const records = req.body.records;
  if (!validDate(date) || !Array.isArray(records) || records.length > 1000) {
    return res.status(400).json({ error: "Invalid attendance data." });
  }
  const upsert = db.prepare(`
    INSERT INTO attendance (student_id, attendance_date, status)
    VALUES (?, ?, ?)
    ON CONFLICT(student_id, attendance_date) DO UPDATE SET status=excluded.status
  `);
  const studentExists = db.prepare("SELECT id FROM students WHERE id=?");
  const saveMany = db.transaction(items => {
    for (const item of items) {
      const id = Number(item.student_id);
      if (!Number.isInteger(id) || !studentExists.get(id) ||
          !["Present", "Absent"].includes(item.status)) {
        throw new Error("Invalid student or attendance status.");
      }
      upsert.run(id, date, item.status);
    }
  });
  try {
    saveMany(records);
    res.json({ message: "Attendance saved." });
  } catch (err) {
    res.status(400).json({ error: err.message || "Could not save attendance." });
  }
});

// Dashboard summary
app.get("/api/dashboard", (req, res) => {
  const date = req.query.date || today();
  if (!validDate(date)) return res.status(400).json({ error: "Invalid date." });
  const total = db.prepare("SELECT COUNT(*) AS n FROM students").get().n;
  const marked = db.prepare("SELECT COUNT(*) AS n FROM attendance WHERE attendance_date=?").get(date).n;
  const present = db.prepare("SELECT COUNT(*) AS n FROM attendance WHERE attendance_date=? AND status='Present'").get(date).n;
  const absent = db.prepare("SELECT COUNT(*) AS n FROM attendance WHERE attendance_date=? AND status='Absent'").get(date).n;
  res.json({ date, total, marked, present, absent, unmarked: total - marked });
});

// Date-range report, including each student's attendance percentage.
app.get("/api/reports", (req, res) => {
  const from = req.query.from;
  const to = req.query.to;
  if (!validDate(from) || !validDate(to) || from > to) {
    return res.status(400).json({ error: "Choose a valid date range." });
  }
  const rows = db.prepare(`
    SELECT s.id, s.roll_no, s.name, s.class_name,
      COUNT(a.id) AS total_marked,
      SUM(CASE WHEN a.status='Present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN a.status='Absent' THEN 1 ELSE 0 END) AS absent
    FROM students s
    LEFT JOIN attendance a ON a.student_id=s.id AND a.attendance_date BETWEEN ? AND ?
    GROUP BY s.id
    ORDER BY s.roll_no COLLATE NOCASE
  `).all(from, to).map(row => ({
    ...row,
    present: row.present || 0,
    absent: row.absent || 0,
    percentage: row.total_marked ? Math.round((row.present / row.total_marked) * 100) : 0
  }));
  res.json({ from, to, rows });
});

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => {
  console.log(`Student Attendance System running at http://localhost:${PORT}`);
});
