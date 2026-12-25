const router = require("express").Router();
const { ObjectId } = require("mongodb");
const db = require("../../config/db");
const { verifyUser } = require("../../middlewares/auth");
const c = (name) => db.collection(name);

router.get("/testimonials", async (req, res) => {
  res.send(await c("reviews").aggregate([
    { $match: { rating: { $gte: 4 }, comment: { $ne: "" } } }, { $sort: { createdAt: -1 } }, { $limit: 3 },
    { $lookup: { from: "users", localField: "reviewerId", foreignField: "_id", as: "u" } },
    { $project: { rating: 1, comment: 1, name: { $first: "$u.name" } } },
  ]).toArray());
});

router.get("/seller/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).send({ message: "Invalid id" });
  const item = await c("listings").findOne({ _id: new ObjectId(req.params.id) });
  const seller = item && (await c("users").findOne({ _id: item.sellerId }));
  if (!seller) return res.status(404).send({ message: "Seller not found" });
  const [score] = await c("reviews").aggregate([{ $match: { sellerId: seller._id } }, { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } }]).toArray();
  res.send({ name: seller.businessName || seller.name, rating: score?.avg || 0, count: score?.count || 0 });
});

router.use(verifyUser);

router.get("/overview", async (req, res) => {
  const me = req.user._id;
  const key = req.query.as === "seller" ? "sellerId" : "buyerId";
  const [recent, monthly, statuses, reviews, pending] = await Promise.all([
    c("orders").find({ [key]: me }).sort({ createdAt: -1 }).toArray(),
    c("orders").aggregate([{ $match: { [key]: me, paymentStatus: "paid" } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, value: { $sum: "$amount" } } }, { $sort: { _id: 1 } }]).toArray(),
    c("listings").aggregate([{ $match: { sellerId: me } }, { $group: { _id: "$status", value: { $sum: 1 } } }]).toArray(),
    c("reviews").find(key === "sellerId" ? { sellerId: me } : { reviewerId: me }).sort({ createdAt: -1 }).limit(3).toArray(),
    c("orders").countDocuments({ [key]: me, status: "confirmed" }),
  ]);
  const total = monthly.reduce((sum, m) => sum + m.value, 0);
  res.send({ orders: recent.length, total, pending, wishlist: req.user.wishlist?.length || 0, recent: recent.slice(0, 5), monthly, statuses, reviews });
});

router.get("/orders/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).send({ message: "Invalid id" });
  const me = req.user._id;
  const order = await c("orders").findOne({ _id: new ObjectId(req.params.id), $or: [{ buyerId: me }, { sellerId: me }] });
  if (!order) return res.status(404).send({ message: "Order not found" });
  const [seller, payment] = await Promise.all([c("users").findOne({ _id: order.sellerId }), c("payments").findOne({ orderId: order._id })]);
  res.send({ order, isBuyer: order.buyerId.equals(me), seller: { name: seller?.name, email: seller?.email, phone: seller?.phone }, transactionId: payment?.transactionId });
});

router.get("/reviews", async (req, res) => {
  const list = await c("reviews").find({ reviewerId: req.user._id }).toArray();
  res.send(list.map((r) => ({ _id: r._id, text: `${"★".repeat(r.rating)} ${r.comment}` })));
});

router.post("/wishlist/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).send({ message: "Invalid id" });
  const id = new ObjectId(req.params.id);
  const saved = req.user.wishlist?.some((x) => x.equals(id));
  await c("users").updateOne({ _id: req.user._id }, saved ? { $pull: { wishlist: id } } : { $addToSet: { wishlist: id } });
  res.send({ message: saved ? "Removed from wishlist" : "Saved to wishlist" });
});

router.get("/wishlist", async (req, res) => {
  const items = await c("listings").find({ _id: { $in: req.user.wishlist || [] } }).toArray();
  res.send(items.map((i) => ({ _id: i._id, text: `${i.title} · ৳${i.price}`, href: `/listings/${i._id}` })));
});

router.get("/notifications", async (req, res) => {
  const me = req.user._id;
  const [orders, listings, application] = await Promise.all([
    c("orders").find({ $or: [{ buyerId: me }, { sellerId: me }], paymentStatus: { $ne: "unpaid" } }).sort({ updatedAt: -1 }).limit(10).toArray(),
    c("listings").find({ sellerId: me, status: { $in: ["approved", "rejected"] } }).limit(10).toArray(),
    c("sellerApplications").findOne({ userId: me }),
  ]);
  const notes = orders.map((o) => ({ _id: o._id, text: o.sellerId.equals(me) ? `Order for ${o.title}: ${o.status}` : `Payment ${o.paymentStatus} for ${o.title}: ${o.status}` }));
  listings.forEach((l) => notes.push({ _id: l._id, text: `Your listing "${l.title}" was ${l.status}` }));
  if (application) notes.push({ _id: application._id, text: `Seller application: ${application.status}` });
  res.send(notes);
});

module.exports = router;