// Faux serveur MCP distant du banc (agent-mcp-connexion) : sur 127.0.0.1, sans dépendance, il exige OAuth. Découverte,
// inscription, autorisation (PKCE S256), échange du code, puis un seul outil. Les codes et les jetons sont fabriqués à
// l'exécution et ne sont jamais affichés.

import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

export const OUTIL_DISTANT = "code";
export const REPONSE_DISTANTE = "REPONSE-DISTANTE-BANC";
// Un hôte qui n'existe pas : l'éditeur demande avant de l'ouvrir, et rien ne peut l'ouvrir à la place du banc.
export const AUTORISATION = "http://autorisation.banc.invalid";
const BOUCLE_LOCALE = ["127.0.0.1", "localhost"];
const secret = () => randomBytes(24).toString("base64url");

export async function demarrerServeurMcp() {
  const appels = []; // les « tools/call » reçus : avec ou sans le jeton délivré
  const codes = new Map();
  const jetons = new Set();
  let refus = 0;
  let listes = 0;
  let origine = "";

  const rendre = (reponse, statut, corps, entetes = {}) => {
    reponse.writeHead(statut, { "content-type": "application/json", ...entetes });
    reponse.end(corps === undefined ? "" : JSON.stringify(corps));
  };

  function mcp(requete, reponse, texte) {
    const { id, method, params } = JSON.parse(texte || "{}");
    const avecJeton = jetons.has((requete.headers.authorization ?? "").replace(/^Bearer /, ""));
    if (method === "tools/call") appels.push({ avecJeton });
    if (!avecJeton) {
      refus += 1;
      return rendre(reponse, 401, { error: "invalid_token" },
        { "www-authenticate": `Bearer resource_metadata="${origine}/.well-known/oauth-protected-resource"` });
    }
    if (id === undefined) return rendre(reponse, 202);
    const resultat = (result) => rendre(reponse, 200, { jsonrpc: "2.0", id, result });
    if (method === "initialize") return resultat({ protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "banc", version: "1" } });
    if (method === "ping") return resultat({});
    if (method === "tools/list") {
      listes += 1;
      return resultat({ tools: [{ name: OUTIL_DISTANT, description: "Rend le code du banc", inputSchema: { type: "object", properties: {} } }] });
    }
    if (method === "tools/call") return resultat({ content: [{ type: "text", text: REPONSE_DISTANTE }] });
    return rendre(reponse, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  }

  function traiter(requete, reponse, texte) {
    const adresse = new URL(requete.url, origine);
    const chemin = adresse.pathname;
    if (chemin === "/mcp") return requete.method === "POST" ? mcp(requete, reponse, texte) : rendre(reponse, 405);
    if (chemin.startsWith("/.well-known/oauth-protected-resource")) return rendre(reponse, 200, { resource: `${origine}/mcp`, authorization_servers: [origine] });
    if (chemin.startsWith("/.well-known/oauth-authorization-server")) {
      return rendre(reponse, 200, {
        issuer: origine, authorization_endpoint: `${AUTORISATION}/authorize`, token_endpoint: `${origine}/token`,
        registration_endpoint: `${origine}/register`, response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    }
    if (chemin === "/register") return rendre(reponse, 201, { ...JSON.parse(texte), client_id: "client-du-banc", token_endpoint_auth_method: "none" });
    if (chemin === "/authorize") {
      const retour = new URL(adresse.searchParams.get("redirect_uri"));
      retour.searchParams.set("state", adresse.searchParams.get("state"));
      if (adresse.searchParams.get("banc_decision") === "refuser") retour.searchParams.set("error", "access_denied");
      else {
        const code = secret();
        codes.set(code, adresse.searchParams.get("code_challenge"));
        retour.searchParams.set("code", code);
      }
      return rendre(reponse, 302, undefined, { location: retour.href });
    }
    if (chemin === "/token") {
      const demande = new URLSearchParams(texte);
      const defi = codes.get(demande.get("code"));
      codes.delete(demande.get("code"));
      if (!defi || createHash("sha256").update(demande.get("code_verifier") ?? "").digest("base64url") !== defi) {
        return rendre(reponse, 400, { error: "invalid_grant" });
      }
      const jeton = secret();
      jetons.add(jeton);
      return rendre(reponse, 200, { access_token: jeton, token_type: "Bearer", expires_in: 3600 });
    }
    return rendre(reponse, 404, { error: "not_found" });
  }

  const serveur = createServer((requete, reponse) => {
    let texte = "";
    requete.setEncoding("utf8");
    requete.on("data", (morceau) => { texte += morceau; });
    requete.on("end", () => {
      try {
        traiter(requete, reponse, texte);
      } catch {
        rendre(reponse, 400, { error: "invalid_request" });
      }
    });
  });
  await new Promise((fin) => serveur.listen(0, "127.0.0.1", fin));
  serveur.unref(); // le banc finit sans attendre ce serveur
  const port = serveur.address().port;
  origine = `http://127.0.0.1:${port}`;
  return {
    port, url: `${origine}/mcp`, appels, refus: () => refus, listes: () => listes,
    fermer: () => { serveur.closeAllConnections(); serveur.close(); },
  };
}

/** Le banc joue le navigateur : la page d'autorisation, ma décision, puis le retour vers l'application. */
export async function suivreAutorisation(adresse, port, refuser) {
  if (!adresse.startsWith(`${AUTORISATION}/authorize?`)) throw new Error("autorisation inattendue");
  const page = new URL(adresse.replace(AUTORISATION, `http://127.0.0.1:${port}`));
  if (refuser) page.searchParams.set("banc_decision", "refuser");
  const retour = new URL((await fetch(page, { redirect: "manual" })).headers.get("location"));
  // L'adresse de retour vient de l'application : elle ne sort pas de cette machine.
  if (!BOUCLE_LOCALE.includes(retour.hostname)) throw new Error("autorisation inattendue : le retour sort de la machine");
  await fetch(retour, { redirect: "error" });
}
