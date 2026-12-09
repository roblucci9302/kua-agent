"""Relève chaque seconde les connexions réseau de l'arbre de processus de Kua (python3 standard).

Arbre : le processus principal (chemin exact de l'exécutable) et tous ses descendants (hôte
d'extensions, moteur `kilo serve`, assistants Electron, commandes lancées par l'agent).
Sorties :
  <sortie>            horodatage, pid, commande, proto, nom lsof (a:1->b:2), une ligne par connexion
  <processus>         pid, ppid, première vue, commande : chaque processus de l'arbre vu une fois
S'arrête quand le fichier <arret> existe.

Usage : echantillonneur.py --executable <.../Contents/MacOS/Kua> --sortie <tsv> --processus <tsv> --arret <fichier>
"""

import argparse
import os
import subprocess
import sys
import time

PERIODE_S = 1.0


def table_processus():
    """{pid: (ppid, commande)} depuis ps."""
    sortie = subprocess.run(["ps", "-axo", "pid=,ppid=,command="], capture_output=True, text=True).stdout
    table = {}
    for ligne in sortie.splitlines():
        champs = ligne.strip().split(None, 2)
        if len(champs) < 2 or not champs[0].isdigit() or not champs[1].isdigit():
            continue
        table[int(champs[0])] = (int(champs[1]), champs[2] if len(champs) > 2 else "")
    return table


def arbre(table, executable):
    """PID des processus principaux (commande == exécutable, avec ou sans arguments) et descendants."""
    racines = {pid for pid, (_, cmd) in table.items() if cmd == executable or cmd.startswith(executable + " ")}
    enfants = {}
    for pid, (ppid, _) in table.items():
        enfants.setdefault(ppid, []).append(pid)
    vus = set()
    pile = list(racines)
    while pile:
        pid = pile.pop()
        if pid in vus:
            continue
        vus.add(pid)
        pile.extend(enfants.get(pid, []))
    return vus


def lire_lsof_f(texte):
    """Sortie de `lsof -F pcPn` -> [(pid, commande, proto, nom)]."""
    lignes = []
    pid, commande, proto = None, "", ""
    for ligne in texte.splitlines():
        if not ligne:
            continue
        cle, valeur = ligne[0], ligne[1:]
        if cle == "p":
            pid, commande, proto = valeur, "", ""
        elif cle == "c":
            commande = valeur
        elif cle == "f":
            proto = ""
        elif cle == "P":
            proto = valeur
        elif cle == "n" and pid is not None:
            lignes.append((pid, commande, proto, valeur))
    return lignes


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--executable", required=True)
    p.add_argument("--sortie", required=True)
    p.add_argument("--processus", required=True)
    p.add_argument("--arret", required=True)
    a = p.parse_args(argv)
    connus = set()
    with open(a.sortie, "a") as sortie, open(a.processus, "a") as processus:
        while not os.path.exists(a.arret):
            debut = time.time()
            table = table_processus()
            pids = arbre(table, a.executable)
            for pid in sorted(pids - connus):
                ppid, cmd = table[pid]
                processus.write(f"{pid}\t{ppid}\t{debut:.3f}\t{cmd[:300]}\n")
                connus.add(pid)
            processus.flush()
            if pids:
                r = subprocess.run(["sudo", "-n", "lsof", "-nP", "-a", "-p", ",".join(str(x) for x in sorted(pids)),
                                    "-i", "-F", "pcPn"], capture_output=True, text=True)
                for pid, cmd, proto, nom in lire_lsof_f(r.stdout):
                    sortie.write(f"{debut:.3f}\t{pid}\t{cmd}\t{proto}\t{nom}\n")
                sortie.flush()
            time.sleep(max(0.0, PERIODE_S - (time.time() - debut)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
