// Deploys an EXACT commit to Render through the Trigger Deploy API (POST /v1/services/{id}/deploys with commitId), then waits for the result.
// Environment: RENDER_API_KEY, RENDER_SERVICE_ID, COMMIT_SHA (full SHA). RENDER_API_BASE is test-only. The key is never logged.
// Note: the API does not turn automatic deploys off; keep Auto-Deploy disabled on the service (render.yaml: autoDeployTrigger: off).
const IN_PROGRESS = new Set(["created", "build_in_progress", "update_in_progress", "pre_deploy_in_progress"]);
const FAILED = new Set(["build_failed", "update_failed", "pre_deploy_failed", "canceled", "deactivated"]);

export async function deployCommit({ key, serviceId, sha, base = "https://api.render.com", fetchImpl = fetch, pollMs = 15_000, timeoutMs = 30 * 60_000, log = console.log }) {
  if (!key) throw new Error("RENDER_API_KEY is not set");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(serviceId ?? "")) throw new Error("RENDER_SERVICE_ID is missing or malformed");
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("COMMIT_SHA must be a full 40-character SHA");
  const headers = { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "application/json" };
  const res = await fetchImpl(`${base}/v1/services/${serviceId}/deploys`, { method: "POST", headers, body: JSON.stringify({ commitId: sha, clearCache: "do_not_clear" }) });
  if (!res.ok) throw new Error(`Render refused the deploy request (HTTP ${res.status})`);
  const deploy = await res.json();
  if (!deploy?.id) throw new Error("Render did not return a deploy id");
  const deployed = deploy.commit?.id;
  if (deployed && deployed !== sha) throw new Error(`Render is deploying ${String(deployed).slice(0, 12)} instead of the requested ${sha.slice(0, 12)}`);
  log(`deploy ${deploy.id} started for ${sha.slice(0, 12)}`);
  const t0 = Date.now();
  let status = deploy.status;
  while (!status || IN_PROGRESS.has(status)) {
    if (Date.now() - t0 > timeoutMs) throw new Error("Timed out waiting for the deploy");
    await new Promise((r) => setTimeout(r, pollMs));
    const s = await fetchImpl(`${base}/v1/services/${serviceId}/deploys/${deploy.id}`, { headers });
    if (!s.ok) throw new Error(`Could not read the deploy status (HTTP ${s.status})`);
    const body = await s.json();
    if (body.commit?.id && body.commit.id !== sha) throw new Error("The deploy commit changed unexpectedly");
    status = body.status;
    log(`deploy ${deploy.id}: ${status}`);
  }
  if (status === "live") return { id: deploy.id, status };
  if (FAILED.has(status)) throw new Error(`Deploy finished with status ${status}`);
  throw new Error(`Deploy finished with unexpected status ${status}`);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("deploy-render.mjs")) {
  deployCommit({ key: process.env.RENDER_API_KEY, serviceId: process.env.RENDER_SERVICE_ID, sha: process.env.COMMIT_SHA, base: process.env.RENDER_API_BASE ?? "https://api.render.com" })
    .then((r) => console.log(`deploy ${r.id} is live`))
    .catch((e) => {
      console.error(`deployment failed: ${e.message}`);
      process.exit(1);
    });
}
