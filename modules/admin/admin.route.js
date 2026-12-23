const router = require("express").Router();
const { ObjectId } = require("mongodb");
const db = require("../../config/db");
const { verifyUser, adminOnly } = require("../../middlewares/auth");

const users = db.collection("users");
const applications = db.collection("sellerApplications");
router.use(verifyUser, adminOnly);

router.get("/overview", async (req, res) => {
  const applied = await applications.find({ status: "pending" }).toArray();
  const [userCount, orders, statuses, pendingListings, pendingSellers] = await Promise.all([
    users.countDocuments(),
    db.collection("orders").countDocuments(),
    db.collection("listings").aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
    db.collection("listings").find({ status: "pending" }).toArray(),
    users.find({ $or: [{ role: "seller", sellerStatus: "pending" }, { _id: { $in: applied.map((a) => a.userId) } }] }).toArray(),
  ]);
  res.send({ users: userCount, orders, statuses, pendingListings, pendingSellers });
});

router.patch("/sellers/:id", async (req, res) => {
  const status = req.body?.status;
  if (!ObjectId.isValid(req.params.id) || !["approved", "rejected"].includes(status)) {
    return res.status(400).send({ message: "Invalid request" });
  }
  const _id = new ObjectId(req.params.id);
  const application = await applications.findOne({ userId: _id });
  const update = { sellerStatus: status, updatedAt: new Date() };
  if (status === "approved") {
    update.role = "seller";
    if (application) {
      update.businessName = application.businessName;
      update.businessDescription = application.businessDescription;
    }
  }
  await users.updateOne({ _id }, { $set: update });
  await applications.updateOne({ userId: _id }, { $set: { status, reviewedBy: req.user._id, reviewedAt: new Date() } });
  res.send({ message: "Updated" });
});

module.exports = router;