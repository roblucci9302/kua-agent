"""Mesure provisoire (https dans le bac), retirée à la fin de la branche. Usage : mesure-https.py <bacs.json>"""
import json
import os
import re
import shutil
import subprocess
import sys
import time

DECRIT = json.load(open(sys.argv[1]))
PROJET = DECRIT["projet"]
BACS = DECRIT["bacs"]
SITES = ["https://example.com/", "https://github.com/", "https://registry.npmjs.org/", "https://pypi.org/simple/six/", "https://proxy.golang.org/"]


def lancer(commande, bac=None, ajout="", delai=60):
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", HOMEBREW_NO_AUTO_UPDATE="1", GH_TOKEN="jeton-invente")
    prefixe = []
    if bac:
        d = BACS[bac]
        prefixe = list(d["commande"])
        rang = prefixe.index("-p") + 1
        prefixe[rang] = prefixe[rang] + "\n" + ajout
        prefixe.append("--")
        env.update(d["set"])
        for nom in d["deny"]:
            env.pop(nom, None)
    try:
        r = subprocess.run(prefixe + ["/bin/sh", "-c", commande], cwd=PROJET, env=env, stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=delai)
        return r.returncode, r.stdout.decode(errors="replace")
    except subprocess.TimeoutExpired as e:
        return "delai", (e.stdout or b"").decode(errors="replace")


def curl(site):
    return f"/usr/bin/curl -sS -m 30 -o /dev/null -w '%{{http_code}}' {site}"


PY = "import urllib.request; print(urllib.request.urlopen('%s', timeout=30).status)"
JS = "fetch('%s').then(r => console.log(r.status)).catch(e => { console.log(e, e.cause); process.exit(1) })"
OUTILS = [("curl " + s, "/usr/bin/curl", curl(s)) for s in SITES] + [
    ("git ls-remote (Apple)", "/usr/bin/git", "/usr/bin/git ls-remote https://github.com/git/git HEAD"),
    ("git ls-remote (PATH)", "git", "which git; git ls-remote https://github.com/git/git HEAD"),
    ("python3 Apple github", "/usr/bin/python3", f"/usr/bin/python3 -c \"{PY % SITES[1]}\""),
    ("python3 Apple example.com", "/usr/bin/python3", f"/usr/bin/python3 -c \"{PY % SITES[0]}\""),
    ("python3 (PATH) github", "python3", f"which python3; python3 -c \"{PY % SITES[1]}\""),
    ("python3 (PATH) example.com", "python3", f"python3 -c \"{PY % SITES[0]}\""),
    ("npm view", "npm", "npm view left-pad version"),
    ("npm install", "npm", "mkdir -p n && cd n && npm init -y >/dev/null && npm install left-pad"),
    ("pip Apple", "/usr/bin/python3", "/usr/bin/python3 -m pip download --no-cache-dir --no-deps -d pipa six"),
    ("pip (PATH)", "pip3", "pip3 download --no-cache-dir --no-deps -d pipb six"),
    ("node fetch", "node", f"node -e \"{JS % SITES[0]}\""),
    ("bun fetch", "bun", f"bun -e \"{JS % SITES[0]}\""),
    ("gh (401 = TLS bon)", "gh", "gh api rate_limit"),
    ("go list", "go", "GOFLAGS=-mod=mod GOPROXY=https://proxy.golang.org go list -m -versions golang.org/x/text"),
    ("cargo search", "cargo", "cargo search serde --limit 1"),
    ("brew fetch", "brew", "HOMEBREW_CACHE=$TMPDIR/brew brew fetch jq"),
    ("ruby Apple", "/usr/bin/ruby", "/usr/bin/ruby -ropen-uri -e 'puts URI.open(\"https://example.com\").status'"),
    ("wget", "wget", "wget -q -O /dev/null https://example.com && echo ok"),
    ("swift URLSession", "swift", "/tmp/kua-session"),
    ("nscurl", "/usr/bin/nscurl", "/usr/bin/nscurl -m 20 https://example.com | head -c 100"),
]
SWIFT = """import Foundation
let s = DispatchSemaphore(value: 0)
URLSession.shared.dataTask(with: URL(string: "https://example.com")!) { _, r, e in
  print((r as? HTTPURLResponse)?.statusCode ?? -1, e?.localizedDescription ?? ""); exit(e == nil ? 0 : 1) }.resume()
s.wait()
"""
REFUS = re.compile(r"Sandbox: (\S+?)\(\d+\) deny\(\d+\) (.*)$")


def refus_pendant(agir):
    """Joue `agir`, et rend son résultat avec les refus que le noyau a notés."""
    journal = subprocess.Popen(["sudo", "log", "stream", "--style", "syslog", "--level", "debug", "--predicate",
                                'eventMessage CONTAINS "deny(" OR eventMessage CONTAINS "KUA-FIN"'],
                               stdout=subprocess.PIPE, text=True)
    journal.stdout.readline()
    debut = subprocess.Popen(["/bin/sh", "-c", "while :; do logger KUA-FIN-DEBUT; sleep 0.2; done"])
    for ligne in journal.stdout:
        if "KUA-FIN-DEBUT" in ligne:
            break
    debut.kill()
    rendu = agir()
    fin = subprocess.Popen(["/bin/sh", "-c", "while :; do logger KUA-FIN-APRES; sleep 0.2; done"])
    vus = {}
    for ligne in journal.stdout:
        if "KUA-FIN-APRES" in ligne:
            break
        m = REFUS.search(ligne)
        if m:
            cle = f"{m[1]} {m[2]}"
            vus[cle] = vus.get(cle, 0) + 1
    fin.kill()
    subprocess.run(["sudo", "pkill", "-x", "log"])
    return rendu, vus


def titre(t):
    print(f"\n######## {t}", flush=True)


def main():
    titre("machine")
    print(subprocess.run("sw_vers; uname -m; /usr/bin/curl --version; ls -l /etc/ssl /etc/ssl/cert.pem; security list-keychains; "
                         "ls -l /Library/Keychains /System/Library/Keychains /System/Library/Security/Certificates.bundle 2>&1 | head -40",
                         shell=True, capture_output=True, text=True).stdout)
    open("/tmp/s.swift", "w").write(SWIFT)
    subprocess.run(["swiftc", "-o", "/tmp/kua-session", "/tmp/s.swift"])
    subprocess.run(["xcrun", "swiftc", "-o", "/tmp/kua-session", "/tmp/s.swift"]) if not os.path.exists("/tmp/kua-session") else None

    titre("tableau")
    details = []
    for nom, programme, commande in OUTILS:
        if not (os.path.exists(programme) or shutil.which(programme)):
            print(f"| {nom} | absent |")
            continue
        cases = []
        for bac in (None, "ordinaire", "ferme"):
            subprocess.run("rm -rf n pipa pipb", shell=True, cwd=PROJET)
            code, sortie = lancer(commande, bac)
            cases.append(f"{code}")
            details.append(f"--- {nom} [{bac}] {code} : {sortie.strip()[-500:]}")
        print(f"| {nom} | " + " | ".join(cases) + " |", flush=True)
    titre("details")
    print("\n".join(details), flush=True)

    titre("racines : /etc/ssl/cert.pem seul")
    for site in SITES:
        hote = site.split("/")[2]
        print(hote, subprocess.run(f"/usr/bin/openssl s_client -connect {hote}:443 -servername {hote} -CAfile /etc/ssl/cert.pem </dev/null 2>&1 | grep -E 'Verify return|verify error|^ *[0-9] s:|^ *i:'",
                                   shell=True, capture_output=True, text=True).stdout)

    essai = curl(SITES[0])
    services = {}
    for bac in ("ordinaire", "ferme"):
        titre(f"refus du noyau pendant curl [{bac}]")
        rendu, vus = refus_pendant(lambda: lancer(f"{essai}; /usr/bin/curl -v -sS -o /dev/null {SITES[0]}", bac))
        print(rendu)
        for cle, n in vus.items():
            print(f"{n:4} {cle}")
        services[bac] = sorted({m[1] for m in (re.search(r"mach-lookup (\S+)$", c) for c in vus) if m})

    candidats = ["com.apple.trustd", "com.apple.trustd.agent", "com.apple.trustevaluationagent", "com.apple.TrustEvaluationAgent",
                 "com.apple.securityd.xpc", "com.apple.securityd", "com.apple.lsd.mapdb", "com.apple.system.notification_center",
                 "com.apple.logd", "com.apple.diagnosticd", "com.apple.analyticsd", "com.apple.cfprefsd.daemon"]
    ouvertures = {
        "rien": "",
        "tout mach-lookup": "(allow mach-lookup)",
        "tout file-read": "(allow file-read*)",
        "tout user-preference-read": "(allow user-preference-read)",
        "tout ipc-posix-shm": "(allow ipc-posix-shm*)",
        "tout sysctl": "(allow sysctl*)",
        "tout iokit": "(allow iokit*)",
        "tout process": "(allow process*)",
        "tout reseau": "(allow network*)(allow system-socket)",
        "mach + prefs + shm": "(allow mach-lookup)(allow user-preference-read)(allow ipc-posix-shm*)",
        "tout": "(allow default)",
    }
    for bac in ("ordinaire", "ferme"):
        titre(f"une ouverture a la fois [{bac}]")
        seuls = {s: f'(allow mach-lookup (global-name "{s}"))' for s in dict.fromkeys(services[bac] + candidats)}
        for nom, regle in {**ouvertures, **seuls}.items():
            code, sortie = lancer(essai, bac, regle)
            print(f"| {nom} | {code} | {sortie.strip()[:90]} |", flush=True)
        titre(f"toutes sauf une [{bac}] : ce qui est necessaire")
        for s in ["com.apple.trustd", "com.apple.trustd.agent", "com.apple.trustevaluationagent", "com.apple.TrustEvaluationAgent",
                  "com.apple.SecurityServer", "com.apple.ocspd", "com.apple.networkd", "com.apple.cfprefsd.daemon", "com.apple.cfprefsd.agent"]:
            code, sortie = lancer(essai, bac, f'(allow mach-lookup)(deny mach-lookup (global-name "{s}"))')
            print(f"| sans {s} | {code} | {sortie.strip()[:90]} |", flush=True)


main()
