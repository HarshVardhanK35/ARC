import mongoose from "mongoose";

let connecting: Promise<void> | null = null;

// Concurrent callers share one startup; warm invocations reuse the connection.
export async function connectDb(uri: string): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    connecting = mongoose
      .connect(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 5000 })
      .then(() => undefined)
      .finally(() => {
        connecting = null;
      });
  }
  await connecting;
}
