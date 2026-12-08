// Sternenstaub-Wecker: GitHubs eigener Zeitplan lief für dieses Repo nie von selbst
// (08.12.2026 gemessen). Dieser Cloudflare-Cron stößt deshalb stündlich den
// Datenlauf per workflow_dispatch an. Schlüssel GH_TOKEN: fine-grained, nur dieses
// Repo, nur "Actions: Read and write".
const ZIEL = "https://api.github.com/repos/Aanarilll/sternenstaub/actions/workflows/daten.yml/dispatches";

export default {
  async scheduled(event, env, ctx) {
    const r = await fetch(ZIEL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.GH_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "sternenstaub-wecker",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    // 204 = angenommen. Alles andere laut ins Protokoll (wrangler tail / Dashboard).
    if (r.status !== 204) {
      throw new Error(`workflow_dispatch fehlgeschlagen: ${r.status} ${await r.text()}`);
    }
  },
};
