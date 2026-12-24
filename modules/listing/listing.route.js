const router = require("express").Router();
const { ObjectId } = require("mongodb");
const db = require("../../config/db");
const { verifyUser, adminOnly, sellerOnly } = require("../../middlewares/auth");

const listings = db.collection("listings");
const conditions = ["new", "like-new", "used", "refurbished"];
const escape = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.param("id", (req, res, next, id) =>
  ObjectId.isValid(id) ? next() : res.status(400).send({ message: "Invalid id" })
);

router.get("/", async (req, res) => {
  const { search, category, condition, location, min, max, sort } = req.query;
  const filter = { status: "approved" };
  if (search) {
    const regex = { $regex: escape(search), $options: "i" };
    filter.$or = [{ title: regex }, { description: regex }];
  }
  if (category && ObjectId.isValid(category)) filter.categoryId = new ObjectId(String(category));
  if (condition) filter.condition = String(condition);
  if (location) filter.location = { $regex: escape(location), $options: "i" };
  if (min || max) {
    filter.price = {};
    if (Number(min)) filter.price.$gte = Number(min);
    if (Number(max)) filter.price.$lte = Number(max);
  }
  const sorts = { low: { price: 1 }, high: { price: -1 }, popular: { views: -1 }, newest: { createdAt: -1 } };
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit =  9;
  const [data, total] = await Promise.all([
    listings.find(filter).sort(sorts[sort] || sorts.newest).skip((page - 1) * limit).limit(limit).toArray(),
    listings.countDocuments(filter),
  ]);
  res.send({ data, page, totalPages: Math.ceil(total / limit) });
});

router.get("/admin/pending", verifyUser, adminOnly, async (req, res) => {
  res.send(await listings.find({ status: "pending" }).toArray());
});

router.get("/admin/reports", verifyUser, adminOnly, async (req, res) => {
  res.send(await db.collection("reports").find().sort({ createdAt: -1 }).toArray());
});

router.get("/:id", async (req, res) => {
  const listing = await listings.findOneAndUpdate(
    { _id: new ObjectId(req.params.id), status: "approved" },
    { $inc: { views: 1 } },
    { returnDocument: "after" }
  );
  listing ? res.send(listing) : res.status(404).send({ message: "Listing not found" });
});

router.post("/", verifyUser, sellerOnly, async (req, res) => {
  const { title, description, price, categoryId, condition, location, images } = req.body || {};
  const valid =
    title?.trim() && description?.trim() && location?.trim() &&
    Number(price) > 0 && conditions.includes(condition) && ObjectId.isValid(categoryId) &&
    Array.isArray(images) && images.length > 0 &&
    images.every((url) => String(url).startsWith("https://"));
  if (!valid) return res.status(400).send({ message: "Please fill all fields correctly" });

  const category = await db.collection("categories").findOne({ _id: new ObjectId(categoryId), isActive: true });
  if (!category) return res.status(400).send({ message: "Category not found" });

  const result = await listings.insertOne({
    title: title.trim(), description: description.trim(), location: location.trim(),
   price: Number(price), condition, images, categoryId: category._id,
originalPrice: Number(req.body.originalPrice) || null, usedFor: String(req.body.usedFor || "").trim(),
    sellerId: req.user._id, status: "pending", isFeatured: false, views: 0,
    createdAt: new Date(), updatedAt: new Date(),
  });
  res.status(201).send(result);
});

router.patch("/:id/status", verifyUser, adminOnly, async (req, res) => {
  const status = req.body?.status;
  if (!["approved", "rejected"].includes(status)) return res.status(400).send({ message: "Invalid status" });
  res.send(await listings.updateOne(
    { _id: new ObjectId(req.params.id), status: "pending" },
    { $set: { status, updatedAt: new Date() } }
  ));
});

router.post("/:id/report", verifyUser, async (req, res) => {
  const reason = String(req.body?.reason || "").trim();
  if (!reason) return res.status(400).send({ message: "Reason is required" });
  await db.collection("reports").updateOne(
    { listingId: new ObjectId(req.params.id), userId: req.user._id },
    { $set: { reason, createdAt: new Date() } },
    { upsert: true }
  );
  res.send({ message: "Report submitted" });
});

module.exports = router;