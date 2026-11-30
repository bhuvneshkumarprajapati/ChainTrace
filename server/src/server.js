
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
require("dotenv").config();

const connectDB = require("./config/db");

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const productRoutes = require("./routes/productRoutes");
const verificationRoutes = require("./routes/verificationRoutes");
const supplyChainRoutes = require("./routes/supplyChainRoutes");
const auditLogRoutes = require("./routes/auditLogRoutes");
const notificationRoutes = require("./routes/notificationRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

// ====================
// Database
// ====================
// Database connection is established before accepting requests.

// ====================
// Security
// ====================
app.use(helmet());

// ====================
// CORS Configuration
// ====================
const allowedOrigins = [
  // Production frontend
  "https://chain-trace-red.vercel.app",
  "https://chaintrace-frontend.onrender.com",

  // Local development
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:5175",
  "http://127.0.0.1:5175",
  "http://localhost:8080",
  "http://127.0.0.1:8080",

  // Additional frontend URLs from Render environment
  ...(process.env.FRONTEND_URL || "")
    .split(",")
    .map((url) => url.trim().replace(/\/+$/, ""))
    .filter(Boolean),
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.replace(/\/+$/, "");

      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      console.warn("Blocked by CORS:", origin);

      return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
  })
);

// ====================
// Body Parser
// ====================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ====================
// Logger
// ====================
app.use(morgan("dev"));

// ====================
// API Routes
// ====================
// Isolated execution mode uses pre-seeded fixtures: disable ordinary writes
// for the entire lifetime of the isolated test process, not just during a job.
const { isolatedMode } = require("./services/migrationExecutionPolicy");
const signedPolicy = require("./services/signedOperationPolicy");
const signedMode = signedPolicy.enabled();
if (process.env.NODE_ENV === "test" && process.env.SECURITY_HARDENING_FIXTURE === "true") throw Error("Hardening fixture uses standalone worker, not HTTP server");
if (process.env.NODE_ENV === "test" && process.env.USER_SIGNED_OPERATIONS_ENABLED === "true" && process.env.WALLET_MIGRATION_EXECUTION_ENABLED === "true") throw Error("Isolated modes are mutually exclusive");
app.use((req,res,next)=>{
  if (!signedMode || req.method==="OPTIONS" || (req.method==="POST" && req.path==="/api/auth/login") ||
    (["GET","HEAD"].includes(req.method) && ["/","/api/health","/api/users/me"].includes(req.path)) ||
    req.path.startsWith("/api/signed-operations/")) return next();
  return res.status(423).json({success:false,message:"Legacy operations disabled in isolated signed mode"});
});
app.use("/api/signed-operations",require("./routes/signedOperationRoutes"));
app.use((req, res, next) => {
  if (!isolatedMode() || req.method === "OPTIONS" ||
    (req.method === "POST" && req.path === "/api/auth/login") ||
    (["GET","HEAD"].includes(req.method) && ["/","/api/health"].includes(req.path)) ||
    req.path.startsWith("/api/users/wallet/migration/execution/")) return next();
  return res.status(423).json({ success: false, message: "Ordinary writes disabled in isolated migration test mode" });
});
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/products", productRoutes);
app.use("/api/verification", verificationRoutes);
app.use("/api/supply-chain", supplyChainRoutes);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/notifications", notificationRoutes);

// ====================
// Health Check
// ====================
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "ChainTrace API is running",
  });
});

app.get("/api/health", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({
    success: ready,
    message: ready ? "ChainTrace backend is healthy" : "Database unavailable",
    database: ready ? "connected" : "disconnected",
  });
});

// ====================
// 404 Handler
// ====================
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found: " + req.originalUrl,
  });
});

// ====================
// Error Handler
// ====================
app.use((err, req, res, next) => {
  if (err.message === "Origin not allowed by CORS") {
    return res.status(403).json({
      success: false,
      message: "Origin not allowed by CORS",
    });
  }

  console.error("Server error:", err.message);

  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

// ====================
// Start Server
// ====================
connectDB().then(() => {
  app.listen(PORT, (isolatedMode() || signedMode) ? "127.0.0.1" : "0.0.0.0", () => {
    console.log("ChainTrace server running on port " + PORT);
  });
}).catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exit(1);
});
