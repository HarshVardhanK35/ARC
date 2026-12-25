import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { loadConfig, AppConfig } from "../src/config/env";
import { createApp } from "../src/app";
import { User } from "../src/models/User";
import { ExerciseProgress } from "../src/models/ExerciseProgress";
import { ExerciseMessage } from "../src/models/ExerciseMessage";
import { AiUsage } from "../src/models/AiUsage";
import { AiRequestLog } from "../src/models/AiRequestLog";
import { SkillProgress } from "../src/models/SkillProgress";
import { TopicProgress } from "../src/models/TopicProgress";
import { AssessmentCompletion } from "../src/models/AssessmentCompletion";
import { Revision } from "../src/models/Revision";
import { InterviewSession } from "../src/models/InterviewSession";
import { InterviewMessage } from "../src/models/InterviewMessage";
import { TrackUnitCompletion } from "../src/models/TrackUnitCompletion";
import { TrackSubmission } from "../src/models/TrackSubmission";
import { LabProgress } from "../src/models/LabProgress";
const PHASE4 = [LabProgress, SkillProgress, TopicProgress, AssessmentCompletion, Revision, InterviewSession, InterviewMessage, TrackUnitCompletion, TrackSubmission];

export const EMAIL = "learner@example.test";
export const PASSWORD = "correct-horse-battery";
export const ORIGIN = "http://localhost:5180";

let mongod: MongoMemoryServer | undefined;

export async function startDb(): Promise<void> {
  mongod = await MongoMemoryServer.create({ binary: { version: process.env.MONGOMS_VERSION ?? "8.2.6" } });
  await mongoose.connect(mongod.getUri("arc_test"));
  await User.init();
  await Promise.all([ExerciseProgress.init(), ExerciseMessage.init(), AiUsage.init(), AiRequestLog.init(), ...PHASE4.map((m) => m.init())]);
}

export async function stopDb(): Promise<void> {
  await mongoose.disconnect();
  await mongod?.stop();
}

export async function resetDb(): Promise<void> {
  await mongoose.connection.dropDatabase();
  await User.syncIndexes();
  await Promise.all([ExerciseProgress.syncIndexes(), ExerciseMessage.syncIndexes(), AiUsage.syncIndexes(), ...PHASE4.map((m) => m.syncIndexes())]);
  await User.create({ email: EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 4) });
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({
      NODE_ENV: "test",
      MONGODB_URI: "unused",
      JWT_ACCESS_SECRET: "test-access-secret",
      JWT_REFRESH_SECRET: "test-refresh-secret",
      APP_ORIGIN: ORIGIN,
    }),
    ...overrides,
  };
}

export const makeApp = (overrides: Partial<AppConfig> = {}) => createApp(testConfig(overrides));
