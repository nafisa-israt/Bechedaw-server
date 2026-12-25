const express = require("express");
const cors = require("cors");
require("dotenv").config();
const db = require("./config/db");

const app = express();
app.set("trust proxy", 1);
const port = process.env.PORT || 5000;

app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

app.get("/", (req, res) => res.send("Bechedaw server is running"));
app.get("/api/categories", async (req, res) => {
  res.send(await db.collection("categories").find({ isActive: true }).toArray());
});

app.use("/api/listings", require("./modules/listing/listing.route"));
app.use("/api/admin", require("./modules/admin/admin.route"));
app.use("/api/orders", require("./modules/order/order.route"));
app.use("/api/ai", require("./modules/ai/ai.route"));
app.use("/api/users", require("./modules/user/user.route"));
app.use("/api/manage", require("./modules/manage/manage.route"));
app.use("/api/extra", require("./modules/extra/extra.route"));
app.use("/api/edit", require("./modules/edit/edit.route"));
app.listen(port, () => console.log(`Server running on port ${port}`));