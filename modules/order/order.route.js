
const router = require("express").Router();
const { ObjectId } = require("mongodb");
const Stripe = require("stripe");
const db = require("../../config/db");
const { verifyUser } = require("../../middlewares/auth");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const orders = db.collection("orders");
const listings = db.collection("listings");
const payments = db.collection("payments");
const reviews = db.collection("reviews");

const clientUrl = () => {
  if (!process.env.CLIENT_URL) {
    throw new Error("CLIENT_URL is not configured");
  }
  return process.env.CLIENT_URL.replace(/\/$/, "");
};

router.param("id", (req, res, next, id) => {
  if (!ObjectId.isValid(id)) {
    return res.status(400).send({ message: "Invalid order ID" });
  }
  next();
});

/*
  CREATE STRIPE CHECKOUT SESSION
  POST /api/orders/checkout
*/
router.post("/checkout", verifyUser, async (req, res) => {
  try {
    const { listingId, address } = req.body || {};

    if (!ObjectId.isValid(listingId)) {
      return res.status(400).send({ message: "Invalid listing" });
    }

    if (typeof address !== "string" || address.trim().length < 8) {
      return res.status(400).send({ message: "Please provide a valid shipping address" });
    }

    const listing = await listings.findOne({
      _id: new ObjectId(listingId),
      status: "approved",
    });

    if (!listing) {
      return res.status(404).send({ message: "This listing is unavailable" });
    }

    if (String(listing.sellerId) === String(req.user._id)) {
      return res.status(400).send({ message: "You cannot buy your own listing" });
    }

    const amount = Number(listing.price);

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).send({ message: "Invalid listing price" });
    }

    // Stripe requires the amount in the smallest currency unit.
    const order = {
      listingId: listing._id,
      title: listing.title,
      amount,
      buyerId: req.user._id,
      sellerId: listing.sellerId,
      shippingAddress: address.trim(),
      status: "pending",
      paymentStatus: "pending",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const inserted = await orders.insertOne(order);

    try {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
       allowed_payment_method_types: ["card"],
        line_items: [
          {
            price_data: {
              currency: "bdt",
              product_data: {
                name: listing.title,
              },
              unit_amount: Math.round(amount * 100),
            },
            quantity: 1,
          },
        ],
        metadata: {
          orderId: inserted.insertedId.toString(),
          listingId: listing._id.toString(),
        },
        success_url:
          `${clientUrl()}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${clientUrl()}/payment/failed`,
      });

      await orders.updateOne(
        { _id: inserted.insertedId },
        {
          $set: {
            stripeSessionId: session.id,
            updatedAt: new Date(),
          },
        }
      );

      res.status(201).send({ url: session.url });
    } catch (error) {
      await orders.deleteOne({ _id: inserted.insertedId });
      throw error;
    }
  } catch (error) {
    console.error("Checkout error:", error.message);
    res.status(500).send({ message: "Could not start checkout. Please try again." });
  }
});

/*
  VERIFY PAYMENT AFTER STRIPE REDIRECT
  GET /api/orders/verify?session_id=...
*/
router.get("/verify", async (req, res) => {
  try {
    const sessionId = String(req.query.session_id || "");

    if (!sessionId.startsWith("cs_")) {
      return res.status(400).send({ message: "Invalid checkout session" });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status !== "paid") {
      return res.status(400).send({ message: "Payment is not completed" });
    }

    const orderId = session.metadata?.orderId;
    const listingId = session.metadata?.listingId;

    if (!ObjectId.isValid(orderId) || !ObjectId.isValid(listingId)) {
      return res.status(400).send({ message: "Invalid order information" });
    }

    const order = await orders.findOne({
      _id: new ObjectId(orderId),
      stripeSessionId: sessionId,
    });

    if (!order) {
      return res.status(404).send({ message: "Order not found" });
    }

    if (order.paymentStatus === "paid") {
      return res.send({ message: "Payment already verified", status: "success" });
    }

    // Only one buyer can successfully purchase an approved listing.
    const claimed = await listings.updateOne(
      {
        _id: new ObjectId(listingId),
        status: "approved",
      },
      {
        $set: {
          status: "sold",
          updatedAt: new Date(),
        },
      }
    );

    if (!claimed.modifiedCount) {
      // Another buyer may have purchased the item first.
      const paymentIntent = session.payment_intent;

      if (paymentIntent) {
        await stripe.refunds.create({
          payment_intent: paymentIntent }, { idempotencyKey: `sold-out-${orderId}` });
      }

      await orders.updateOne(
        { _id: order._id },
        {
          $set: {
            status: "refunded",
            paymentStatus: "refunded",
            updatedAt: new Date(),
          },
        }
      );

      return res.send({
        message: "Item was already sold. Refund initiated.",
        status: "sold",
      });
    }

    await orders.updateOne(
      { _id: order._id },
      {
        $set: {
          status: "confirmed",
          paymentStatus: "paid",
          paidAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    await payments.updateOne(
      { orderId: order._id },
      {
        $set: {
          orderId: order._id,
          transactionId: session.payment_intent,
          amount: order.amount,
          method: "stripe",
          status: "paid",
          gatewayResponse: {
            paymentIntent: session.payment_intent,
            sessionId,
          },
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );

    res.send({ message: "Payment successful", status: "success" });
  } catch (error) {
    console.error("Payment verification error:", error.message);
    res.status(500).send({ message: "Could not verify payment" });
  }
});

/*
  GET BUYER OR SELLER ORDERS
  GET /api/orders?as=buyer
  GET /api/orders?as=seller
*/
router.get("/", verifyUser, async (req, res) => {
  try {
    const as = req.query.as === "seller" ? "seller" : "buyer";
    const field = as === "seller" ? "sellerId" : "buyerId";

    const list = await orders
      .find({ [field]: req.user._id })
      .sort({ createdAt: -1 })
      .toArray();

    const paid = list.filter((order) => order.paymentStatus === "paid").length;
    const total = list
      .filter((order) => order.paymentStatus === "paid")
      .reduce((sum, order) => sum + Number(order.amount || 0), 0);

    if (as === "seller") {
      const buyers = await db.collection("users").find({ _id: { $in: list.map((o) => o.buyerId) } }, { projection: { name: 1, email: 1 } }).toArray();
      list.forEach((o) => { o.buyer = buyers.find((b) => b._id.equals(o.buyerId)); });
    }
    res.send({ list, paid, total });
  } catch (error) {
    console.error("Orders load error:", error.message);
    res.status(500).send({ message: "Could not load orders" });
  }
});

/*
  UPDATE SHIPPING STATUS
  PATCH /api/orders/:id/status
*/
router.patch("/:id/status", verifyUser, async (req, res) => {
  try {
    const { status } = req.body || {};
    const orderId = new ObjectId(req.params.id);

    const order = await orders.findOne({ _id: orderId });

    if (!order) {
      return res.status(404).send({ message: "Order not found" });
    }

    if (order.paymentStatus !== "paid") {
      return res.status(400).send({ message: "This order has not been paid" });
    }

    if (
      status === "shipped" &&
      String(order.sellerId) === String(req.user._id) &&
      order.status === "confirmed"
    ) {
      await orders.updateOne(
        { _id: orderId, status: "confirmed" },
        { $set: { status: "shipped", shippedAt: new Date(), updatedAt: new Date() } }
      );
      return res.send({ message: "Order marked as shipped" });
    }

    if (
      status === "delivered" &&
      String(order.buyerId) === String(req.user._id) &&
      order.status === "shipped"
    ) {
      await orders.updateOne(
        { _id: orderId, status: "shipped" },
        { $set: { status: "delivered", deliveredAt: new Date(), updatedAt: new Date() } }
      );
      return res.send({ message: "Delivery confirmed" });
    }

    return res.status(403).send({ message: "You cannot perform this action" });
  } catch (error) {
    console.error("Order status error:", error.message);
    res.status(500).send({ message: "Could not update order" });
  }
});

/*
  BUYER REVIEW AFTER DELIVERY
  POST /api/orders/:id/review
*/
router.post("/:id/review", verifyUser, async (req, res) => {
  try {
    const orderId = new ObjectId(req.params.id);
    const rating = Number(req.body?.rating);
    const comment = String(req.body?.comment || "").trim();

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).send({ message: "Rating must be between 1 and 5" });
    }

    const order = await orders.findOne({
      _id: orderId,
      buyerId: req.user._id,
      status: "delivered",
      paymentStatus: "paid",
    });

    if (!order) {
      return res.status(400).send({ message: "Only delivered purchases can be reviewed" });
    }

    const existing = await reviews.findOne({ orderId });

    if (existing) {
      return res.status(409).send({ message: "You have already reviewed this order" });
    }

    await reviews.insertOne({
      orderId,
      listingId: order.listingId,
      reviewerId: req.user._id,
      sellerId: order.sellerId,
      rating,
      comment: comment.slice(0, 1000),
      createdAt: new Date(),
    });

    await orders.updateOne(
      { _id: orderId },
      { $set: { reviewed: true, updatedAt: new Date() } }
    );

    res.status(201).send({ message: "Review submitted" });
  } catch (error) {
    console.error("Review error:", error.message);
    res.status(500).send({ message: "Could not submit review" });
  }
});

module.exports = router;
