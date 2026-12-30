import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { AppError } from "../errors.js";
import { validateAuthInput } from "../middleware/validateAuthInput.js";

function publicUser(user) {
  const id = user.id ?? user._id?.toString();
  return { id, email: user.email, role: user.role };
}

function tokenFor(user, secret) {
  return jwt.sign({ role: user.role }, secret, { subject: String(user.id ?? user._id), expiresIn: "1h" });
}

export function createAuthRouter({ User, jwtSecret }) {
  const router = Router();

  router.post("/register", validateAuthInput, async (req, res, next) => {
    try {
      const email = req.body.email.trim().toLowerCase();
      if (await User.findOne({ email })) {
        throw new AppError(409, "Email is already registered");
      }

      const passwordHash = await bcrypt.hash(req.body.password, 12);
      const user = await User.create({ email, passwordHash, role: "developer" });
      return res.status(201).json({ token: tokenFor(user, jwtSecret), user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/login", validateAuthInput, async (req, res, next) => {
    try {
      const email = req.body.email.trim().toLowerCase();
      const query = User.findOne({ email });
      const user = query?.select ? await query.select("+passwordHash") : await query;
      const valid = user && await bcrypt.compare(req.body.password, user.passwordHash);
      if (!valid) throw new AppError(401, "Invalid email or password");
      return res.json({ token: tokenFor(user, jwtSecret), user: publicUser(user) });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
