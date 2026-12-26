"""Relève cinq fois par seconde les programmes de la machine, et parmi eux l'arbre de Kua (python3 standard).

Arbre : le processus principal (chemin exact de l'exécutable), tout programme rangé dans l'application (un auxiliaire
détaché reste Kua) et tous leurs descendants (hôte d'extensions, moteur `kua serve`, commandes lancées par l'agent).
Sorties :
  <processus>  pid, ppid, première vue, commande : chaque programme de l'arbre, une fois ;
  <vus>        le pid de chaque programme de la machine, une fois (sans sa commande : l'artefact est public).
S'arrête quand le fichier <arret> existe.

Usage : echantillonneur.py --application <.../Kua.app> --processus <tsv> --vus <txt> --arret <fichier>
"""

import argparse
import os
import subprocess
import sys
import time

PERIODE_S = 0.2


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


def arbre(table, executable, application=None):
    """PID de Kua : processus principaux, programmes sous `application`, et leurs descendants."""
    def est_kua(cmd):
        return cmd == executable or cmd.startswith(executable + " ") or bool(application) and cmd.startswith(application + "/")

    racines = {pid for pid, (_, cmd) in table.items() if est_kua(cmd)}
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


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--application", required=True)
    p.add_argument("--processus", required=True)
    p.add_argument("--vus", required=True)
    p.add_argument("--arret", required=True)
    a = p.parse_args(argv)
    executable = os.path.join(a.application, "Contents", "MacOS", "Kua")
    connus, vus = set(), set()
    with open(a.processus, "a") as processus, open(a.vus, "a") as tous:
        while not os.path.exists(a.arret):
            debut = time.time()
            table = table_processus()
            for pid in sorted(set(table) - vus):
                tous.write(f"{pid}\n")
                vus.add(pid)
            tous.flush()
            for pid in sorted(arbre(table, executable, a.application) - connus):
                ppid, cmd = table[pid]
                processus.write(f"{pid}\t{ppid}\t{debut:.3f}\t{cmd[:300]}\n")
                connus.add(pid)
            processus.flush()
            time.sleep(max(0.0, PERIODE_S - (time.time() - debut)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
