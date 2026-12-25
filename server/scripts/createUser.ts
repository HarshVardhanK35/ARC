// Creates the single ARC user. Usage (PowerShell): $env:ARC_USER_EMAIL="..."; $env:ARC_USER_PASSWORD="..."; npm run create-user
// Refuses to run if a user already exists. There is no public registration endpoint.
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { loadConfig } from "../src/config/env";
import { connectDb } from "../src/config/db";
import { User } from "../src/models/User";

async function main() {
  const config = loadConfig();
  const email = process.env.ARC_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.ARC_USER_PASSWORD;
  if (!email || !password) throw new Error("Set ARC_USER_EMAIL and ARC_USER_PASSWORD");
  if (password.length < 12) throw new Error("Password must be at least 12 characters");
  await connectDb(config.mongodbUri);
  if ((await User.countDocuments()) > 0) throw new Error("A user already exists; ARC is single-user");
  await User.create({ email, passwordHash: await bcrypt.hash(password, 12) });
  console.log("User created");
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
