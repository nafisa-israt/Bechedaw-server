const fs = require("fs");
const db = require("./config/db");

// photo | title | category | price | price when new | used for | location
const rows = `
phone|iPhone 12, 128GB|Electronics|32000|85000|2 years|Dhaka
laptop|Core i5 Laptop|Electronics|24000|65000|3 years|Dhaka
headphone|Wireless Headphone|Electronics|1800|4500|7 months|Dhaka
table|Wooden Study Table|Furniture|4500|9000|8 months|Chattogram
chair|Office Chair|Furniture|2500|6000|1 year|Cumilla
shelf|Wooden Bookshelf|Furniture|3000|6500|1 year|Khulna
cycle|Road Bicycle|Vehicles|9500|18000|1 year|Dhaka
helmet|Motorbike Helmet|Vehicles|1500|3200|6 months|Rajshahi
scooter|Kids Scooter|Vehicles|1600|3500|1 year|Sylhet
books|HSC Physics Book Set|Books|600|1100|1 year|Sylhet
novels|Bangla Novel Collection|Books|700|1500|2 years|Barishal
ielts|IELTS Preparation Books|Books|900|2000|6 months|Dhaka
jacket|Denim Jacket (M)|Fashion|800|2200|4 months|Dhaka
bag|Leather Backpack|Fashion|1200|2800|1 year|Khulna
watch|Analog Wrist Watch|Fashion|1100|2600|10 months|Chattogram
fridge|Refrigerator 180L|Home Appliances|14000|32000|3 years|Dhaka
oven|Microwave Oven|Home Appliances|4000|9500|2 years|Gazipur
blender|Kitchen Blender|Home Appliances|1300|3200|1 year|Rajshahi
`.trim().split("\n").map((line) => line.trim().split("|"));

function picture(name, title) {
  const ext = ["jpg", "jpeg", "png", "webp"].find((e) => fs.existsSync(`../bechedaw-client/public/items/${name}.${e}`));
  if (ext) return { found: true, url: `/items/${name}.${ext}` };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#dce5e1"/><text x="400" y="310" font-size="40" text-anchor="middle" fill="#0f4c3a">${title}</text></svg>`;
  return { found: false, url: `data:image/svg+xml,${encodeURIComponent(svg)}` };
}

async function run() {
  const listings = db.collection("listings");
  const seller = await db.collection("users").findOne({ role: "seller" });
  if (!seller) throw new Error("Register a seller account first");

  for (const [name, title, category, price, originalPrice, usedFor, location] of rows) {
    const cat = await db.collection("categories").findOne({ name: category });
    if (!cat) throw new Error("Run node seed.js first");
    const photo = picture(name, title);
    await listings.updateOne(
      { title },
      {
        $set: { price: Number(price), originalPrice: Number(originalPrice), usedFor, location, categoryId: cat._id, isFeatured: true, images: [photo.url] },
        $setOnInsert: { title, condition: "used", description: `Second-hand ${title}, used for ${usedFor}. Tested and working.`, sellerId: seller._id, status: "approved", views: 0, createdAt: new Date() },
      },
      { upsert: true }
    );
    console.log(title, photo.found ? "- photo ok" : `- need ${name}.jpg`);
  }
  console.log("Total approved:", await listings.countDocuments({ status: "approved" }));
}

run().catch((e) => console.log(e.message)).finally(() => process.exit());