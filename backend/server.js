const crypto = require("crypto");
const path = require("path");
const express = require("express");
const cors = require("cors");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Payload limits
const CHUNK_SIZE = 64 * 1024; // 64 KB chunks
const RANDOM_POOL_SIZE = 1024 * 1024; // 1 MB pre-generated random buffer
const DEFAULT_DOWNLOAD_BYTES = 20 * 1024 * 1024; // 20 MB default
const MIN_DOWNLOAD_BYTES = 1024; // 1 KB minimum
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024; // 50 MB maximum
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB safety cap per POST

// Pre-generate 1 MB of incompressible random data once at startup.
// Avoids per-request CSPRNG CPU overhead on Node / Render containers.
const RANDOM_BUFFER = crypto.randomBytes(RANDOM_POOL_SIZE);

// Intentionally NO compression, express.json(), or body-parser middleware on test routes.
app.set("etag", false);
app.disable("x-powered-by");

// CORS configuration for frontend speed test requests
const corsOptions = {
  origin: "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Cache-Control"],
  exposedHeaders: ["Content-Length"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// Strict no-cache / no-compression header helper applied to all test endpoints
function applyTestHeaders(req, res) {
  if (req.socket && typeof req.socket.setNoDelay === "function") {
    req.socket.setNoDelay(true);
  }
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Content-Encoding", "identity");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

// Health check for Render monitoring
app.get("/health", (req, res) => {
  applyTestHeaders(req, res);
  res.status(200).json({ status: "ok", uptime: Math.round(process.uptime()) });
});

// 1. Ping endpoint: lightweight immediate response
app.get("/ping", (req, res) => {
  applyTestHeaders(req, res);
  res.status(200).json({ t: Date.now() });
});

// 2. Download endpoint: streams pre-generated incompressible bytes with backpressure handling
app.get("/download", (req, res) => {
  applyTestHeaders(req, res);

  const parsed = Number.parseInt(req.query.bytes, 10);
  const totalBytes = Number.isFinite(parsed)
    ? Math.min(Math.max(parsed, MIN_DOWNLOAD_BYTES), MAX_DOWNLOAD_BYTES)
    : DEFAULT_DOWNLOAD_BYTES;

  res.status(200);
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Length", String(totalBytes));
  res.flushHeaders();

  let bytesSent = 0;
  let poolOffset = Math.floor(Math.random() * RANDOM_POOL_SIZE);
  let closed = false;

  res.on("close", () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  function writeLoop() {
    while (bytesSent < totalBytes && !closed) {
      const remaining = totalBytes - bytesSent;
      const poolRemaining = RANDOM_POOL_SIZE - poolOffset;
      const size = Math.min(CHUNK_SIZE, remaining, poolRemaining);
      const slice = RANDOM_BUFFER.subarray(poolOffset, poolOffset + size);

      poolOffset += size;
      if (poolOffset >= RANDOM_POOL_SIZE) {
        poolOffset = 0;
      }

      bytesSent += size;
      const ok = res.write(slice);

      if (!ok) {
        res.once("drain", writeLoop);
        return;
      }
    }

    if (!closed && !res.writableEnded) {
      res.end();
    }
  }

  writeLoop();
});

// 3. Upload endpoint: drains raw incoming stream without buffering or storing to disk
app.post("/upload", (req, res) => {
  applyTestHeaders(req, res);

  let receivedBytes = 0;
  let finished = false;

  function endWithError(status, message) {
    if (finished) return;
    finished = true;
    if (!res.headersSent) {
      res.status(status).json({ error: message, receivedBytes });
    }
    req.destroy();
  }

  req.on("data", (chunk) => {
    receivedBytes += chunk.length;
    if (receivedBytes > MAX_UPLOAD_BYTES) {
      endWithError(413, `Payload exceeds ${MAX_UPLOAD_BYTES} bytes limit`);
    }
  });

  req.on("end", () => {
    if (finished) return;
    finished = true;
    res.status(200).json({ receivedBytes });
  });

  req.on("error", () => {
    endWithError(500, "Upload stream error");
  });

  req.on("aborted", () => {
    finished = true;
  });
});

// Serve static frontend files when running locally or as a single service
app.use(express.static(path.join(__dirname, "..", "frontend")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Speed Test server listening on http://localhost:${PORT}`);
});
