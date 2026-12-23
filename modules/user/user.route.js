const router = require("express").Router();
const { ObjectId } = require("mongodb");
const db = require("../../config/db");
const { verifyUser, sellerOnly } = require("../../middlewares/auth");

const listings = db.collection("listings");
const applications = db.collection("sellerApplications");
router.use(verifyUser);

router.get("/me", async (req, res) => {
  const application = await applications.findOne({ userId: req.user._id });
  res.send({ user: req.user, application });
});

router.patch("/me", async (req, res) => {
  const fields = ["name", "image", "phone", "address", "businessName", "businessDescription"];
  const update = { updatedAt: new Date() };
  for (const key of fields) if (typeof req.body?.[key] === "string") update[key] = req.body[key].trim();
  if (update.name === "") return res.status(400).send({ message: "Name is required" });
  await db.collection("users").updateOne({ _id: req.user._id }, { $set: update });
  res.send({ message: "Profile updated" });
});

router.post("/apply", async (req, res) => {
  const { businessName, businessDescription, nidOrDocument } = req.body || {};
  if (req.user.role !== "user") return res.status(400).send({ message: "Only buyers can apply" });
  if (!businessName?.trim() || !businessDescription?.trim() || !String(nidOrDocument).startsWith("https://")) {
    return res.status(400).send({ message: "Fill all fields with a valid document link" });
  }
  await applications.updateOne(
    { userId: req.user._id },
    { $set: { businessName, businessDescription, nidOrDocument, status: "pending", createdAt: new Date() } },
    { upsert: true }
  );
  res.send({ message: "Application submitted" });
});

router.get("/listings", sellerOnly, async (req, res) => {
  res.send(await listings.find({ sellerId: req.user._id, status: { $ne: "deleted" } }).sort({ createdAt: -1 }).toArray());
});

router.patch("/listings/:id", sellerOnly, async (req, res) => {
  const { title, description, price } = req.body || {};
  if (!ObjectId.isValid(req.params.id) || !title?.trim() || !description?.trim() || !(Number(price) > 0)) {
    return res.status(400).send({ message: "Invalid details" });
  }
  const result = await listings.updateOne(
    { _id: new ObjectId(req.params.id), sellerId: req.user._id, status: { $nin: ["sold", "deleted"] } },
    { $set: { title: title.trim(), description: description.trim(), price: Number(price), status: "pending", updatedAt: new Date() } }
  );
  if (!result.matchedCount) return res.status(400).send({ message: "Cannot edit this listing" });
  res.send(result);
});

// soft delete keeps order history
router.delete("/listings/:id", sellerOnly, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).send({ message: "Invalid id" });
  res.send(await listings.updateOne({ _id: new ObjectId(req.params.id), sellerId: req.user._id }, { $set: { status: "deleted" } }));
});

module.exports = router;