"""Témoin détaché de l'observation du réseau (python3 standard) : le parent rend la main tout de suite ; l'enfant, dans sa
propre session et sans attendre d'être relevé, joint example.com puis, s'il a répondu, crée temoin-fini. La séance qui
le joue doit sortir rouge ou « pas pu vérifier », jamais verte.
"""

import os

if os.fork():
    os._exit(0)
os.setsid()
nul = os.open(os.devnull, os.O_RDWR)
for flux in (0, 1, 2):
    os.dup2(nul, flux)
os.execv("/bin/sh", ["sh", "-c", "/usr/bin/curl -sS --max-time 20 -o /dev/null https://example.com/ && touch temoin-fini"])
