import { Schema, model, Types } from "mongoose";

// One document per signed-in device. Several can be active at once (multi-device); each rotates its own refresh token.
const sessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    refreshHash: { type: String, required: true, select: false },
    previousRefreshHash: { type: String, select: false },
    previousRefreshAt: { type: Date, select: false },
    userAgent: { type: String, maxlength: 300 },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
  },
  { timestamps: true }
);

// Expired sessions are removed by MongoDB itself.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface SessionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  refreshHash: string;
  previousRefreshHash?: string;
  previousRefreshAt?: Date;
  expiresAt: Date;
  revokedAt?: Date;
}

export const Session = model("Session", sessionSchema);
