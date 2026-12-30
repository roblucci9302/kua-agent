// kua_change: fichier propre à Kua (banc public). Le geste « publier » de machine.sh, joué en root sur une machine de GitHub : rien ne
// s'affiche sans une recherche de la clé faite pour cette demande. Et le refus faute de réserve, reconnu aux mots de credit.mjs.
// Usage : node --test ./essais/machine.test.mjs, depuis kua/banc-public. Ne tourne en entier que sur un Linux de GitHub.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { lireCredit } from "../../vrai-modele/credit.mjs";

const MACHINE = fileURLToPath(new URL("../machine.sh", import.meta.url));
const ECHANGES = "/var/lib/kua-banc-echanges";
const SUR_GITHUB = process.env.GITHUB_ACTIONS === "true" && process.platform === "linux";
const root = (...args) => spawnSync("sudo", args, { encoding: "utf8", timeout: 120_000 });
const enBash = (script) => {
  const { status, stderr } = root("bash", "-euc", script);
  assert.equal(status, 0, stderr);
};

test("publier : un verdict d'avant ne laisse rien sortir ; le compte rendu et la ligne sortent après une vraie recherche", { skip: !SUR_GITHUB }, async () => {
  const dossier = mkdtempSync(join(tmpdir(), "kua-publier-"));
  const [rendu, ligne] = [join(dossier, "compte-rendu.txt"), join(dossier, "ligne-duel.json")];
  writeFileSync(rendu, "COMPTE-RENDU\n");
  writeFileSync(ligne, '{"ligne":"DUEL"}\n');
  enBash(`id kua-passerelle > /dev/null 2>&1 || useradd --system --user-group kua-passerelle; mkdir -p ${ECHANGES} /var/lib/kua-banc`);
  try {
    enBash(`echo '{"statut":"absente"}' > ${ECHANGES}/verdict.json`);
    const vieux = root("bash", MACHINE, "publier", rendu, ligne);
    assert.equal(vieux.status, 3, vieux.stdout + vieux.stderr);
    assert.doesNotMatch(vieux.stdout + vieux.stderr, /COMPTE-RENDU|DUEL/);
    assert.notEqual(root("test", "-e", "/var/lib/kua-banc/depot").status, 0);

    for (const [statut, code] of [["absente", 0], ["trouvee", 6]]) {
      enBash(`rm -f ${ECHANGES}/controler`);
      // Une passerelle réduite à sa réponse : elle attend la demande, y lit le dossier, et exige les deux fichiers.
      const reponse = `until [[ -s ${ECHANGES}/controler ]]; do sleep 0.1; done; D="$( cat ${ECHANGES}/controler )"; [[ -s "$D/compte-rendu.txt" && -s "$D/ligne-duel.json" ]]; echo '{"statut":"${statut}"}' > ${ECHANGES}/v.tmp; mv ${ECHANGES}/v.tmp ${ECHANGES}/verdict.json`;
      const passerelle = spawn("sudo", ["timeout", "60", "bash", "-euc", reponse], { stdio: "ignore" });
      const lu = root("bash", MACHINE, "publier", rendu, ligne);
      passerelle.kill();
      assert.equal(lu.status, code, lu.stderr);
      assert.equal(lu.stdout.includes("COMPTE-RENDU"), code === 0);
      assert.equal(root("test", "-e", "/var/lib/kua-banc/depot/ligne-duel.json").status === 0, code === 0);
    }
  } finally {
    root("rm", "-rf", ECHANGES, "/var/lib/kua-banc");
    root("userdel", "kua-passerelle");
    rmSync(dossier, { recursive: true, force: true });
  }
});

test("départ refusé faute de réserve : reconnu, et rien d'autre ne passe pour lui", async () => {
  const motif = /^RESERVE='([^']+)'$/m.exec(readFileSync(MACHINE, "utf8"))?.[1];
  assert.ok(motif, "machine.sh ne dit pas à quoi il reconnaît ce refus");
  const raison = async (statut, data) => (await lireCredit({ adresse: "http://x", cle: "c", limiteMax: 10.7, plafond: 0.3, plancher: 4.54, appeler: async () => new Response(JSON.stringify({ data }), { status: statut }) })).raison;
  const cle = (reste, limite = 10.7) => ({ limit: limite, limit_remaining: reste, limit_reset: null });
  for (const reste of [4.83, 0.2]) assert.match(await raison(200, cle(reste)), new RegExp(motif));
  assert.equal(await raison(200, cle(4.84)), undefined);
  for (const [statut, data] of [[401, {}], [500, {}], [200, {}], [200, cle(5, 20)], [200, cle(5, null)]]) assert.doesNotMatch(await raison(statut, data), new RegExp(motif));
});
