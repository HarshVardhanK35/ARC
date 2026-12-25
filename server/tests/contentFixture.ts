import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Synthetic content directories for loader/API tests. Not curriculum content; everything lives in a temp dir.
type Any = Record<string, any>;

export const baseCatalog = (): Any => ({
  schemaVersion: 1,
  contentVersion: "t-1",
  categories: [{ id: "lang", title: "Languages", order: 0 }],
  skills: [
    { id: "js", categoryId: "lang", title: "JS", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order: 1, estimatedLearningMinutes: 60, estimatedPracticeMinutes: 60, estimatedAssessmentMinutes: 30, outline: ["Basics"] },
    { id: "ts", categoryId: "lang", title: "TS", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: ["js"], order: 2, outline: [] },
  ],
  topics: [
    { id: "js.t1", skillId: "js", title: "Real topic", importance: "essential", prerequisiteTopicIds: [], order: 1, estimatedLearningMinutes: 20, estimatedPracticeMinutes: 10, lessonPath: "lessons/js/t1.md", exerciseIds: [], assessmentBlueprintId: "bp-1", readiness: "published" },
    { id: "js.fx", skillId: "js", title: "Fixture", importance: "optional", prerequisiteTopicIds: [], order: 2, lessonPath: "lessons/js/fx.md", exerciseIds: [], readiness: "published", fixture: true },
    { id: "js.draft", skillId: "js", title: "Draft topic", importance: "important", prerequisiteTopicIds: [], order: 3, lessonPath: "lessons/js/draft.md", exerciseIds: [], readiness: "draft" },
  ],
  blueprints: [{ id: "bp-1", type: "topic", eligibleTopicIds: ["js.t1"], sections: [{ format: "written", count: 1, weight: 100 }], durationMinutes: 10, requiredPracticalCriteria: [], passThresholdPercent: 85 }],
});

export const baseLessons = (): Record<string, string> => ({
  "lessons/js/t1.md": "# Real topic\n\nBody.\n",
  "lessons/js/fx.md": "# Fixture\n\n```js\nconsole.log(1)\n```\n",
});

export interface Dir {
  dir: string;
  catalog: Any;
  write(rel: string, data: string | Buffer): void;
  writeCatalog(c: Any): void;
  cleanup(): void;
}

const made: string[] = [];

export function makeContentDir(catalog: Any = baseCatalog(), lessons: Record<string, string> = baseLessons()): Dir {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arc-content-"));
  made.push(dir);
  const write = (rel: string, data: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  };
  const writeCatalog = (c: Any) => write("catalog.json", JSON.stringify(c, null, 2));
  writeCatalog(catalog);
  for (const [rel, text] of Object.entries(lessons)) write(rel, text);
  return { dir, catalog, write, writeCatalog, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export const cleanupContentDirs = () => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
};
