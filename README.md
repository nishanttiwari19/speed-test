# Speed Test — Internet Speed Tester & Network Dead-Zone Map

A lightweight, high-precision Internet Speed Tester built with plain **HTML5, CSS3 (dark glassmorphism), Vanilla JavaScript**, and a **Node.js + Express.js** backend — plus an optional crowdsourced **Network Dead-Zone Map** (Leaflet.js + Firebase Cloud Firestore) for local cities like **Bhopal** and **Rewa**.

## Folder Structure

```text
├── backend/
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── index.html
│   ├── style.css
│   ├── firebase-config.js
│   └── app.js
└── README.md
```

## Quick Start (Local)

1. **Install backend dependencies & start the server:**
   ```bash
   cd backend
   npm install
   npm start
   ```
   The Express server runs at `http://localhost:3000` and serves both the measurement API (`/ping`, `/download`, `/upload`, `/health`) and the static `frontend/` app.

2. **Open the app:**
   Visit `http://localhost:3000` in your browser.
   *(You can also serve `frontend/` separately with VS Code Live Server or Netlify/Vercel — it automatically talks to `API_BASE_URL`.)*

## Deploying Backend to Render

1. Push this repo to GitHub.
2. Create a new **Web Service** on [Render](https://render.com) with:
   - **Root Directory:** `backend`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Optional Env Var:** `ALLOWED_ORIGINS` (comma-separated frontend URLs; leave unset to allow all origins).
3. Update `API_BASE_URL` at the top of `frontend/app.js`:
   ```js
   const API_BASE_URL = "https://your-service-name.onrender.com";
   ```

## Enabling Crowdsourced Sync (Firebase Cloud Firestore)

The **Network Map** tab works out of the box in **Local Mode** (`localStorage`). To sync pins across users in real time:

1. Create a Firebase project and enable **Cloud Firestore**.
2. Create a collection rule allowing reads/creates on `speedReports` (validate field types & ranges in production rules).
3. Paste your Firebase web config keys into `frontend/firebase-config.js`.
4. Reload the app — the badge switches to **Live Firestore Sync**.

## API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/health` | `GET` | Health check JSON for Render |
| `/ping` | `GET` | Lightweight `200 OK` JSON for Ping/Jitter |
| `/download?size=5000000` | `GET` | Streams random incompressible bytes (default 5 MB, max 20 MB) |
| `/upload` | `POST` | Drains & discards raw binary stream, returns `{ status: "ok", receivedBytes }` |

All test endpoints disable compression and ETag and send strict `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate, no-transform` headers.
