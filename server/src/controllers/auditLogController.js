const {pageList, pageError} = require("../services/cursorPagination");
const AuditLog = require("../models/AuditLog");

const getAuditLogs = async (req, res) => {
  try {
    const {items:logs,page} = await pageList(AuditLog, req.query, "audit-logs", {}, q=>q
      .populate("user", "name email role organization")
      .populate("targetUser", "name email role")
      .populate("product", "productId name category"));

    return res.status(200).json({
      success: true,
      count: logs.length,
      logs,
      page,
    });
  } catch (error) {
    if(pageError(error,res)) return;
    console.error("Get audit logs error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching audit logs",
    });
  }
};

module.exports = {
  getAuditLogs,
};