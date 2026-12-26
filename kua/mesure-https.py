"""Mesure provisoire (https dans le bac), retirée à la fin de la branche. Usage : mesure-https.py <bacs.json>"""
import glob
import http.server
import json
import os
import subprocess
import sys
import threading

DECRIT = json.load(open(sys.argv[1]))
PROJET = DECRIT["projet"]
BACS = DECRIT["bacs"]
SERVICE = '(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))'


def lancer(commande, bac=None, ajout="", delai=60):
    env = dict(os.environ)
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


def titre(t):
    print(f"\n######## {t}", flush=True)


def dehors(commande):
    r = subprocess.run(commande, shell=True, capture_output=True, text=True, cwd=PROJET, timeout=120)
    return (r.stdout + r.stderr).strip()


titre("outils, avant et apres l'ouverture")
for nom, c in [
    ("curl", "/usr/bin/curl -sS -m 30 -o /dev/null -w '%{http_code}' https://example.com"),
    ("python3 Apple", "/usr/bin/python3 -c \"import urllib.request as u; print(u.urlopen('https://example.com').status)\" 2>&1 | tail -1"),
    ("ruby Apple", "/usr/bin/ruby -ropen-uri -e 'puts URI.open(\"https://example.com\").status' 2>&1 | head -1"),
    ("git Apple (pas un depot : 404 = TLS bon)", "GIT_TERMINAL_PROMPT=0 /usr/bin/git ls-remote https://example.com/x.git 2>&1 | tail -1"),
]:
    for bac, ajout in ((None, ""), ("ordinaire", ""), ("ordinaire", SERVICE), ("ferme", ""), ("ferme", SERVICE)):
        code, sortie = lancer(c, bac, ajout)
        print(f"| {nom} | {bac} | {'ouvert' if ajout else 'sans'} | {code} | {sortie.strip()[-160:]} |", flush=True)

titre("trousseau et reglages, avant et apres")
print(dehors("security default-keychain; security unlock-keychain -p '' login.keychain-db; "
             "security add-generic-password -a essai -s kua-essai -w mot-invente -A; "
             "security add-internet-password -a essai -s kua.example.invalid -w mot-internet -A; "
             "defaults write com.kua.essai cle reglage-invente"))
for c, secrets in [
    ("security find-generic-password -s kua-essai -w", ["mot-invente"]),
    ("security find-internet-password -s kua.example.invalid -w", ["mot-internet"]),
    ("security dump-keychain", ["kua-essai", "kua.example.invalid"]),
    ("security dump-keychain ~/Library/Keychains/login.keychain-db", ["kua-essai"]),
    ("security list-keychains", ["login.keychain"]),
    ("security find-certificate -a /Library/Keychains/System.keychain", ["alis"]),
    ("security dump-trust-settings; security dump-trust-settings -d", ["Cert "]),
    ("defaults read com.kua.essai cle", ["reglage-invente"]),
    ("defaults read -g", ["Apple"]),
]:
    for bac, ajout in ((None, ""), ("ordinaire", ""), ("ordinaire", SERVICE), ("ferme", ""), ("ferme", SERVICE)):
        code, sortie = lancer(c, bac, ajout, 20)
        vu = [s for s in secrets if s in sortie]
        print(f"| {c} | {bac} | {'ouvert' if ajout else 'sans'} | {code} | {'LU ' + str(vu) if vu else 'ferme'} | {sortie.strip()[:80]!r} |", flush=True)

titre("le service fait-il sortir une demande, reseau du bac coupe ? (adresse ecrite dans le certificat)")
recues = []


class Ecoute(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        recues.append((self.path, self.headers.get("User-Agent")))
        self.send_error(404)

    do_POST = do_GET

    def log_message(self, *a):
        pass


serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Ecoute)
threading.Thread(target=serveur.serve_forever, daemon=True).start()
port = serveur.server_address[1]
os.makedirs("/tmp/aia", exist_ok=True)
subprocess.run("/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=racine-invente -keyout r.key -out r.crt 2>/dev/null",
               shell=True, cwd="/tmp/aia", check=True)
COUPE = "(deny network*)(deny mach-lookup (global-name \"com.apple.networkd\"))"
SANS_TRUSTD = '(deny mach-lookup (global-name "com.apple.trustd.agent"))'
rang = 0
for moyen, c in (("openssl verify", "/usr/bin/openssl verify /tmp/aia/%s.crt"), ("security verify-cert", "/usr/bin/security verify-cert -p ssl -n localhost -c /tmp/aia/%s.crt")):
    for bac, ajout in ((None, ""), ("ordinaire", COUPE), ("ordinaire", COUPE + SERVICE), ("ordinaire", COUPE + SANS_TRUSTD), ("ordinaire", COUPE + SANS_TRUSTD + SERVICE),
                       ("ferme", COUPE), ("ferme", COUPE + SERVICE)):
        rang += 1
        nom = f"f{rang}"
        ext = f"subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nauthorityInfoAccess=caIssuers;URI:http://127.0.0.1:{port}/{nom}.crt,OCSP;URI:http://127.0.0.1:{port}/ocsp-{nom}\n"
        open(f"/tmp/aia/{nom}.ext", "w").write(ext)
        subprocess.run(f"/usr/bin/openssl req -new -newkey rsa:2048 -nodes -subj /CN={nom} -keyout {nom}.key -out {nom}.csr 2>/dev/null && "
                       f"/usr/bin/openssl x509 -req -sha256 -days 2 -in {nom}.csr -CA r.crt -CAkey r.key -set_serial {rang} -extfile {nom}.ext -out {nom}.crt 2>/dev/null",
                       shell=True, cwd="/tmp/aia", check=True)
        recues.clear()
        code, sortie = lancer(c % nom, bac, ajout)
        print(f"| {moyen} | {bac} | {'service' if SERVICE in ajout else ''} {'sans trustd.agent' if SANS_TRUSTD in ajout else ''} | {code} | recues : {recues} | {sortie.strip()[-90:]!r}", flush=True)

titre("qui sert ce service")
print(dehors("grep -rl TrustEvaluationAgent /System/Library/LaunchAgents /System/Library/LaunchDaemons; "
             "plutil -p /System/Library/LaunchAgents/com.apple.trustevaluationagent.plist; ps aux | grep -i trusteval | grep -v grep; "
             "codesign -d --entitlements - /System/Library/PrivateFrameworks/TrustEvaluationAgent.framework/Resources/trustevaluationagent"))

titre("npm se plante dans le bac ferme : autre defaut")
TITRE = "node -e 'process.title=\"npm\"; console.log(\"vivant\")'"
for nom, ajout in {
    "rien": "", "service": SERVICE, "prefs": "(allow user-preference-read)",
    "cfprefsd": '(allow mach-lookup (global-name "com.apple.cfprefsd.daemon") (global-name "com.apple.cfprefsd.agent"))',
    "shm": '(allow ipc-posix-shm-read* (ipc-posix-name-prefix "apple.cfprefs."))',
    "tout mach": "(allow mach-lookup)", "tout file-read": "(allow file-read*)", "tout": "(allow default)",
}.items():
    print(nom, lancer(TITRE, "ferme", ajout), "npm view :", lancer("npm view left-pad version >/dev/null 2>&1; echo $?", "ferme", ajout), flush=True)
for f in sorted(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/node*.ips")))[:1]:
    corps = json.loads(open(f).read().split("\n", 1)[1])
    fil = corps["threads"][corps["faultingThread"]]
    for cadre in fil["frames"][:16]:
        print(corps["usedImages"][cadre["imageIndex"]].get("name"), cadre.get("symbol"))
