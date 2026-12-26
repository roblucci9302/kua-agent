"""Séance témoin de kua-observer-reseau.yml : un programme de l'arbre de Kua joint exprès une adresse inattendue et
inoffensive, que le compte rendu doit nommer. Lancé par l'agent dans le dossier ouvert (faux_modele.py, scénario
« temoin-reseau ») ; `temoin-processus.txt`, à côté, donne le relevé de echantillonneur.py.

Il attend d'être relevé avant de joindre quoi que ce soit, puis devient curl sans changer de pid.
Sous le bac à sable de Kua, curl ne peut pas vérifier le certificat (vu au run 52017716900) : il n'envoie rien et ne lit
rien d'utile, la vérification est donc sautée (--insecure) pour que la connexion aille au bout.
"""

import os
import sys
import time

ADRESSE = "https://example.com/"
ATTENTE_RELEVE_S = 30


def releve(chemin):
    with open(chemin) as f:
        return any(ligne.split("\t")[0] == str(os.getpid()) for ligne in f)


def main():
    with open("temoin-processus.txt") as f:
        chemin = f.read().strip()
    fin = time.time() + ATTENTE_RELEVE_S
    while not releve(chemin):
        if time.time() > fin:
            print("témoin jamais relevé : rien n'est joint", file=sys.stderr)
            return 1
        time.sleep(0.1)
    os.execv("/usr/bin/curl", ["curl", "-sS", "--insecure", "--max-time", "20", "-o", "/dev/null", ADRESSE])


if __name__ == "__main__":
    sys.exit(main())
