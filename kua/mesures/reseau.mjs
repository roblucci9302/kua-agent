// Mesure provisoire, jamais réunie : ce que tient un réseau limité à la machine et à un relais, dans le bac de macOS.
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, existsSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import os from "node:os"
import path from "node:path"

const base = readFileSync("packages/kilo-sandbox/src/seatbelt-base.ts", "utf8").split("`")[1]
const tmp = mkdtempSync(path.join(os.tmpdir(), "reseau-"))
const FICHIERS = `(allow file-read*)\n(allow file-write* (subpath "/private/tmp") (subpath "/private/var/folders"))`
const CERTIFICATS = `(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))`
const MACHINE = [
  "(deny network-outbound)",
  "(deny network-inbound)",
  '(allow network-outbound (remote ip "localhost:*"))',
  '(allow network-inbound (local ip "localhost:*"))',
  '(allow network-bind (local ip "*:*"))',
]
const NOMS = '(allow network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))'
const SERVICES = /\s*\(global-name "com\.apple\.(?:networkd|ocspd|trustd\.agent)"\)/g
const profils = {
  temoin: [base, "(allow network-outbound)", "(allow network-inbound)", '(allow network-bind (local ip "*:*"))', CERTIFICATS, FICHIERS],
  machine: [base, ...MACHINE, CERTIFICATS, FICHIERS],
  "machine+noms": [base, ...MACHINE, NOMS, CERTIFICATS, FICHIERS],
  "machine-services": [base.replace(SERVICES, ""), ...MACHINE, FICHIERS],
}

const PERMIS = new Set(["registry.npmjs.org:443", "pypi.org:443", "files.pythonhosted.org:443", "github.com:443"])
const vus = []
const relais = http.createServer((_, rep) => rep.writeHead(403).end())
relais.on("connect", (dem, client) => {
  client.on("error", () => undefined)
  vus.push(dem.url)
  if (!PERMIS.has(dem.url)) return client.end("HTTP/1.1 403 Forbidden\r\n\r\n")
  const [hote, port] = dem.url.split(":")
  const amont = net.connect(Number(port), hote, () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n")
    amont.pipe(client)
    client.pipe(amont)
  })
  amont.on("error", () => client.destroy())
  client.on("close", () => amont.destroy())
})
await new Promise((ok) => relais.listen(0, "127.0.0.1", ok))
const url = `http://kilo:jeton@127.0.0.1:${relais.address().port}`
const PROXY = {
  HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url,
  NO_PROXY: "localhost,127.0.0.1,::1", no_proxy: "localhost,127.0.0.1,::1",
}

const lancer = (profil, commande, env = {}) =>
  new Promise((ok) => {
    const debut = Date.now()
    vus.length = 0
    const enfant = spawn("/usr/bin/sandbox-exec", ["-p", profils[profil].join("\n"), "/bin/bash", "-c", commande], {
      cwd: tmp, env: { PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, npm_config_cache: path.join(tmp, "npm"), ...env },
    })
    let sortie = ""
    for (const flux of [enfant.stdout, enfant.stderr]) flux.on("data", (bout) => (sortie += bout))
    const garde = setTimeout(() => enfant.kill("SIGKILL"), 25_000)
    enfant.on("close", (code, signal) => {
      clearTimeout(garde)
      ok({ code: signal ?? code, ms: Date.now() - debut, sortie: sortie.trim().replace(/\s+/g, " ").slice(0, 260), relais: [...new Set(vus)].join(",") })
    })
  })

const serveur = (hote) => `node -e '
const h=require("http");const s=h.createServer((q,r)=>r.end("bonjour"));
s.on("error",e=>{console.log("ecoute",e.code);process.exit(3)});
s.listen(${hote ? `{port:0,host:"${hote}"}` : "0"},async()=>{const p=s.address().port;
for(const a of ["localhost","127.0.0.1","[::1]"]){await new Promise(f=>{h.get("http://"+a+":"+p,r=>{console.log(a,r.statusCode);r.resume();r.on("end",f)}).on("error",e=>{console.log(a,e.code);f()})})}
process.exit(0)})'`
const noeuds = [["node du PATH", "node"]]
const range = path.join(process.env.RUNNER_TOOL_CACHE ?? "", "node")
if (existsSync(range))
  for (const version of readdirSync(range)) {
    const arch = readdirSync(path.join(range, version)).find((nom) => !nom.endsWith(".complete"))
    noeuds.push([`node ${version}`, path.join(range, version, arch, "bin/node")])
  }

const cas = [
  ["localhost se résout", `node -e 'require("dns").lookup("localhost",{all:true},(e,a)=>console.log(e?e.code:JSON.stringify(a)))'`],
  ["python : localhost", `python3 -c 'import socket;print(socket.getaddrinfo("localhost",80)[0][4])'`],
  ["serveur 127.0.0.1", serveur("127.0.0.1")],
  ["serveur toutes adresses", serveur("")],
  ["nom public (node)", `node -e 'require("dns").lookup("example.com",(e,a)=>console.log(e?e.code:"RESOLU "+a))'`],
  ["nom public (python)", `python3 -c 'import socket;print("RESOLU",socket.getaddrinfo("example.com",443)[0][4])'`],
  ["nom public (dscacheutil)", `dscacheutil -q host -a name example.com; echo fin`],
  ["direct par numéro", `curl -sS -m 8 --noproxy '*' https://1.1.1.1/ -o /dev/null -w '%{http_code}'`],
  ["UDP par numéro", `node -e 'const s=require("dgram").createSocket("udp4");s.send("x",53,"1.1.1.1",e=>{console.log(e?e.code:"ENVOYE");process.exit(0)});s.on("error",e=>{console.log(e.code);process.exit(0)})'`],
]
const parRelais = [
  ["curl permis", `curl -sS -m 15 https://registry.npmjs.org/ -o /dev/null -w '%{http_code}'`],
  ["curl inconnu", `curl -sS -m 15 https://example.com/ -o /dev/null -w '%{http_code}'`],
  ["npm permis", `npm view is-number version`],
  ["npm inconnu", `npm view is-number version --registry=https://example.com --fetch-retries=0`],
  ["pip permis", `python3 -m pip download --no-deps -q -d paquets six && ls paquets`],
  ["git permis", `git ls-remote https://github.com/octocat/Hello-World HEAD`],
  ["git inconnu", `git ls-remote https://example.com/x HEAD`],
  ...noeuds.flatMap(([nom, programme]) => [
    [`${nom} fetch, sans option`, `${programme} -v; ${programme} -e 'fetch("https://registry.npmjs.org/").then(r=>console.log(r.status),e=>console.log(e.message,e.cause?.code,e.cause?.message))'`],
    [`${nom} fetch, NODE_USE_ENV_PROXY`, `NODE_USE_ENV_PROXY=1 ${programme} -e 'fetch("https://registry.npmjs.org/").then(r=>console.log(r.status),e=>console.log(e.message,e.cause?.code,e.cause?.message))'`],
    [`${nom} fetch inconnu, NODE_USE_ENV_PROXY`, `NODE_USE_ENV_PROXY=1 ${programme} -e 'fetch("https://example.com/").then(r=>console.log(r.status),e=>console.log(e.message,e.cause?.code,e.cause?.message))'`],
  ]),
]
const SEUL = process.argv[2]
if (!profils[SEUL]) throw new Error(`profil inconnu : ${SEUL}`)
for (const profil of [SEUL]) {
  for (const [nom, commande] of cas) console.log("MESURE", JSON.stringify({ profil, nom, ...(await lancer(profil, commande)) }))
  for (const [nom, commande] of parRelais) console.log("MESURE", JSON.stringify({ profil, nom, ...(await lancer(profil, commande, PROXY)) }))
}
if (SEUL === "machine") console.log("MESURE", JSON.stringify({ profil: "machine", nom: "serveur local, node avec NODE_USE_ENV_PROXY", ...(await lancer("machine", serveur(""), { ...PROXY, NODE_USE_ENV_PROXY: "1" })) }))

// Un serveur du bac, joint de dehors par l'adresse du réseau local, puis par la machine elle-même.
const locale = Object.values(os.networkInterfaces()).flat().find((une) => une.family === "IPv4" && !une.internal)?.address
for (const profil of ["temoin", "machine"].filter((nom) => nom === SEUL)) {
  const enfant = spawn("/usr/bin/sandbox-exec", ["-p", profils[profil].join("\n"), "node", "-e", 'const s=require("http").createServer((q,r)=>r.end("ok"));s.listen(0,"0.0.0.0",()=>console.log(s.address().port))'], { cwd: tmp })
  const port = await new Promise((ok) => enfant.stdout.once("data", (bout) => ok(String(bout).trim())))
  for (const adresse of ["127.0.0.1", locale]) {
    const vu = spawnSync("curl", ["-sS", "-m", "6", `http://${adresse}:${port}/`], { encoding: "utf8" })
    console.log("MESURE", JSON.stringify({ profil, nom: adresse === locale ? "entrée par le réseau local" : "entrée par la machine", code: vu.status, sortie: (vu.stdout + vu.stderr).trim() }))
  }
  enfant.kill()
}
relais.close()
process.exit(0)
