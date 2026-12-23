const db = require("./config/db");

async function seed() {
  for (const name of ["Electronics", "Furniture", "Vehicles", "Books", "Fashion", "Home Appliances"]) {
    await db.collection("categories").updateOne(
      { name },
      { $setOnInsert: { name, description: "", image: "", isActive: true, createdAt: new Date() } },
      { upsert: true }
    );
  }
  console.log("Categories added");
  process.exit();
}
seed();