# ClassFlow — Student Attendance Management System

A full-stack attendance management project built with HTML, CSS, JavaScript, Node.js, Express and SQLite.

## Features

- Admin login and logout with hashed passwords
- Dashboard with total, present, absent and unmarked counts
- Add, edit, search, filter and delete students
- Daily attendance marking (Present / Absent)
- Date-range attendance reports and percentage calculations
- Download report as CSV
- SQLite database created automatically

## Requirements

- Node.js 18 or later
- npm

## Setup

1. Extract the project ZIP and open the project folder in VS Code.
2. Open a terminal in that folder.
3. Install dependencies:

   ```bash
   npm install
   ```

4. Create your environment file by copying `.env.example` to `.env`.

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   On macOS/Linux:

   ```bash
   cp .env.example .env
   ```

5. Edit `.env`. Set a long random `SESSION_SECRET` and choose your own admin username and password. The password must be at least 8 characters.

   Example for local development only:

   ```env
   PORT=3000
   SESSION_SECRET=use-a-long-random-secret-string-here-123456
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=YourOwnStrongPassword123!
   ```

6. Start the server:

   ```bash
   npm start
   ```

7. Open **http://localhost:3000** in your browser and sign in with the username and password from `.env`.

The SQLite database is automatically created at `data/attendance.sqlite` after the server starts. Keep the `data` folder to preserve records.

## Development mode

```bash
npm run dev
```

## Project structure

```text
student-attendance-management-system/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── data/                  # created automatically
├── .env.example
├── .gitignore
├── package.json
├── server.js
└── README.md
```

## How to use

1. Sign in as the administrator.
2. Open **Students** and add student details. Roll numbers must be unique.
3. Open **Attendance**, choose a date and select Present or Absent for each student.
4. Click **Save attendance**. You can change a student's status later by saving again for that date.
5. Open **Reports**, select a start and end date, then click **Generate report**.
6. Click **Download CSV** to export the report. Open the CSV file in Excel or Google Sheets.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/login` | Admin login |
| POST | `/api/logout` | Admin logout |
| GET | `/api/me` | Check login status |
| GET | `/api/dashboard?date=YYYY-MM-DD` | Dashboard counts |
| GET | `/api/students` | List/search/filter students |
| POST | `/api/students` | Add student |
| PUT | `/api/students/:id` | Update student |
| DELETE | `/api/students/:id` | Delete student |
| GET | `/api/attendance?date=YYYY-MM-DD` | Read daily attendance |
| POST | `/api/attendance` | Save daily attendance |
| GET | `/api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | Date-range report |

All endpoints except login and session-status require an authenticated admin session.

## Deploy to Render

1. Sign in to [Render](https://render.com/) and connect the GitHub repository `pravalikakuppam69/classflow-attendance-management`.
2. Choose **New > Blueprint**, select the repository, and deploy using `render.yaml`.
3. The blueprint generates `SESSION_SECRET` and `ADMIN_PASSWORD`. Find the generated `ADMIN_PASSWORD` in the service's **Environment** settings; the login username is `admin`.

The free service uses an ephemeral filesystem. Its SQLite database and attendance records may be erased when the service restarts or redeploys, so use this deployment only for a demo and do not enter private student information.

## Important notes

- This is a learning/college project starter. The default session store is Express's in-memory store; use a persistent session store and HTTPS before deploying for real institutional use.
- Set a unique, strong `SESSION_SECRET` and admin password. Do not commit `.env` or the SQLite database to a public repository.
- Deleting a student also deletes that student's attendance records.
- Attendance percentages are calculated from days that have a saved Present or Absent status. Unmarked days are not included.
