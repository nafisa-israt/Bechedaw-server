const router = require("express").Router();
const { ObjectId } = require("mongodb");
const db = require("../../config/db");
const { verifyUser, sellerOnly } = require("../../middlewares/auth");

router.put("/:id", verifyUser, sellerOnly, async (req, res) => {
  const { title, description, price, images } = req.body || {};
  const valid = ObjectId.isValid(req.params.id) && title?.trim() && description?.trim() && Number(price) > 0 &&
    Array.isArray(images) && images.length && images.every((u) => /^(https:\/\/|\/items\/|data:image\/)/.test(u));
  if (!valid) return res.status(400).send({ message: "Fill all fields and add an image" });
  const result = await db.collection("listings").updateOne(
    { _id: new ObjectId(req.params.id), sellerId: req.user._id, status: { $nin: ["sold", "deleted"] } },
    { $set: { title: title.trim(), description: description.trim(), price: Number(price), images, status: "pending", updatedAt: new Date() } }
  );
  if (!result.matchedCount) return res.status(400).send({ message: "Cannot edit this listing" });
  res.send({ message: "Updated" });
});

module.exports = router;