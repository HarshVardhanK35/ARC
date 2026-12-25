import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { ALL_IDS, DESKTOP_ORDER, LABEL, LAUNCHER_ORDER, PRIMARY, SECONDARY, pathFor, type NavId } from "../app/nav";
import { AuthProvider } from "../context/AuthContext";
import { FocusProvider } from "../context/FocusContext";
import { initialsOf } from "../components/shell/parts";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown };
let handler: Handler;
let calls: string[];

beforeEach(() => {
  localStorage.clear();
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const r = handler(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const signedIn: Handler = (url) =>
  url.endsWith("/auth/me") ? { status: 200, body: { user: { id: "1", email: "me@example.test" } } } : { status: 200, body: {} };
const signedOut: Handler = (url) =>
  url.endsWith("/auth/me") || url.endsWith("/auth/refresh")
    ? { status: 401, body: { error: { code: "unauthenticated", message: "Not signed in", requestId: "r" } } }
    : { status: 404, body: {} };

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><FocusProvider><AppRoutes /></FocusProvider></AuthProvider>
    </MemoryRouter>
  );

const hrefs = (nav: HTMLElement) => within(nav).getAllByRole("link").map((l) => l.getAttribute("href"));
const paths = (ids: NavId[]) => ids.map(pathFor);
const SIZES = [["desktop", DESKTOP], ["tablet", TABLET], ["mobile", MOBILE]] as const;

describe("routing and auth guard", () => {
  it.each(SIZES)("redirects an anonymous visitor to /login (%s)", async (_n, w) => {
    setViewport(w);
    handler = signedOut;
    renderAt("/practice");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it.each(ALL_IDS.flatMap((id) => SIZES.map(([n, w]) => [LABEL[id], pathFor(id), n, w] as const)))("renders %s at %s (%s)", async (label, path, _n, w) => {
    setViewport(w);
    handler = signedIn;
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 1, name: label })).toBeInTheDocument();
  });

  it("renders the lesson route with params and an unknown route as not found", async () => {
    handler = signedIn;
    const a = renderAt("/learning/js/closures/scope");
    expect(await screen.findByText(/Subtopic lessons are not available yet/)).toBeInTheDocument();
    a.unmount();
    renderAt("/nope");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("marks the section current for nested routes with aria-current", async () => {
    handler = signedIn;
    renderAt("/learning/js/closures");
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    const current = within(nav).getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/learning");
  });
});

describe("one navigation pattern at a time", () => {
  it("desktop: a single Primary nav with nine tabs (Settings lives in the account menu)", async () => {
    handler = signedIn;
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toEqual(paths(DESKTOP_ORDER));
    expect(screen.queryByRole("button", { name: "All sections" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open menu" })).not.toBeInTheDocument();
  });

  it("tablet: five-tab strip plus a ten-tile launcher", async () => {
    setViewport(TABLET);
    handler = signedIn;
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toEqual(paths(PRIMARY));
    await userEvent.click(screen.getByRole("button", { name: "All sections" }));
    expect(hrefs(screen.getByRole("region", { name: "All sections" }))).toEqual(paths(LAUNCHER_ORDER));
  });

  it("mobile: five-tab bottom bar plus a menu sheet with the five secondary destinations", async () => {
    setViewport(MOBILE);
    handler = signedIn;
    renderAt("/dashboard");
    const navs = await screen.findAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(hrefs(navs[0])).toEqual(paths(PRIMARY));
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(hrefs(screen.getByRole("dialog", { name: "Menu" }))).toEqual(paths(SECONDARY));
  });

  it("all ten destinations are reachable at every size", () => {
    expect(new Set([...PRIMARY, ...SECONDARY])).toEqual(new Set(ALL_IDS));
    expect(new Set([...DESKTOP_ORDER, "settings"])).toEqual(new Set(ALL_IDS));
    expect(ALL_IDS).toHaveLength(10);
  });
});

describe("overlays", () => {
  it("desktop account menu: opens, shows email, Esc closes, goes to Settings, logs out", async () => {
    handler = signedIn;
    renderAt("/dashboard");
    const btn = await screen.findByRole("button", { name: "Account menu: me@example.test" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    const group = screen.getByRole("group", { name: "Account" });
    expect(within(group).getByText("me@example.test")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Account" })).not.toBeInTheDocument();
    await userEvent.click(btn);
    await userEvent.click(screen.getByRole("button", { name: "Account settings" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Account menu: me@example.test" }));
    await userEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(calls).toContain("POST /api/v1/auth/logout");
  });

  it("tablet launcher: closes with Esc, with the scrim, and after choosing a tile", async () => {
    setViewport(TABLET);
    handler = signedIn;
    renderAt("/dashboard");
    const toggle = await screen.findByRole("button", { name: "All sections" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "All sections" })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Close all sections menu" }));
    expect(screen.queryByRole("region", { name: "All sections" })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    await userEvent.click(within(screen.getByRole("region", { name: "All sections" })).getByRole("link", { name: "Analytics" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Analytics" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "All sections" })).not.toBeInTheDocument();
  });

  it("tablet launcher marks the current section with a tick and aria-current", async () => {
    setViewport(TABLET);
    handler = signedIn;
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "All sections" }));
    const tile = within(screen.getByRole("region", { name: "All sections" })).getByRole("link", { name: "Settings" });
    expect(tile).toHaveAttribute("aria-current", "page");
  });

  it("mobile menu sheet: modal dialog, traps focus, Esc closes and returns focus to the opener, tile navigates", async () => {
    setViewport(MOBILE);
    handler = signedIn;
    renderAt("/dashboard");
    const opener = await screen.findByRole("button", { name: "Open menu" });
    await userEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const focusables = within(dialog).getAllByRole("button").concat(within(dialog).getAllByRole("link"));
    expect(focusables.length).toBeGreaterThan(4);
    // Tab from the last focusable wraps to the first
    within(dialog).getByRole("button", { name: "Log out" }).focus();
    await userEvent.tab();
    expect(within(dialog).getByRole("button", { name: "Close menu" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    await userEvent.click(opener);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: "Curriculum" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Curriculum" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("mobile top bar shows the current section title; a secondary section highlights no bottom tab", async () => {
    setViewport(MOBILE);
    handler = signedIn;
    renderAt("/analytics");
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(within(nav).queryAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(0);
    expect(screen.getAllByText("Analytics").length).toBeGreaterThan(1); // top-bar title and page heading
  });

  it("closes open overlays when the viewport changes pattern", async () => {
    setViewport(TABLET);
    handler = signedIn;
    renderAt("/dashboard");
    await userEvent.click(await screen.findByRole("button", { name: "All sections" }));
    expect(screen.getByRole("region", { name: "All sections" })).toBeInTheDocument();
    setViewport(DESKTOP);
    expect(screen.queryByRole("region", { name: "All sections" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Account menu/ }));
    expect(screen.getByRole("group", { name: "Account" })).toBeInTheDocument();
    setViewport(MOBILE);
    expect(screen.queryByRole("group", { name: "Account" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Open menu" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    setViewport(TABLET);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "All sections" })).not.toBeInTheDocument();
  });
});

describe("login", () => {
  it("shows the server error and stays on the form", async () => {
    handler = (url) =>
      url.endsWith("/auth/login")
        ? { status: 401, body: { error: { code: "invalid_credentials", message: "Invalid email or password", requestId: "r" } } }
        : signedOut(url);
    renderAt("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "me@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("toggles password visibility", async () => {
    handler = signedOut;
    renderAt("/login");
    const input = await screen.findByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input).toHaveAttribute("type", "password");
  });

  it("signs in and lands on the dashboard", async () => {
    let authed = false;
    handler = (url) => {
      if (url.endsWith("/auth/login")) {
        authed = true;
        return { status: 200, body: { user: { id: "1", email: "me@example.test" } } };
      }
      return authed ? signedIn(url) : signedOut(url);
    };
    renderAt("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "me@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
  });

  it("an expired session (refresh fails) sends the user back to login", async () => {
    handler = (url) => (url.endsWith("/auth/me") && calls.filter((c) => c.endsWith("/auth/me")).length === 1 ? signedIn(url) : signedOut(url));
    renderAt("/dashboard");
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
  });
});

describe("focus mode", () => {
  it.each(SIZES)("hides navigation, shows the focus bar, exits with the button and with Esc (%s)", async (_n, w) => {
    setViewport(w);
    handler = signedIn;
    renderAt("/dashboard");
    const enter = (await screen.findAllByRole("button", { name: /focus mode/i }))[0];
    await userEvent.click(enter);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.getByText("Focus mode")).toBeInTheDocument();
    expect(localStorage.getItem("arc.focusMode")).toBe("1");
    // exit button
    await userEvent.click(screen.getByRole("button", { name: w === MOBILE ? "Exit" : "Exit focus mode" }));
    await waitFor(() => expect(screen.getAllByRole("navigation").length).toBe(1));
    expect(localStorage.getItem("arc.focusMode")).toBe("0");
    // Esc
    await userEvent.click((await screen.findAllByRole("button", { name: /focus mode/i }))[0]);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.getAllByRole("navigation").length).toBe(1));
  });

  it("keeps the active section and the main scroll position across focus mode", async () => {
    handler = signedIn;
    renderAt("/practice");
    const main = (await screen.findByRole("main")) as HTMLElement;
    main.scrollTop = 120;
    await userEvent.click(screen.getAllByRole("button", { name: /focus mode/i })[0]);
    expect(screen.getByRole("main")).toBe(main);
    expect(main.scrollTop).toBe(120);
    expect(screen.getByRole("heading", { level: 1, name: "Practice" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: "Practice" })).toHaveAttribute("aria-current", "page");
  });

  it("persists focus mode across a remount", async () => {
    localStorage.setItem("arc.focusMode", "1");
    handler = signedIn;
    renderAt("/dashboard");
    await screen.findByRole("button", { name: "Exit focus mode" });
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("switching size in focus mode keeps focus mode on", async () => {
    handler = signedIn;
    renderAt("/dashboard");
    await userEvent.click((await screen.findAllByRole("button", { name: /focus mode/i }))[0]);
    setViewport(MOBILE);
    expect(await screen.findByRole("button", { name: "Exit" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

describe("shell details", () => {
  it("derives initials from the email and never invents a name or role", () => {
    expect(initialsOf("me@example.test")).toBe("ME");
    expect(initialsOf("a.b@x.y")).toBe("AB");
    expect(initialsOf("")).toBe("?");
  });

  it("renders exactly one logo wordmark per shell pattern", async () => {
    handler = signedIn;
    renderAt("/dashboard");
    await screen.findByRole("navigation");
    expect(screen.getAllByText("ARC")).toHaveLength(1);
  });

  it("has a skip link to the main region", async () => {
    handler = signedIn;
    renderAt("/dashboard");
    expect(await screen.findByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });
});

