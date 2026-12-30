import { AppError } from "../errors.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthInput(req, _res, next) {
  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || email.length > 254 || !emailPattern.test(email.trim())) {
    return next(new AppError(400, "A valid email is required"));
  }
  if (typeof password !== "string") {
    return next(new AppError(400, "A password is required"));
  }
  const passwordBytes = Buffer.byteLength(password, "utf8");
  if (passwordBytes < 8 || passwordBytes > 72) {
    return next(new AppError(400, "Password must be 8 to 72 bytes"));
  }
  return next();
}
