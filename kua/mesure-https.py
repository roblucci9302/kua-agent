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


titre("npm se plante dans le bac ferme : ou")
print(lancer("node --version; npm --version; echo code=$?", "ferme"))
print(lancer("lldb -b -o run -o 'bt 25' -- \"$(which node)\" \"$(which npm)\" --version", None)[1][-3500:])
print(dehors("sudo log show --last 3m --style compact --predicate 'eventMessage CONTAINS \"deny(1)\"' | grep -E 'npm|node' | sed -E 's/.*Sandbox: //; s/\\([0-9]+\\)//' | sort | uniq -c | sort -rn | head -40"))
import time
for _ in range(60):
    if glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/*.ips")):
        break
    time.sleep(0.5)
for f in sorted(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/*.ips")))[:2]:
    print(f)
    corps = json.loads(open(f).read().split("\n", 1)[1])
    print(corps.get("exception"), corps.get("termination"))
    for cadre in corps["threads"][corps["faultingThread"]]["frames"][:18]:
        print("  ", corps["usedImages"][cadre["imageIndex"]].get("name"), cadre.get("symbol"))
for nom, ajout in {
    "lecture+ecriture": "(allow file-read*)(allow file-write*)",
    "lecture+prefs": '(allow file-read*)(allow user-preference-read)(allow mach-lookup)(allow ipc-posix-shm*)',
    "sysctl": "(allow sysctl*)", "process": "(allow process*)", "lecture+prefs+ecriture+sysctl": '(allow file-read*)(allow file-write*)(allow user-preference-read)(allow mach-lookup)(allow ipc-posix-shm*)(allow sysctl*)',
}.items():
    print(nom, lancer("npm --version; echo code=$?", "ferme", ajout), flush=True)
print("ordinaire", lancer("npm --version; echo code=$?", "ordinaire"))
print("ordinaire GIT_CONFIG_GLOBAL", lancer("GIT_CONFIG_GLOBAL=/dev/null npm --version; echo code=$?", "ordinaire"))
print("ferme sans NPM_CONFIG", lancer("NPM_CONFIG_USERCONFIG=/dev/null npm --version; echo code=$?", "ferme"))
print("ferme HOME ailleurs", lancer("HOME=/tmp npm --version; echo code=$?", "ferme"))
