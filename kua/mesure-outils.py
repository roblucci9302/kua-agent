"""Mesure provisoire (les outils du dossier personnel dans le bac fermé), retirée à la fin de la branche."""
import glob
import json
import os
import subprocess
import sys
import time

D = json.load(open(sys.argv[1]))
PROJET, MAISON, BACS = D["projet"], D["maison"], D["bacs"]
SYSTEME = "/usr/bin:/bin:/usr/sbin:/sbin"
ORDINAIRES = ("USER", "LOGNAME", "SHELL", "TERM", "LANG", "TMPDIR")


def lancer(commande, bac=None, chemin=SYSTEME, ajout="", delai=60, shell="/bin/bash"):
    env = {n: os.environ[n] for n in ORDINAIRES if n in os.environ}
    env.update(HOME=MAISON, PATH=chemin)
    prefixe = []
    if bac:
        d = BACS[bac]
        prefixe = list(d["commande"])
        rang = prefixe.index("-p") + 1
        prefixe[rang] += "\n" + ajout
        prefixe.append("--")
        env.update(d["set"])
    try:
        r = subprocess.run(prefixe + [shell, "-c", commande], cwd=PROJET, env=env, stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=delai)
        return r.returncode, r.stdout.decode(errors="replace").strip()
    except subprocess.TimeoutExpired:
        return "delai", ""


def titre(t):
    print(f"\n######## {t}", flush=True)


def poser(nom, contenu):
    os.makedirs(os.path.dirname(os.path.join(PROJET, nom)) or PROJET, exist_ok=True)
    open(os.path.join(PROJET, nom), "w").write(contenu)


poser("package.json", json.dumps({"name": "appli", "version": "1.0.0", "private": True, "scripts": {"test": "node essai.js"}}))
poser("essai.js", 'console.log(require("kua-local"))\n')
poser("outils/local/package.json", json.dumps({"name": "kua-local", "version": "1.0.0", "main": "i.js", "bin": {"kua-local": "b.js"}}))
poser("outils/local/i.js", 'module.exports = "paquet lu"\n')
poser("outils/local/b.js", '#!/usr/bin/env node\nconsole.log("binaire lance")\n')
poser("Cargo.toml", '[package]\nname = "essai"\nversion = "0.1.0"\nedition = "2021"\n')
poser("src/main.rs", 'fn main() { println!("rust"); }\n')
NVM, HORS = f"{MAISON}/.nvm/versions/node/v24/bin", f"{MAISON}/mes-outils/node-24/bin"
CARGO, BUN, PY = f"{MAISON}/.cargo/bin", f"{MAISON}/.bun/bin", f"{MAISON}/.pyenv/versions/essai/bin"
NPM = ["node --version", "npm --version", "npm install --offline --install-links ./outils/local", "npm test", "npx --no kua-local", "node -e 'process.title=\"x\"; console.log(1)'"]
AILLEURS = os.path.dirname(subprocess.run("ls -d /opt/homebrew/bin/node /usr/local/bin/node 2>/dev/null | head -1", shell=True, capture_output=True, text=True).stdout.strip())

titre("tableau")
for nom, chemin, commandes in [
    ("node nvm", NVM, NPM), ("node hors liste", HORS, NPM), ("node hors liste puis Homebrew", f"{HORS}:{AILLEURS}", NPM),
    ("bun", BUN, ["bun --version", "bun test/x.ts || bun -e 'console.log(1)'", "bun install"]),
    ("python pyenv", PY, ["python3 --version", "python3 -c 'import ssl, json, sys; print(sys.prefix)'", "python3 -m pip --version"]),
    ("cargo", CARGO, ["cargo --version", "rustc --version", "cargo build --offline", "cargo run -q --offline"]),
]:
    for shell in ("/bin/bash", "/bin/zsh") if "node" in nom else ("/bin/bash",):
        for c in commandes:
            rendus = []
            for bac in (None, "ordinaire", "ferme"):
                subprocess.run("rm -rf node_modules target package-lock.json", shell=True, cwd=PROJET) if "install" in c or "build" in c else None
                code, sortie = lancer(c, bac, f"{chemin}:{SYSTEME}", shell=shell)
                rendus.append(f"{code} {sortie[-110:]!r}" if bac == "ferme" or code else str(code))
            print(f"| {nom} {shell[5:]} | {c[:50]} | " + " | ".join(rendus), flush=True)

titre("reouvertures, avec leur temoin")
TOUT = '(allow file-read* (subpath "/"))'
TEMOIN = "cat ~/.npmrc"
print("temoin sans rien", lancer(TEMOIN, "ferme"), "| allow file-read* nu", lancer(TEMOIN, "ferme", ajout="(allow file-read*)"), "| filtre", lancer(TEMOIN, "ferme", ajout=TOUT))
exe = f"{HORS}/node"
P = os.path.dirname(HORS)
JEU = {
    "rien": "", "toute lecture": TOUT, "toute metadonnee": '(allow file-read-metadata (subpath "/"))',
    "metadonnee du programme": f'(allow file-read-metadata (literal "{exe}"))',
    "lecture du programme": f'(allow file-read* (literal "{exe}"))',
    "metadonnee programme+parents": "(allow file-read-metadata " + " ".join(f'(literal "{p}")' for p in [exe, HORS, P, os.path.dirname(P), MAISON]) + ")",
    "lecture programme, metadonnee parents": f'(allow file-read* (literal "{exe}"))(allow file-read-metadata ' + " ".join(f'(literal "{p}")' for p in [HORS, P, os.path.dirname(P), MAISON]) + ")",
    "metadonnee programme+parents, liste du dossier bin": f'(allow file-read* (literal "{HORS}"))(allow file-read-metadata ' + " ".join(f'(literal "{p}")' for p in [exe, P, os.path.dirname(P), MAISON]) + ")",
    "dossier bin lu, metadonnee parents": f'(allow file-read* (subpath "{HORS}"))(allow file-read-metadata ' + " ".join(f'(literal "{p}")' for p in [P, os.path.dirname(P), MAISON]) + ")",
    "prefs+services": "(allow user-preference-read)(allow mach-lookup)(allow ipc-posix-shm*)",
}
for nom, ajout in JEU.items():
    print(nom, "|", lancer(f"'{exe}' -e 'process.title=\"x\"; console.log(\"vivant\")'", "ferme", ajout=ajout), flush=True)

titre("refus du noyau et rapport de plantage")
avant = set(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/*.ips")))
print(lancer(f"'{exe}' -e 'process.title=\"x\"'", "ferme"))
print(subprocess.run("sudo log show --last 1m --style compact --predicate 'eventMessage CONTAINS \"deny(1)\"' | grep ' node(' | sed -E 's/.*Sandbox: //; s/\\([0-9]+\\)//' | sort | uniq -c | sort -rn | head -20",
                     shell=True, capture_output=True, text=True, timeout=120).stdout)
fin = time.time() + 30
while not (neufs := sorted(avant | set(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/*.ips"))))) and time.time() < fin:
    time.sleep(0.5)
for f in neufs[:1]:
    corps = json.loads(open(f).read().split("\n", 1)[1])
    print(corps.get("procPath"), corps.get("exception"))
    for cadre in corps["threads"][corps["faultingThread"]]["frames"][:6]:
        print("  ", corps["usedImages"][cadre["imageIndex"]].get("name"), cadre.get("symbol"))
