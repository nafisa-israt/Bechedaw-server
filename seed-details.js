const fs = require("fs");
const db = require("./config/db");

// file, title, category, price, newPrice, usedFor, condition, location, description
const items = [
  ["phone", "iPhone 12, 128GB", "Electronics", 32000, 85000, "2 years", "used", "Dhaka", "Second-hand. Small marks on the frame. Charger and box included."],
  ["table", "Wooden Study Table", "Furniture", 4500, 9000, "8 months", "like-new", "Chattogram", "Second-hand solid wood table with two drawers. No damage."],
  ["books", "HSC Physics Book Set", "Books", 600, 1100, "1 year", "used", "Sylhet", "Second-hand. Both parts, clean pages, a few pencil marks."],
  ["cycle", "Road Bicycle", "Vehicles", 9500, 18000, "1 year", "used", "Dhaka", "Second-hand, recently serviced. Brakes and gears work."],
  ["helmet", "Motorbike Helmet", "Vehicles", 1500, 3200, "6 months", "like-new", "Rajshahi", "Second-hand, no crash history. Clean inner padding."],
  ["jacket", "Denim Jacket (M)", "Fashion", 800, 2200, "4 months", "like-new", "Dhaka", "Second-hand, washed, no tears."],
  ["bag", "Leather Backpack", "Fashion", 1200, 2800, "1 year", "used", "Khulna", "Second-hand. All zips work."],
  ["fridge", "Refrigerator 180L", "Home Appliances", 14000, 32000, "3 years", "used", "Dhaka", "Second-hand, cooling works well. Minor scratches."],
  ["oven", "Microwave Oven", "Home Appliances", 4000, 9500, "2 years", "refurbished", "Gazipur", "Second-hand, serviced and tested."],
  ["laptop", "Core i5 Laptop", "Electronics", 24000, 65000, "3 years", "used", "Dhaka", "Second-hand. 8GB RAM, 256GB SSD, battery about 2 hours."],
  ["chair", "Office Chair", "Furniture", 2500, 6000, "1 year", "used", "Cumilla", "Second-hand, height adjustment works."],
  ["novels", "Bangla Novel Collection", "Books", 700, 1500, "2 years", "used", "Barishal", "Second-hand, 6 books in good shape."],
];

const photo = (file, title) =>
  fs.existsSync(`../bechedaw-client/public/items/${file}.jpg`)
    ? `/items/${file}.jpg`
    : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#dce5e1"/><text x="400" y="310" font-size="42" text-anchor="middle" fill="#0f4c3a">${title}</text></svg>`)}`;

async function seed() {
  const seller = await db.collection("users").findOne({ role: "seller", sellerStatus: "approved" });
  if (!seller) throw new Error("No approved seller found");

  for (const [i, [file, title, name, price, originalPrice, usedFor, condition, location, description]] of items.entries()) {
    const category = await db.collection("categories").findOne({ name });
    if (!category) throw new Error("Run node seed.js first");
    await db.collection("listings").updateOne(
      { title },
      {
        $set: { price, originalPrice, usedFor, condition, location, description, categoryId: category._id, images: [photo(file, title)], updatedAt: new Date() },
        $setOnInsert: { title, sellerId: seller._id, status: "approved", isFeatured: i < 6, views: 0, createdAt: new Date() },
      },
      { upsert: true }
    );
  }
  console.log("12 listings ready");
}

seed().catch((e) => console.log(e.message)).finally(() => process.exit());