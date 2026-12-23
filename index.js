const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 5000;
const client = new MongoClient(process.env.MONGODB_URI);
const db = client.db("bechedaw");

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Bechedaw server is running");
});

app.get("/api/categories", async (req, res) => {
  const result = await db.collection("categories").find().toArray();
  res.send(result);
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});