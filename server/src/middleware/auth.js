import jwt from "jsonwebtoken";

export function requireAuth(secret) {
  return (req, res, next) => {
    const authorization = req.get("authorization");
    if (!authorization || !authorization.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Authentication required" });
    }

    try {
      const payload = jwt.verify(authorization.slice(7), secret);
      if (typeof payload !== "object" || typeof payload.sub !== "string" ||
          !["developer", "admin"].includes(payload.role)) {
        return res.status(401).json({ error: "Authentication required" });
      }
      req.user = { id: payload.sub, role: payload.role };
      return next();
    } catch {
      return res.status(401).json({ error: "Authentication required" });
    }
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: "Forbidden" });
    return next();
  };
}
