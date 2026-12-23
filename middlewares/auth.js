const { ObjectId } = require("mongodb");
const db = require("../config/db");

let jwks;

async function verifyUser(req, res, next) {
  try {
    const { createRemoteJWKSet, jwtVerify } = await import("jose");
    const url = process.env.CLIENT_URL;
    jwks ||= createRemoteJWKSet(new URL(`${url}/api/auth/jwks`));
    const token = req.headers.authorization?.split(" ")[1];
    const { payload } = await jwtVerify(token, jwks, { issuer: url, audience: url });
    const user = await db.collection("users").findOne({ _id: new ObjectId(payload.id) });
    if (!user || user.isBanned) return res.status(403).send({ message: "Access denied" });
    req.user = user;
    next();
  } catch {
    res.status(401).send({ message: "Please login again" });
  }
}

const adminOnly = (req, res, next) =>
  req.user.role === "admin" ? next() : res.status(403).send({ message: "Admin only" });

const sellerOnly = (req, res, next) =>
  req.user.role === "seller" && req.user.sellerStatus === "approved"
    ? next()
    : res.status(403).send({ message: "Approved sellers only" });

module.exports = { verifyUser, adminOnly, sellerOnly };