const router = require("express").Router();
const { ObjectId } = require("mongodb");
const Stripe = require("stripe");
const db = require("../../config/db");
const { verifyUser, adminOnly } = require("../../middlewares/auth");

const c = (name) => db.collection(name);
const rx = (v) => ({ $regex: String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" });
const bad = (res, message) => res.status(400).send({ message });

router.use(verifyUser, adminOnly);
router.param("id", (req, res, next, id) => (ObjectId.isValid(id) ? next() : bad(res, "Invalid id")));

router.get("/analytics", async (req, res) => {
  const month = { $dateToString: { format: "%Y-%m", date: "$createdAt" } };
  const count = (name, by, sum = 1, match = {}) =>
    c(name).aggregate([{ $match: match }, { $group: { _id: by, value: { $sum: sum } } }, { $sort: { _id: 1 } }]).toArray();
  const [revenue, orders, listings, status, categories, applications, sellers] = await Promise.all([
    count("orders", month, "$amount", { paymentStatus: "paid" }),
    count("orders", month),
    count("listings", month),
    count("listings", "$status"),
    c("listings").aggregate([
      { $group: { _id: "$categoryId", value: { $sum: 1 } } },
      { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "cat" } },
      { $project: { _id: { $first: "$cat.name" }, value: 1 } },
      { $sort: { value: -1 } },
    ]).toArray(),
    count("sellerApplications", { $concat: [month, " ", "$status"] }),
    count("listings", "$sellerId", 1),
  ]);
  const names = await c("users").find({ _id: { $in: sellers.map((s) => s._id) } }).toArray();
  const perSeller = sellers.map((s) => ({ _id: names.find((u) => u._id.equals(s._id))?.name, value: s.value }));
  res.send({ "Monthly revenue": revenue, "Monthly orders": orders, "Monthly listings": listings, "Listing status": status, "Popular categories": categories, "Seller applications": applications, "Listings per seller": perSeller });
});

router.get("/users", async (req, res) => {
  const { search, role, sellerStatus } = req.query;
  const filter = {};
  if (search) filter.$or = [{ name: rx(search) }, { email: rx(search) }];
  if (role) filter.role = String(role);
  if (sellerStatus) filter.sellerStatus = String(sellerStatus);
  res.send(await c("users").find(filter).toArray());
});

router.get("/users/:id", async (req, res) => {
  const id = new ObjectId(req.params.id);
  const [orders, listings, sales] = await Promise.all([
    c("orders").find({ buyerId: id }).toArray(),
    c("listings").find({ sellerId: id }).toArray(),
    c("orders").find({ sellerId: id }).toArray(),
  ]);
  res.send({ orders, listings, sales });
});

router.patch("/users/:id", async (req, res) => {
  const changes = {
    ban: { isBanned: true },
    unban: { isBanned: false },
    promote: { role: "seller", sellerStatus: "approved" },
  }[req.body?.action];
  if (!changes) return bad(res, "Invalid action");
  const _id = new ObjectId(req.params.id);
  const result = await c("users").updateOne({ _id, role: { $ne: "admin" } }, { $set: changes });
  if (!result.matchedCount) return bad(res, "Cannot change this user");
  if (req.body.action === "ban") await c("listings").updateMany({ sellerId: _id, status: "approved" }, { $set: { status: "rejected" } });
  res.send(result);
});

router.get("/listings", async (req, res) => {
  const { search, status, sort } = req.query;
  const filter = {};
  if (search) filter.title = rx(search);
  if (status) filter.status = String(status);
  res.send(await c("listings").find(filter).sort(sort === "price" ? { price: 1 } : { createdAt: -1 }).toArray());
});

router.patch("/listings/:id", async (req, res) => {
  const changes = {
    approve: { status: "approved" }, reject: { status: "rejected" }, remove: { status: "deleted" },
    feature: { isFeatured: true }, unfeature: { isFeatured: false },
  }[req.body?.action];
  if (!changes) return bad(res, "Invalid action");
  const result = await c("listings").updateOne({ _id: new ObjectId(req.params.id), status: { $ne: "sold" } }, { $set: changes });
  if (!result.matchedCount) return bad(res, "Sold listings cannot be changed");
  res.send(result);
});

router.get("/categories", async (req, res) => res.send(await c("categories").find().toArray()));

const category = (b = {}) => ({ name: String(b.name || "").trim(), description: String(b.description || ""), image: String(b.image || ""), isActive: b.isActive !== "false" });

router.post("/categories", async (req, res) => {
  const data = category(req.body);
  if (!data.name) return bad(res, "Name is required");
  res.send(await c("categories").insertOne({ ...data, createdAt: new Date() }));
});

router.put("/categories/:id", async (req, res) => {
  const data = category(req.body);
  if (!data.name) return bad(res, "Name is required");
  res.send(await c("categories").updateOne({ _id: new ObjectId(req.params.id) }, { $set: data }));
});

router.delete("/categories/:id", async (req, res) => {
  const _id = new ObjectId(req.params.id);
  if (await c("listings").countDocuments({ categoryId: _id })) return bad(res, "This category has listings");
  res.send(await c("categories").deleteOne({ _id }));
});

router.get("/orders", async (req, res) => {
  const { search, status, paymentStatus, date } = req.query;
  const filter = {};
  if (status) filter.status = String(status);
  if (paymentStatus) filter.paymentStatus = String(paymentStatus);
  if (date && !isNaN(Date.parse(date))) filter.createdAt = { $gte: new Date(date), $lt: new Date(Date.parse(date) + 86400000) };
  if (search) {
    if (ObjectId.isValid(search)) filter._id = new ObjectId(String(search));
    else {
      const found = await c("users").find({ $or: [{ name: rx(search) }, { email: rx(search) }] }).toArray();
      filter.buyerId = { $in: found.map((u) => u._id) };
    }
  }
  res.send(await c("orders").find(filter).sort({ createdAt: -1 }).toArray());
});

router.patch("/orders/:id", async (req, res) => {
  const orderId = new ObjectId(req.params.id);
  const payment = await c("payments").findOne({ orderId, status: "paid" });
  if (!payment) return bad(res, "No paid payment for this order");
  await new Stripe(process.env.STRIPE_SECRET_KEY).refunds.create(
    { payment_intent: payment.gatewayResponse.paymentIntent },
    { idempotencyKey: `refund-${orderId}` }
  );
  await c("payments").updateOne({ _id: payment._id }, { $set: { status: "refunded" } });
  await c("orders").updateOne({ _id: orderId }, { $set: { status: "refunded", paymentStatus: "refunded" } });
  res.send({ message: "Refunded" });
});

router.get("/payments", async (req, res) => {
  const join = (from, localField, as) => ({ $lookup: { from, localField, foreignField: "_id", as } });
  res.send(await c("payments").aggregate([
    join("orders", "orderId", "order"), { $unwind: "$order" },
    join("users", "order.buyerId", "buyer"), join("users", "order.sellerId", "seller"),
    { $project: { orderId: 1, transactionId: 1, amount: 1, method: 1, status: 1, buyer: { $first: "$buyer.name" }, seller: { $first: "$seller.name" } } },
  ]).toArray());
});

router.get("/reviews", async (req, res) => res.send(await c("reviews").find().toArray()));
router.delete("/reviews/:id", async (req, res) => res.send(await c("reviews").deleteOne({ _id: new ObjectId(req.params.id) })));

module.exports = router;