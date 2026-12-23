const db = require("./config/db");

const items = [
  ["iPhone 12, 128GB", "Electronics", 32000, "used", "Dhaka", "Good condition with charger and box."],
  ["Wooden Study Table", "Furniture", 4500, "like-new", "Chattogram", "Solid wood table with two drawers."],
  ["HSC Physics Book Set", "Books", 600, "used", "Sylhet", "Clean pages, both parts included."],
];

async function seed() {
  const seller = await db.collection("users").findOne({ role: "seller" });
  if (!seller) throw new Error("Register a seller account first");

  for (const [title, name, price, condition, location, description] of items) {
    const category = await db.collection("categories").findOne({ name });
    if (!category) throw new Error("Run node seed.js first");

    await db.collection("listings").updateOne(
      { title, sellerId: seller._id },
      {
        $setOnInsert: {
          title, description, price, condition, location,
          categoryId: category._id, sellerId: seller._id,
          images: [`https://placehold.co/800x600/png?text=${encodeURIComponent(title)}`],
          status: "approved", isFeatured: true, views: 0,
          createdAt: new Date(), updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
  }
  console.log("Demo listings added");
}

seed()
  .catch((error) => console.log(error.message))
  .finally(() => process.exit());