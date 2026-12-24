import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { User } from './models.js';

export const httpError = (status, message) => Object.assign(new Error(message), { status, expose: true });

const COOKIE = 'session';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };

export function startSession(res, user) {
  const token = jwt.sign({ sub: String(user._id) }, config.jwtSecret, { expiresIn: '30d', audience: 'session' });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: 30 * 86_400_000 });
}
export const endSession = (res) => res.clearCookie(COOKIE, cookieOptions);

export async function requireUser(req, res, next) {
  let id;
  try {
    id = jwt.verify(req.cookies[COOKIE] || '', config.jwtSecret, { audience: 'session', algorithms: ['HS256'] }).sub;
  } catch {
    throw httpError(401, 'Log in to continue.');
  }
  req.user = await User.findById(id);
  if (!req.user) throw httpError(401, 'Log in to continue.');
  next();
}

/** Validates the request body with a zod schema and puts the clean result in req.body. */
export const body = (schema) => (req, res, next) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0].message);
  req.body = parsed.data;
  next();
};
