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


titre("racines du Mac absentes de cert.pem, jugees sans reseau")
import re
os.makedirs("/tmp/racines", exist_ok=True)
pems = re.findall(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----",
                  dehors("security find-certificate -a -p /System/Library/Keychains/SystemRootCertificates.keychain"), re.S)
connues = "".join(open("/etc/ssl/cert.pem").read().split())
absentes = [p for p in pems if "".join(p.split("-----")[2].split()) not in connues]
print(len(pems), "racines,", len(absentes), "absentes de cert.pem")
for rang, pem in enumerate(absentes):
    f = f"/tmp/racines/{rang}.pem"
    open(f, "w").write(pem + "\n")
    nom = dehors(f"/usr/bin/openssl x509 -noout -subject -enddate -in {f}").replace("\n", " ")
    rendus = [lancer(f"/usr/bin/openssl verify {f}", bac, ajout)[1].strip().replace("\n", " ")[-70:]
              for bac, ajout in ((None, ""), ("ordinaire", ""), ("ordinaire", SERVICE), ("ferme", ""), ("ferme", SERVICE))]
    print(nom, rendus, lancer(f"OPENSSL_X509_TEA_DISABLE=1 /usr/bin/openssl verify {f}")[1].strip()[-60:], flush=True)
