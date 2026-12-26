const fs = require("fs");
const db = require("./config/db");

// category: [photo name, title]
const groups = {
  Electronics: [["phone", "iPhone 12, 128GB"], ["laptop", "Core i5 Laptop"], ["headphone", "Wireless Headphone"]],
  Furniture: [["table", "Wooden Study Table"], ["chair", "Office Chair"], ["shelf", "Wooden Bookshelf"]],
  Vehicles: [["cycle", "Road Bicycle"], ["helmet", "Motorbike Helmet"], ["scooter", "Kids Scooter"]],
  Books: [["books", "HSC Physics Book Set"], ["novels", "Bangla Novel Collection"], ["ielts", "IELTS Preparation Books"]],
  Fashion: [["jacket", "Denim Jacket (M)"], ["bag", "Leather Backpack"], ["watch", "Analog Wrist Watch"]],
  "Home Appliances": [["fridge", "Refrigerator 180L"], ["oven", "Microwave Oven"], ["blender", "Kitchen Blender"]],
};

// price, price when new, used for, location
const added = {
  headphone: [1800, 4500, "7 months", "Dhaka"],
  shelf: [3000, 6500, "1 year", "Khulna"],
  scooter: [1600, 3500, "1 year", "Sylhet"],
  ielts: [900, 2000, "6 months", "Dhaka"],
  watch: [1100, 2600, "10 months", "Chattogram"],
  blender: [1300, 3200, "1 year", "Rajshahi"],
};

function findPhoto(name) {
  const ext = ["jpg", "jpeg", "png", "webp"].find((e) => fs.existsSync(`../bechedaw-client/public/items/${name}.${e}`));
  return ext && `/items/${name}.${ext}`;
}

async function run() {
  const listings = db.collection("listings");
  const seller = await db.collection("users").findOne({ role: "seller", sellerStatus: "approved" });
  if (!seller) throw new Error("No approved seller found");

  for (const [category, items] of Object.entries(groups)) {
    const cat = await db.collection("categories").findOne({ name: category });
    if (!cat) throw new Error("Run node seed.js first");

    for (const [name, title] of items) {
      const photo = findPhoto(name);
      const extra = added[name];
      if (extra) {
        const [price, originalPrice, usedFor, location] = extra;
        await listings.updateOne(
          { title },
          { $setOnInsert: { title, price, originalPrice, usedFor, location, condition: "used", description: "Second-hand, tested and in working condition.", categoryId: cat._id, sellerId: seller._id, images: [`https://placehold.co/800x600/png?text=${encodeURIComponent(title)}`], status: "approved", views: 0, createdAt: new Date() } },
          { upsert: true }
        );
      }
      await listings.updateOne({ title }, { $set: { isFeatured: true, ...(photo && { images: [photo] }) } });
      console.log(title, photo ? "- photo added" : `- need ${name}.jpg`);
    }
  }
}

run().catch((e) => console.log(e.message)).finally(() => process.exit());