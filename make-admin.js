const db = require("./config/db");

db.collection("users")
  .updateOne({ email: process.argv[2] }, { $set: { role: "admin", sellerStatus: null } })
  .then((r) => console.log(r.matchedCount ? "Admin created" : "User not found"))
  .finally(() => process.exit());