import "@testing-library/jest-dom/vitest";
import { installMatchMedia, setReducedMotion, setViewport, DESKTOP } from "./viewport";

installMatchMedia();
beforeEach(() => {
  setReducedMotion(false);
  setViewport(DESKTOP);
});
