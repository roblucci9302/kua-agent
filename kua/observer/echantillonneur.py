"""Relève cinq fois par seconde les programmes de la machine, et parmi eux ceux de Kua (python3 standard).

À Kua : voir la classe Suivi (arbre, variable jetable de la séance, groupe de processus). Aucun environnement n'est écrit.
Sorties :
  <processus>  pid, ppid, première vue, commande : chaque programme de Kua, une fois ;
  <vus>        pid et catégorie de chaque programme de la machine, une fois, et le nom de l'exécutable des « autre »
               (sans commande ni dossier : l'artefact est public).
S'arrête quand le fichier <arret> existe.

Usage : echantillonneur.py --application <.../Kua.app> --processus <tsv> --vus <txt> --arret <fichier>
"""

import argparse
import ctypes
import os
import re
import subprocess
import sys
import time

PERIODE_S = 0.2
# La variable que preparerMoteur (kua/ecran/mesurer-coque.mjs) pose pour Kua : ses enfants en héritent.
MARQUE = re.compile(r"\bKILO_TEST_HOME=\S*/kua-coque-")
CHEMINS_MACOS = ("/System/", "/usr/libexec/", "/usr/sbin/")


def table_processus():
    """{pid: (ppid, groupe, commande)} depuis ps."""
    sortie = subprocess.run(["ps", "-axo", "pid=,ppid=,pgid=,command="], capture_output=True, text=True).stdout
    table = {}
    for ligne in sortie.splitlines():
        champs = ligne.strip().split(None, 3)
        if len(champs) < 3 or not all(c.isdigit() for c in champs[:3]):
            continue
        table[int(champs[0])] = (int(champs[1]), int(champs[2]), champs[3] if len(champs) > 3 else "")
    return table


def environnements(pids):
    """{pid: commande et environnement}, pour chercher la variable de la séance. Lu en mémoire, jamais écrit."""
    if not pids:
        return {}
    sortie = subprocess.run(["ps", "eww", "-o", "pid=,command=", "-p", ",".join(str(p) for p in sorted(pids))],
                            capture_output=True, text=True, errors="replace").stdout
    lus = {}
    for ligne in sortie.splitlines():
        champs = ligne.strip().split(None, 1)
        if len(champs) == 2 and champs[0].isdigit():
            lus[int(champs[0])] = champs[1]
    return lus


def executable_de(pid):
    """Chemin de l'exécutable selon le noyau (libproc), ou None. Le nom d'appel affiché par ps ne le donne pas toujours."""
    tampon = ctypes.create_string_buffer(4096)
    try:
        lu = ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath(pid, tampon, len(tampon))
    except OSError:
        return None
    return tampon.value.decode("utf-8", "replace") if lu > 0 else None


def arbre(table, executable, application=None):
    """PID de Kua : processus principaux, programmes sous `application`, et leurs descendants."""
    def est_kua(cmd):
        return cmd == executable or cmd.startswith(executable + " ") or bool(application) and cmd.startswith(application + "/")

    return _descendants(table, {pid for pid, ligne in table.items() if est_kua(ligne[-1])})


def _descendants(table, racines):
    enfants = {}
    for pid, ligne in table.items():
        enfants.setdefault(ligne[0], []).append(pid)
    vus = set()
    pile = list(racines)
    while pile:
        pid = pile.pop()
        if pid in vus:
            continue
        vus.add(pid)
        pile.extend(enfants.get(pid, []))
    return vus


class Suivi:
    """D'un relevé à l'autre : qui est à Kua, et ce que sont les autres programmes.

    À Kua : l'arbre ; tout programme qui porte la variable jetable de la séance dans son environnement (un orphelin passé
    sous launchd la garde, sauf si macOS masque son environnement) ; tout membre d'un groupe de processus mené par un
    programme de Kua ; et leurs descendants. Les autres : « macos » (service du système), « hors » (là avant la séance, ou
    né d'un tel programme : le runner et l'outil), « autre » (rien ne le rattache)."""

    def __init__(self, application):
        self.application = application
        self.executable = os.path.join(application, "Contents", "MacOS", "Kua")
        self.avant = None  # programmes du premier relevé
        self.categories = {}
        self.kua = set()

    def tour(self, table, lire_environnements, chemin=lambda pid: None):
        """Rend ({pid: catégorie} des programmes nouveaux, {pid} nouvellement à Kua)."""
        premier = self.avant is None
        if premier:
            self.avant = set(table)
        nouveaux = set(table) - set(self.categories)
        lus = {} if premier else lire_environnements(nouveaux)
        racines = arbre(table, self.executable, self.application)
        racines |= {p for p in nouveaux if MARQUE.search(lus.get(p, ""))}
        racines |= self.kua & set(table)
        while True:
            membres = _descendants(table, racines)
            meneurs = membres | self.kua
            groupes = {p for p, ligne in table.items() if ligne[1] in meneurs and p not in self.avant}
            if groupes <= membres:
                break
            racines = membres | groupes
        a_kua = membres - self.kua
        self.kua |= a_kua
        categories = {}
        for pid in sorted(nouveaux):
            commande = chemin(pid) or table[pid][-1]
            # Le lanceur de launchd n'est pas encore le programme qu'il lance : relu au tour suivant.
            if commande.startswith("/usr/libexec/xpcproxy"):
                continue
            if MARQUE.search(lus.get(pid, "")):
                categorie = "marque"
            elif commande.startswith(CHEMINS_MACOS):
                categorie = "macos"
            elif pid in self.avant or self._ne_d_avant(table, pid):
                categorie = "hors"
            else:
                categorie = "autre"
            categories[pid] = self.categories[pid] = categorie
        return categories, a_kua

    def _ne_d_avant(self, table, pid):
        vus = set()
        while pid in table and pid not in vus:
            vus.add(pid)
            pid = table[pid][0]
            if pid <= 1:
                return False
            if pid in self.avant:
                return True
        return False


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--application", required=True)
    p.add_argument("--processus", required=True)
    p.add_argument("--vus", required=True)
    p.add_argument("--arret", required=True)
    a = p.parse_args(argv)
    suivi = Suivi(a.application)
    with open(a.processus, "a") as processus, open(a.vus, "a") as tous:
        while not os.path.exists(a.arret):
            debut = time.time()
            table = table_processus()
            categories, a_kua = suivi.tour(table, environnements, executable_de)
            for pid, categorie in sorted(categories.items()):
                # Pour un programme que rien ne rattache, le seul nom du fichier exécuté, sans dossier ni arguments.
                nom = os.path.basename((executable_de(pid) or table[pid][-1].split(" ")[0])) if categorie == "autre" else ""
                tous.write(f"{pid}\t{categorie}\t{nom}\n")
            tous.flush()
            for pid in sorted(a_kua):
                ppid, _, cmd = table[pid]
                processus.write(f"{pid}\t{ppid}\t{debut:.3f}\t{cmd[:300]}\n")
            processus.flush()
            time.sleep(max(0.0, PERIODE_S - (time.time() - debut)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
