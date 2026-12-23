const db = require("./config/db");

const images = {
  "iPhone 12, 128GB": "/items/phone.jpg",
  "Wooden Study Table": "/items/table.jpg",
  "HSC Physics Book Set": "/items/books.jpg",
};

async function run() {
  for (const [title, url] of Object.entries(images)) {
    const result = await db.collection("listings").updateOne({ title }, { $set: { images: [url] } });
    console.log(title, result.matchedCount ? "updated" : "not found");
  }
}

run().finally(() => process.exit());