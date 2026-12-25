import { Schema, model } from "mongoose";

// Single-user key/value settings (e.g. the selected AI model). Not secret; the Groq key is never stored here.
const appSettingSchema = new Schema({ key: { type: String, required: true, unique: true }, value: { type: String, required: true } }, { timestamps: true });

export const AppSetting = model("AppSetting", appSettingSchema);
