
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const { requestTelemetry, apiErrorHandler, notFound } = require("./middleware/apiOperationalSafety");
require("dotenv").config();
const {createHealth, mongoPing, configuredRpcProbe, createMetrics, createIncidents, createShutdown} = require("./services/operationalMonitoring");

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
const metrics=createMetrics();
const emit=event=>console.log(JSON.stringify(event));
const incidents=createIncidents(emit);
const health=createHealth({database:signal=>mongoPing(mongoose.connection,signal),rpc:configuredRpcProbe(),observe:incidents.observe});
let draining=false;

// ====================
// Database
// ====================
// Database connection is established before accepting requests.

// ====================
// Security
// ====================
app.use(requestTelemetry(event=>{metrics.record(event);emit(event);}));
app.use((req,res,next)=>{if(!draining)return next();res.setHeader("Connection","close");return res.status(503).json({success:false,message:"Server draining"});});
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

      const error = new Error("Origin not allowed by CORS");
      error.code = "CHAINTRACE_CORS_DENIED";
      return callback(error);
    },
    credentials: true,
  })
);

// ====================
// Body Parser
// ====================
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb", parameterLimit: 1000 }));

// ====================
// Logger
// ====================
// Request telemetry is installed before CORS and body parsing.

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

app.get("/api/health", async (req, res) => {
  const result=await health.check();
  const ready=!draining&&mongoose.connection.readyState===1&&result.database==="healthy";
  res.setHeader("Cache-Control","no-store");
  res.status(ready ? 200 : 503).json({
    success: ready,
    message: ready ? "ChainTrace backend is healthy" : "Database unavailable",
    database: ready ? "connected" : "disconnected",
    dependencies:result
  });
});

// ====================
// 404 Handler
// ====================
app.use(notFound);

app.use(apiErrorHandler);

// ====================
// Start Server
// ====================
connectDB().then(() => {
  const server=app.listen(PORT, (isolatedMode() || signedMode) ? "127.0.0.1" : "0.0.0.0", () => {
    console.log("ChainTrace server running on port " + PORT);
  });
  // Default-off periodic monitoring; no alert delivery or signer access.
  let timer;
  if(process.env.CHAINTRACE_MONITORING_ENABLED==="true"){
    timer=setInterval(()=>{void health.check();emit({event:"api_metrics",...metrics.snapshot()});},30000);
    timer.unref();
  }
  const shutdown=createShutdown({server,disconnect:()=>mongoose.disconnect(),onDrain:()=>{draining=true;clearInterval(timer);health.stop();},emit,exit:code=>process.exit(code)});
  process.on("SIGTERM",shutdown);
  process.on("SIGINT",shutdown);
  server.on("error",()=>{emit({event:"http_server_error"});void shutdown();});
}).catch(() => {
  console.error("Server startup failed");
  process.exit(1);
});
