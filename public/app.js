const $ = id => document.getElementById(id);
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
let studentsCache = [];
let reportCache = [];
let toastTimer;
let dashboardRefreshInProgress = false;

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function animateNumber(id, target, suffix = "") {
  const el = $(id);
  const previous = el.dataset.animatedValue === undefined
    ? Number.parseInt(el.textContent, 10) || 0
    : Number(el.dataset.animatedValue);
  if (previous === target) return;

  el.dataset.animatedValue = String(target);
  const update = value => { el.textContent = `${value}${suffix}`; };
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update(target);
    return;
  }

  const startedAt = performance.now();
  const duration = 550;
  const step = now => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    update(Math.round(previous + (target - previous) * eased));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) showLogin();
    throw new Error(data.error || "Something went wrong.");
  }
  return data;
}
function showLogin() {
  $("appView").classList.add("hidden");
  $("loginView").classList.remove("hidden");
}
function showApp() {
  $("loginView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("todayLabel").textContent = new Date().toLocaleDateString(undefined, { weekday:"short", month:"short", day:"numeric" });
  const t = today();
  $("dashDate").value = t;
  $("attendanceDate").value = t;
  $("reportTo").value = t;
  const start = new Date(); start.setDate(start.getDate() - 6);
  $("reportFrom").value = new Date(start.getTime() - start.getTimezoneOffset()*60000).toISOString().slice(0,10);
  loadDashboard();
  loadStudents();
}
function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join("").toUpperCase();
}
function studentCell(s) {
  return `<div class="student-cell"><span class="student-avatar">${escapeHtml(initials(s.name))}</span><span>${escapeHtml(s.name)}</span></div>`;
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function downloadCsv(filename, headers, rows) {
  const csv = [headers, ...rows].map(row => row.map(value => {
    const text = String(value ?? "");
    const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type:"text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function statusPill(status) {
  if (!status) return '<span class="attendance-pill pill-none">Not marked</span>';
  return `<span class="attendance-pill ${status === "Present" ? "pill-present" : "pill-absent"}">${status}</span>`;
}
function goTo(page) {
  document.querySelectorAll(".page").forEach(el => el.classList.add("hidden"));
  $(page + "Page").classList.remove("hidden");
  document.querySelectorAll(".nav-item").forEach(el => el.classList.toggle("active", el.dataset.page === page));
  $("pageTitle").textContent = ({dashboard:"Overview",students:"Students",attendance:"Attendance",reports:"Reports"})[page];
  if (page === "dashboard") loadDashboard();
  if (page === "students") loadStudents();
  if (page === "attendance") loadAttendance();
  if (page === "reports") loadReports();
}
document.querySelectorAll(".nav-item").forEach(btn => btn.addEventListener("click", () => goTo(btn.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(btn => btn.addEventListener("click", () => goTo(btn.dataset.goto)));

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("loginError").textContent = "";
  try {
    await api("/api/login", { method:"POST", body:JSON.stringify({username:$("username").value,password:$("password").value}) });
    $("password").value = "";
    showApp();
  } catch (err) { $("loginError").textContent = err.message; }
});
$("logoutBtn").addEventListener("click", async () => {
  try { await api("/api/logout", {method:"POST"}); showLogin(); }
  catch (err) { toast(err.message); }
});

async function loadDashboard() {
  if (dashboardRefreshInProgress) return;
  dashboardRefreshInProgress = true;
  const date = $("dashDate").value || today();
  try {
    const [stats, students] = await Promise.all([api(`/api/dashboard?date=${date}`), api("/api/students")]);
    const pct = stats.total ? Math.round(stats.present / stats.total * 100) : 0;
    animateNumber("statTotal", stats.total);
    animateNumber("statPresent", stats.present);
    animateNumber("statAbsent", stats.absent);
    animateNumber("statUnmarked", stats.unmarked);
    animateNumber("presentPct", pct, "%");
    animateNumber("legendPresent", stats.present);
    animateNumber("legendAbsent", stats.absent);
    animateNumber("legendUnmarked", stats.unmarked);
    const presentAngle = stats.total ? stats.present / stats.total * 360 : 0;
    const markedAngle = stats.total ? (stats.present + stats.absent) / stats.total * 360 : 0;
    $("donut").style.setProperty("--present-angle", `${presentAngle}deg`);
    $("donut").style.setProperty("--marked-angle", `${markedAngle}deg`);
    $("recentStudents").innerHTML = students.slice(0,5).map(s => `<tr><td>${studentCell(s)}</td><td>${escapeHtml(s.roll_no)}</td><td>${escapeHtml(s.class_name)}</td><td>${s.total_marked ? Math.round(s.present_count/s.total_marked*100)+"%" : "—"}</td></tr>`).join("");
    if (!students.length) $("recentStudents").innerHTML = '<tr><td colspan="4" class="muted">No students added yet.</td></tr>';
  } catch (err) { toast(err.message); }
  finally { dashboardRefreshInProgress = false; }
}
$("dashDate").addEventListener("change", loadDashboard);
setInterval(() => {
  if (document.visibilityState === "visible" &&
      !$("appView").classList.contains("hidden") &&
      !$("dashboardPage").classList.contains("hidden")) {
    loadDashboard();
  }
}, 10000);

async function loadStudents() {
  try {
    const q = $("studentSearch").value.trim();
    const className = $("classFilter").value;
    studentsCache = await api(`/api/students?q=${encodeURIComponent(q)}&className=${encodeURIComponent(className)}`);
    const classes = [...new Set((await api("/api/students")).map(s=>s.class_name))].sort();
    const filter = $("classFilter");
    const old = filter.value;
    filter.innerHTML = '<option value="">All classes</option>' + classes.map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    filter.value = classes.includes(old) ? old : "";
    $("studentCount").textContent = `${studentsCache.length} students`;
    $("studentsTable").innerHTML = studentsCache.map(s => `<tr>
      <td>${studentCell(s)}</td><td>${escapeHtml(s.roll_no)}</td><td>${escapeHtml(s.class_name)}</td>
      <td>${escapeHtml(s.email || "—")}</td><td>${s.total_marked ? Math.round(s.present_count/s.total_marked*100)+"%" : "—"}</td>
      <td><div class="row-actions"><button class="icon-btn" data-edit="${s.id}" aria-label="Edit student">Edit</button><button class="icon-btn delete" data-delete="${s.id}" aria-label="Delete student">Delete</button></div></td>
    </tr>`).join("");
    $("emptyStudents").classList.toggle("hidden", studentsCache.length !== 0);
    $("studentsTable").classList.toggle("hidden", studentsCache.length === 0);
  } catch (err) { toast(err.message); }
}
let searchTimer;
$("studentSearch").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer=setTimeout(loadStudents,250); });
$("classFilter").addEventListener("change", loadStudents);
$("addStudentBtn").addEventListener("click", () => openStudentModal());
$("downloadStudentsBtn").addEventListener("click", () => {
  if (!studentsCache.length) return toast("There are no students to export.");
  const headers = ["Name", "Roll Number", "Class", "Email", "Attendance Percentage"];
  const rows = studentsCache.map(s => [
    s.name,
    s.roll_no,
    s.class_name,
    s.email || "",
    s.total_marked ? `${Math.round(s.present_count / s.total_marked * 100)}%` : "Not marked"
  ]);
  downloadCsv(`students-${today()}.csv`, headers, rows);
});
function openStudentModal(student) {
  $("studentForm").reset();
  $("studentFormError").textContent = "";
  $("studentId").value = student?.id || "";
  $("modalTitle").textContent = student ? "Edit student" : "Add student";
  $("studentName").value = student?.name || "";
  $("studentRoll").value = student?.roll_no || "";
  $("studentClass").value = student?.class_name || "";
  $("studentEmail").value = student?.email || "";
  $("studentModal").classList.remove("hidden");
  $("studentName").focus();
}
function closeStudentModal() { $("studentModal").classList.add("hidden"); }
$("closeModal").addEventListener("click", closeStudentModal);
$("cancelModal").addEventListener("click", closeStudentModal);
$("studentModal").addEventListener("click", e => { if (e.target === $("studentModal")) closeStudentModal(); });
$("studentsTable").addEventListener("click", async e => {
  const edit = e.target.closest("[data-edit]");
  const del = e.target.closest("[data-delete]");
  if (edit) {
    const student = studentsCache.find(s=>s.id === Number(edit.dataset.edit));
    if (student) openStudentModal(student);
  }
  if (del) {
    const student = studentsCache.find(s=>s.id === Number(del.dataset.delete));
    if (student && confirm(`Delete ${student.name}? Their attendance history will also be deleted.`)) {
      try { await api(`/api/students/${student.id}`, {method:"DELETE"}); toast("Student deleted."); loadStudents(); loadDashboard(); }
      catch (err) { toast(err.message); }
    }
  }
});
$("studentForm").addEventListener("submit", async e => {
  e.preventDefault();
  const id = $("studentId").value;
  const payload = {name:$("studentName").value,roll_no:$("studentRoll").value,class_name:$("studentClass").value,email:$("studentEmail").value};
  try {
    await api(id ? `/api/students/${id}` : "/api/students", {method:id ? "PUT" : "POST",body:JSON.stringify(payload)});
    closeStudentModal(); toast(id ? "Student updated." : "Student added."); loadStudents(); loadDashboard();
  } catch (err) { $("studentFormError").textContent = err.message; }
});

async function loadAttendance() {
  try {
    const data = await api(`/api/attendance?date=${$("attendanceDate").value || today()}`);
    $("attendanceTable").innerHTML = data.students.map(s => `<tr><td>${studentCell(s)}</td><td>${escapeHtml(s.roll_no)}</td><td>${escapeHtml(s.class_name)}</td><td><select class="status-select" data-status-id="${s.id}"><option value="">Choose status</option><option value="Present" ${s.status==="Present"?"selected":""}>Present</option><option value="Absent" ${s.status==="Absent"?"selected":""}>Absent</option></select></td></tr>`).join("");
    $("emptyAttendance").classList.toggle("hidden", data.students.length !== 0);
    $("attendanceTable").classList.toggle("hidden", data.students.length === 0);
  } catch (err) { toast(err.message); }
}
$("attendanceDate").addEventListener("change", loadAttendance);
$("allPresentBtn").addEventListener("click", () => document.querySelectorAll("[data-status-id]").forEach(el=>el.value="Present"));
$("saveAttendanceBtn").addEventListener("click", async () => {
  const records = [...document.querySelectorAll("[data-status-id]")].filter(el=>el.value).map(el=>({student_id:Number(el.dataset.statusId),status:el.value}));
  if (!records.length) return toast("Choose attendance statuses first.");
  try {
    await api("/api/attendance", {method:"POST",body:JSON.stringify({date:$("attendanceDate").value,records})});
    toast("Attendance saved successfully."); loadDashboard();
  } catch (err) { toast(err.message); }
});

async function loadReports() {
  const from = $("reportFrom").value, to = $("reportTo").value;
  if (!from || !to) return;
  try {
    const data = await api(`/api/reports?from=${from}&to=${to}`);
    reportCache = data.rows;
    const totalMarked = data.rows.reduce((sum,r)=>sum+r.total_marked,0);
    const totalPresent = data.rows.reduce((sum,r)=>sum+r.present,0);
    $("reportStudents").textContent = data.rows.length;
    $("reportMarked").textContent = totalMarked;
    $("reportAverage").textContent = totalMarked ? Math.round(totalPresent/totalMarked*100)+"%" : "0%";
    $("reportRange").textContent = `${from} — ${to}`;
    $("reportsTable").innerHTML = data.rows.map(r=>`<tr><td>${studentCell(r)}</td><td>${escapeHtml(r.roll_no)}</td><td>${escapeHtml(r.class_name)}</td><td>${r.present}</td><td>${r.absent}</td><td>${r.total_marked}</td><td><span class="attendance-pill ${r.percentage>=75?"pill-present":"pill-absent"}">${r.percentage}%</span></td></tr>`).join("");
    $("emptyReports").classList.toggle("hidden", data.rows.length !== 0);
    $("reportsTable").classList.toggle("hidden", data.rows.length === 0);
  } catch (err) { toast(err.message); }
}
$("generateReportBtn").addEventListener("click", loadReports);
$("downloadReportBtn").addEventListener("click", () => {
  if (!reportCache.length) return toast("Generate a report before downloading.");
  const headers = ["Name","Roll Number","Class","Present","Absent","Marked Days","Attendance Percentage"];
  const rows = reportCache.map(r=>[r.name,r.roll_no,r.class_name,r.present,r.absent,r.total_marked,r.percentage+"%"]);
  downloadCsv(`attendance-report-${$("reportFrom").value}-to-${$("reportTo").value}.csv`, headers, rows);
});
$("reportFrom").addEventListener("change", () => {});
$("reportTo").addEventListener("change", () => {});

(async function init() {
  try {
    const me = await api("/api/me");
    if (me.authenticated) showApp(); else showLogin();
  } catch { showLogin(); }
})();
