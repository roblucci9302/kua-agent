"""Analyse de la séance de kua-observer-reseau.yml (python3 standard, aucune dépendance) : qui a joint quoi.

Lit les captures du tcpdump de macOS prises sur `pktap` (pcapng), où chaque paquet porte son programme (et, pour un
programme qui travaille pour un autre, comme mDNSResponder, celui pour qui il travaille). En tire les noms DNS demandés,
les connexions TCP et UDP sortantes avec leur nom TLS (SNI, flux réassemblé sur ses 64 premiers Kio), et attribue chacun :
  Kua       un des programmes du paquet est rattaché à Kua (echantillonneur.py) ;
  autre     tous sont des services de macOS, ou des programmes du runner et de l'outil ;
  inconnu   un programme n'a jamais été relevé (mort trop vite), ou n'est rattaché à rien de connu : ni accusé, ni excusé.
Aucun témoin « sans Kua » n'est retiré : un site que macOS joint aussi reste nommé quand c'est Kua qui le joint.

Trois verdicts (verdict.txt et code de sortie) : 0 rien d'autre joint ; 1 un site inattendu (lequel, par quel
programme) ; 2 pas pu vérifier (agent qui n'a pas travaillé, relevé vide ou sans programmes, sentinelle absente,
paquets perdus ou ignorés, programme non identifié, outil en panne). La passerelle est sur la boucle locale, qui n'est pas
capturée : tout ce qui est ici en est sorti, et seuls les SITES_GARDES sont attendus, des seuls programmes de l'éditeur.

Non lu : le SNI de QUIC (chiffré ; le flux est nommé par le DNS ou son adresse), ICMP, et le contenu des envois.

Usage : analyser.py --seance <pcapng>... --application <.../Kua.app> --processus <tsv> --vus <txt>
                    --sentinelles <pid,pid> --verifications <tsv> --requises "<noms>" --journal-capture <tcpdump.log>
                    --resolveurs <scutil --dns> --sortie <dossier>
        analyser.py --voit <pid> --seance <pcapng>...    sort 0 si ce programme a un paquet sortant dans la capture
"""

import argparse
import ipaddress
import os
import re
import struct
import sys

LIMITE_FLUX = 65536
EXCLUS_SUFFIXES = (".arpa", ".local")
# Décision du porteur du 09/12/2026 : le magasin d'extensions Open VSX et sa liste de contrôle sont gardés.
SITES_GARDES = ("open-vsx.org", "raw.githubusercontent.com")
VERT, ROUGE, INDETERMINE = 0, 1, 2
# pktap de macOS : bloc « processus » de pcapng, puis options de paquet (programme, programme servi, sens).
BLOC_PROCESSUS = 0x80000001
OPTION_PROGRAMME, OPTION_POUR, OPTION_SENS = 0x8001, 0x8003, 2
SORTANT = 2
AUCUN_PROGRAMME = (0, 0xFFFFFFFF)  # le noyau


class CaptureIllisible(Exception):
    pass


class Releve:
    def __init__(self, resolveurs=None):
        self.resolveurs = resolveurs  # adresses des résolveurs de la machine ; None : lecture seule, sans les juger
        self.demandes = {}  # nom DNS demandé -> {(pid, programme)}
        self.noms_par_ip = {}  # ip -> {noms}
        self.connexions = {}  # (proto, src, sport, dst, dport) -> {"qui": set, "neuve": bool, "sni": str|None}
        self.syn = set()  # (ip, port) des SYN, dans toute capture
        self.paquets = 0
        self.ignores = {}  # (cause, frozenset des programmes) -> nombre de paquets
        self.attribues = 0  # paquets sortants portant un programme
        self._flux = {}  # (src, sport, dst, dport) -> {"isn": int|None, "segments": {seq: bytes}}

    @property
    def questions_dns(self):
        return set(self.demandes)

    @property
    def sni(self):
        return {c["sni"] for c in self.connexions.values() if c["sni"]}

    def ignorer(self, cause, qui):
        cle = (cause, frozenset(qui))
        self.ignores[cle] = self.ignores.get(cle, 0) + 1

    def nommer(self, ip, nom):
        self.noms_par_ip.setdefault(ip, set()).add(nom)

    def connexion(self, cle, qui, neuve):
        c = self.connexions.setdefault(cle, {"qui": set(), "neuve": False, "sni": None})
        c["qui"].update(qui)
        c["neuve"] = c["neuve"] or neuve


# ---------- lecture des fichiers ----------

def lire_paquets(chemin):
    """Rend (lien, octets, programmes, sortant) pour chaque paquet d'un pcap ou d'un pcapng. `programmes` : {(pid, nom)},
    vide hors de pktap ; `sortant` : None si la capture ne le dit pas."""
    with open(chemin, "rb") as f:
        donnees = f.read()
    if len(donnees) < 24:
        raise CaptureIllisible(f"{chemin} : trop court pour une capture")
    magique = donnees[:4]
    if magique == b"\x0a\x0d\x0d\x0a":
        yield from _lire_pcapng(chemin, donnees)
        return
    ordres = {
        b"\xd4\xc3\xb2\xa1": "<", b"\xa1\xb2\xc3\xd4": ">",
        b"\x4d\x3c\xb2\xa1": "<", b"\xa1\xb2\x3c\x4d": ">",
    }
    if magique not in ordres:
        raise CaptureIllisible(f"{chemin} : ni pcap ni pcapng")
    o = ordres[magique]
    lien = struct.unpack(o + "I", donnees[20:24])[0] & 0x0FFFFFFF
    pos = 24
    while pos + 16 <= len(donnees):
        _, _, longueur, _ = struct.unpack(o + "IIII", donnees[pos:pos + 16])
        pos += 16
        if pos + longueur > len(donnees):
            break  # dernier paquet coupé par l'arrêt de tcpdump
        yield lien, donnees[pos:pos + longueur], (), None
        pos += longueur


def _options(corps, pos, o):
    while pos + 4 <= len(corps):
        code, taille = struct.unpack(o + "HH", corps[pos:pos + 4])
        if code == 0:
            return
        yield code, corps[pos + 4:pos + 4 + taille]
        pos += 4 + taille + (-taille % 4)


def _lire_pcapng(chemin, donnees):
    pos = 0
    o = "<"
    liens, programmes = [], []
    while pos + 12 <= len(donnees):
        type_bloc = struct.unpack(o + "I", donnees[pos:pos + 4])[0]
        if type_bloc == 0x0A0D0D0A:
            ordre = donnees[pos + 8:pos + 12]
            o = "<" if ordre == b"\x4d\x3c\x2b\x1a" else ">"
            liens, programmes = [], []
        longueur = struct.unpack(o + "I", donnees[pos + 4:pos + 8])[0]
        if longueur < 12 or pos + longueur > len(donnees):
            break
        corps = donnees[pos + 8:pos + longueur - 4]
        if type_bloc == 1 and len(corps) >= 2:
            liens.append(struct.unpack(o + "H", corps[:2])[0])
        elif type_bloc == BLOC_PROCESSUS and len(corps) >= 4:
            noms = [v.rstrip(b"\x00").decode("utf-8", "replace") for c, v in _options(corps, 4, o) if c == 2]
            programmes.append((struct.unpack(o + "I", corps[:4])[0], noms[0] if noms else "?"))
        elif type_bloc == 6 and len(corps) >= 20:
            interface, _, _, capture, _ = struct.unpack(o + "IIIII", corps[:20])
            if interface < len(liens):
                qui, sortant = set(), None
                for code, valeur in _options(corps, 20 + capture + (-capture % 4), o):
                    if len(valeur) != 4:
                        continue
                    nombre = struct.unpack(o + "I", valeur)[0]
                    if code in (OPTION_PROGRAMME, OPTION_POUR) and nombre < len(programmes):
                        qui.add(programmes[nombre])
                    elif code == OPTION_SENS:
                        sortant = nombre & 3 == SORTANT
                yield liens[interface], corps[20:20 + capture], qui, sortant
        elif type_bloc == 3 and len(corps) >= 4 and liens:
            yield liens[0], corps[4:], (), None
        pos += longueur


# ---------- décodage ----------

def _ip_depuis_lien(lien, d):
    """Rend (version, octets IP) ou None."""
    if lien == 1:  # Ethernet
        if len(d) < 14:
            return None
        type_eth = struct.unpack("!H", d[12:14])[0]
        pos = 14
        while type_eth in (0x8100, 0x88A8) and len(d) >= pos + 4:
            type_eth = struct.unpack("!H", d[pos + 2:pos + 4])[0]
            pos += 4
        return _par_type(type_eth, d[pos:])
    if lien in (0, 108):  # NULL (ordre de l'hôte) ou LOOP (ordre réseau)
        if len(d) < 4:
            return None
        famille = struct.unpack("<I" if lien == 0 else "!I", d[:4])[0]
        if lien == 0 and famille > 0xFFFF:
            famille = struct.unpack("!I", d[:4])[0]
        if famille == 2:
            return 4, d[4:]
        if famille in (10, 24, 28, 30):
            return 6, d[4:]
        return None
    if lien in (12, 14, 101, 228, 229):  # IP brut
        if not d:
            return None
        return d[0] >> 4, d
    if lien == 113 and len(d) >= 16:  # Linux SLL
        return _par_type(struct.unpack("!H", d[14:16])[0], d[16:])
    if lien == 276 and len(d) >= 20:  # Linux SLL2
        return _par_type(struct.unpack("!H", d[0:2])[0], d[20:])
    return None


def _par_type(type_eth, d):
    if type_eth == 0x0800:
        return 4, d
    if type_eth == 0x86DD:
        return 6, d
    return None


def _decoder_ip(version, d):
    """Rend (src, dst, proto, charge) ou None."""
    if version == 4:
        if len(d) < 20 or d[0] >> 4 != 4:
            return None
        ihl = (d[0] & 0x0F) * 4
        total = struct.unpack("!H", d[2:4])[0]
        if (struct.unpack("!H", d[6:8])[0] & 0x1FFF) != 0:
            return None  # fragment non initial
        fin = min(total, len(d)) if total >= ihl else len(d)
        return (str(ipaddress.IPv4Address(d[12:16])), str(ipaddress.IPv4Address(d[16:20])), d[9], d[ihl:fin])
    if version == 6:
        if len(d) < 40 or d[0] >> 4 != 6:
            return None
        longueur = struct.unpack("!H", d[4:6])[0]
        suivant = d[6]
        src = str(ipaddress.IPv6Address(d[8:24]))
        dst = str(ipaddress.IPv6Address(d[24:40]))
        charge = d[40:40 + longueur]
        while suivant in (0, 43, 60) and len(charge) >= 8:  # en-têtes d'extension simples
            suivant, taille = charge[0], (charge[1] + 1) * 8
            charge = charge[taille:]
        return src, dst, suivant, charge
    return None


def _multidiffusion(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return True
    return a.is_multicast or ip == "255.255.255.255" or a.is_unspecified


# ---------- DNS ----------

def _lire_nom(msg, pos, profondeur=0):
    etiquettes = []
    sauts = 0
    fin = None
    while True:
        if pos >= len(msg) or sauts > 20:
            raise ValueError("nom DNS hors du message")
        n = msg[pos]
        if n == 0:
            pos += 1
            break
        if n & 0xC0 == 0xC0:
            if pos + 1 >= len(msg):
                raise ValueError("pointeur DNS coupé")
            if fin is None:
                fin = pos + 2
            pos = ((n & 0x3F) << 8) | msg[pos + 1]
            sauts += 1
            continue
        if n & 0xC0:
            raise ValueError("étiquette DNS inconnue")
        etiquettes.append(msg[pos + 1:pos + 1 + n].decode("ascii", "replace"))
        pos += 1 + n
    return ".".join(etiquettes).lower().rstrip("."), (fin if fin is not None else pos)


def _dns(releve, msg, qui):
    if len(msg) < 12:
        return
    _, drapeaux, nq, nr, _, _ = struct.unpack("!HHHHHH", msg[:12])
    pos = 12
    questions = []
    for _ in range(nq):
        nom, pos = _lire_nom(msg, pos)
        pos += 4
        if pos > len(msg):
            raise ValueError("question DNS coupée")
        questions.append(nom)
    reponse = bool(drapeaux & 0x8000)
    if not reponse:
        for nom in questions:
            if nom:
                releve.demandes.setdefault(nom, set()).update(qui)
        return
    # Réponse : chaque adresse est rattachée au nom demandé (la chaîne CNAME est suivie).
    alias = {}
    for _ in range(nr):
        nom, pos = _lire_nom(msg, pos)
        if pos + 10 > len(msg):
            return
        type_rr, _, _, taille = struct.unpack("!HHIH", msg[pos:pos + 10])
        pos += 10
        rdata = msg[pos:pos + taille]
        if type_rr == 5:
            cible, _ = _lire_nom(msg, pos)
            alias[cible] = alias.get(nom, nom)
        elif type_rr == 1 and taille == 4:
            releve.nommer(str(ipaddress.IPv4Address(rdata)), alias.get(nom, nom))
        elif type_rr == 28 and taille == 16:
            releve.nommer(str(ipaddress.IPv6Address(rdata)), alias.get(nom, nom))
        pos += taille


# ---------- TLS ----------

def _sni(flux):
    """Nom SNI du premier ClientHello d'un flux réassemblé, ou None."""
    poignee = b""
    pos = 0
    while pos + 5 <= len(flux):
        type_rec, _, taille = struct.unpack("!BHH", flux[pos:pos + 5])
        if type_rec != 22:
            break
        poignee += flux[pos + 5:pos + 5 + taille]
        pos += 5 + taille
        if len(poignee) >= 4 and len(poignee) >= 4 + int.from_bytes(poignee[1:4], "big"):
            break
    if len(poignee) < 4 or poignee[0] != 1:
        return None
    corps = poignee[4:4 + int.from_bytes(poignee[1:4], "big")]
    p = 34
    if p >= len(corps):
        return None
    p += 1 + corps[p]  # session
    if p + 2 > len(corps):
        return None
    p += 2 + struct.unpack("!H", corps[p:p + 2])[0]  # suites
    if p >= len(corps):
        return None
    p += 1 + corps[p]  # compression
    if p + 2 > len(corps):
        return None
    fin = min(len(corps), p + 2 + struct.unpack("!H", corps[p:p + 2])[0])
    p += 2
    while p + 4 <= fin:
        type_ext, taille = struct.unpack("!HH", corps[p:p + 4])
        donnees = corps[p + 4:p + 4 + taille]
        p += 4 + taille
        if type_ext != 0 or len(donnees) < 5:
            continue
        q = 2
        while q + 3 <= len(donnees):
            type_nom, longueur = donnees[q], struct.unpack("!H", donnees[q + 1:q + 3])[0]
            if type_nom == 0:
                return donnees[q + 3:q + 3 + longueur].decode("ascii", "replace").lower().rstrip(".")
            q += 3 + longueur
    return None


def _reassembler(etat):
    segments = etat["segments"]
    if not segments:
        return b""
    debut = etat["isn"] if etat["isn"] is not None else min(segments)
    morceaux = sorted(((s - debut) & 0xFFFFFFFF, d) for s, d in segments.items())
    flux = b""
    for decalage, donnees in morceaux:
        if decalage > len(flux):
            break  # trou
        flux += donnees[len(flux) - decalage:]
    return flux


# ---------- analyse ----------

def _port_53(releve, proto, src, sport, dst, dport, message, qui, sortant):
    """Un envoi vers le port 53 d'une autre adresse qu'un résolveur de la machine est une connexion comme une autre."""
    hors_resolveurs = sortant and dport == 53 and releve.resolveurs is not None and dst not in releve.resolveurs
    if hors_resolveurs:
        releve.connexion((proto, src, sport, dst, dport), qui, True)
    if not message:
        return
    try:
        _dns(releve, message, qui)
    except (ValueError, struct.error, IndexError):
        releve.ignorer("dns illisible", qui)


def _paquet(releve, lien, d, qui, sortant):
    couche = _ip_depuis_lien(lien, d)
    ip = _decoder_ip(*couche) if couche is not None else None
    if ip is None:
        type_trame = f" 0x{d[12:14].hex()}" if lien == 1 and len(d) >= 14 else ""
        releve.ignorer(f"trame non lue{type_trame}" if couche is None else "paquet IP non lu", qui)
        return
    src, dst, proto, charge = ip
    if sortant and qui:
        releve.attribues += 1
    if proto == 17 and len(charge) >= 8:
        sport, dport = struct.unpack("!HH", charge[:4])
        if 53 in (sport, dport):
            _port_53(releve, "udp", src, sport, dst, dport, charge[8:], qui, sortant)
        elif sortant and not _multidiffusion(dst) and dport != 5353:
            releve.connexion(("udp", src, sport, dst, dport), qui, True)
        return
    if proto == 6 and len(charge) >= 20:
        sport, dport, seq = struct.unpack("!HHI", charge[:8])
        decalage = (charge[12] >> 4) * 4
        drapeaux = charge[13]
        donnees = charge[decalage:]
        if 53 in (sport, dport):
            message = donnees[2:2 + struct.unpack("!H", donnees[:2])[0]] if len(donnees) > 2 else b""
            _port_53(releve, "tcp", src, sport, dst, dport, message, qui, sortant)
            return
        if drapeaux & 0x02 and not drapeaux & 0x10:
            releve.syn.add((dst, dport))
        # Une capture sans sens (hors pktap) se lit encore pour ses noms ; elle n'attribue rien.
        if sortant is False:
            return
        if sortant:
            releve.connexion(("tcp", src, sport, dst, dport), qui, bool(drapeaux & 0x02 and not drapeaux & 0x10))
        cle = (src, sport, dst, dport)
        etat = releve._flux.setdefault(cle, {"isn": None, "segments": {}})
        if drapeaux & 0x02:
            etat["isn"] = (seq + 1) & 0xFFFFFFFF
        if donnees:
            base = etat["isn"] if etat["isn"] is not None else min(list(etat["segments"]) + [seq])
            if ((seq - base) & 0xFFFFFFFF) < LIMITE_FLUX:
                etat["segments"].setdefault(seq, donnees)
        return
    releve.ignorer("paquet TCP ou UDP coupé" if proto in (6, 17) else f"protocole {proto}", qui)


def analyser_captures(chemins, resolveurs=None):
    releve = Releve(resolveurs)
    for chemin in chemins:
        for lien, d, qui, sortant in lire_paquets(chemin):
            releve.paquets += 1
            try:
                _paquet(releve, lien, d, qui, sortant)
            except (ValueError, struct.error, IndexError):
                releve.ignorer("paquet illisible", qui)
    for (src, sport, dst, dport), etat in releve._flux.items():
        nom = _sni(_reassembler(etat))
        if nom:
            releve.connexion(("tcp", src, sport, dst, dport), (), False)
            releve.connexions[("tcp", src, sport, dst, dport)]["sni"] = nom
    releve._flux = {}
    return releve


def _programmes(qui):
    return {pid for pid, _ in qui if pid not in AUCUN_PROGRAMME}


def attribuer(qui, kua, categories):
    """« oui » (Kua), « non » (macOS, runner, outil) ou « inconnu »."""
    pids = _programmes(qui)
    if pids & kua:
        return "oui"
    return "non" if pids and all(categories.get(p) in ("macos", "hors") for p in pids) else "inconnu"


def releve_des_sites(releve, kua, categories, sentinelles):
    """{nom: {"a": {attributions}, "par": {programmes}, "pids": {pid: programme}, "ip": {adresses}, "src": {...}}}."""
    sites = {}

    def noter(nom, qui, source, ip=None):
        if _programmes(qui) & sentinelles:
            return
        s = sites.setdefault(nom, {"a": set(), "par": set(), "pids": {}, "ip": set(), "src": set()})
        s["a"].add(attribuer(qui, kua, categories))
        s["pids"].update({p: n for p, n in qui if p not in AUCUN_PROGRAMME})
        s["par"].update(n for p, n in qui if p not in AUCUN_PROGRAMME and n not in ("", "?"))
        s["src"].add(source)
        if ip:
            s["ip"].add(ip)

    for nom, qui in releve.demandes.items():
        if not nom.endswith(EXCLUS_SUFFIXES):
            noter(nom, qui, "dns")
    for (_, _, _, dst, _), c in releve.connexions.items():
        # Les suites d'une connexion ouverte avant la capture, envoyées par le noyau seul, ne sont à personne.
        if not c["neuve"] and not _programmes(c["qui"]):
            continue
        if c["sni"]:
            noter(c["sni"], c["qui"], "sni", dst)
        else:
            for nom in releve.noms_par_ip.get(dst) or {dst}:
                noter(nom, c["qui"], "adresse", dst)
    for nom, s in sites.items():
        s["ip"].update(ip for ip, noms in releve.noms_par_ip.items() if nom in noms)
    return sites


def _attribution(s):
    return "oui" if "oui" in s["a"] else "inconnu" if "inconnu" in s["a"] else "non"


def _nommer(nom, s):
    return f"{nom}, par {', '.join(sorted(s['par'])) or 'un programme non dit'}"


def editeur(application, commande):
    """Vrai pour un programme de l'éditeur : ni le moteur, ni une commande de l'agent."""
    return commande.startswith((f"{application}/Contents/MacOS/", f"{application}/Contents/Frameworks/"))


def pertes(journal):
    """Doutes tirés du journal de tcpdump : la ligne du noyau doit être là, et toutes les pertes à zéro."""
    perdus = re.findall(r"^(\d+) packets? dropped by (kernel|interface)", journal, re.M)
    if not any(qui == "kernel" for _, qui in perdus):
        return ["perte de la capture inconnue : tcpdump n'a pas dit ce que le noyau a perdu"]
    return [f"{n} paquet(s) perdu(s) par la capture ({qui})" for n, qui in perdus if int(n)]


def resolveurs_de(texte):
    """Adresses des résolveurs dans la sortie de « scutil --dns »."""
    return {a.split("%")[0] for a in re.findall(r"^\s*nameserver\[\d+\] : (\S+)", texte, re.M)}


def juger(releve, sites, sentinelles, verifications, requises, kua, commandes, application):
    """Rend (code, lignes du verdict)."""
    # Un site gardé n'est permis qu'aux programmes de l'éditeur : le moteur ou une commande qui le joint est inattendu.
    hors_editeur = {n: {nom for p, nom in s["pids"].items()
                        if p in kua and not editeur(application, commandes.get(p, ""))}
                    for n, s in sites.items()}
    inattendus, gardes = [], []
    for n, s in sorted(sites.items()):
        if _attribution(s) != "oui":
            continue
        if n in SITES_GARDES and not hors_editeur[n]:
            gardes.append(f"permis (gardé par le porteur) : {_nommer(n, s)}")
        else:
            inattendus.append(f"INATTENDU : {_nommer(n, s)}")
    doutes = [f"vérification « {n} » : {verifications.get(n, 'absente')}" for n in requises
              if verifications.get(n) != "ok"]
    doutes += [f"vérification « {n} » : {e}" for n, e in verifications.items() if n not in requises and e != "ok"]
    if not releve.attribues:
        doutes.append("capture vide ou sans programme : rien à attribuer")
    vus = {pid for c in releve.connexions.values() for pid in _programmes(c["qui"])}
    if len(sentinelles) != 2 or not sentinelles <= vus:
        doutes.append("sentinelle de début ou de fin absente : la capture ne couvre pas toute la séance")
    if not commandes:
        doutes.append("aucun programme de Kua relevé")
    # Un programme non identifié à côté d'un programme permis ne l'est pas pour autant.
    doutes += [f"programme non identifié : {_nommer(n, s)}" for n, s in sorted(sites.items())
               if "inconnu" in s["a"]]
    causes = {}
    for (cause, qui), n in releve.ignores.items():
        total, de_kua = causes.get(cause, (0, 0))
        causes[cause] = total + n, de_kua + (n if _programmes(qui) & kua else 0)
    doutes += [f"paquet(s) d'un programme de Kua ignoré(s), {c} : {k}" for c, (_, k) in sorted(causes.items()) if k]
    ignores = [f"paquets ignorés : {c} : {n}" for c, (n, _) in sorted(causes.items())]
    if inattendus:
        return ROUGE, ["SITE INATTENDU : Kua a joint autre chose que sa passerelle.", *inattendus,
                       *(f"et aussi, pas pu vérifier : {d}" for d in doutes), *gardes, *ignores]
    if doutes:
        return INDETERMINE, ["PAS PU VÉRIFIER : ce run ne dit rien de ce que Kua joint.", *doutes, *gardes, *ignores]
    return VERT, ["RIEN D'AUTRE JOINT pendant cette séance : hors sa passerelle locale, Kua n'a joint que les sites "
                  "permis ci-dessous.", *(gardes or ["(aucun)"]), *ignores]


def _ecrire(chemin, lignes):
    with open(chemin, "w") as f:
        for ligne in lignes:
            f.write(ligne + "\n")


def _lire_lignes(chemin):
    with open(chemin, encoding="utf-8", errors="replace") as f:
        return [ligne.rstrip("\n") for ligne in f if ligne.strip()]


def _lire_texte(chemin):
    with open(chemin, encoding="utf-8", errors="replace") as f:
        return f.read()


def _analyse(a):
    resolveurs = resolveurs_de(_lire_texte(a.resolveurs))
    releve = analyser_captures(a.seance, resolveurs)
    commandes = {int(l.split("\t")[0]): l.split("\t", 3)[-1] for l in _lire_lignes(a.processus)}
    categories = {int(l.split("\t")[0]): l.split("\t")[1] for l in _lire_lignes(a.vus)}
    marques = {p for p, c in categories.items() if c == "marque"}
    kua = set(commandes) | marques
    sentinelles = {int(x) for x in a.sentinelles.split(",") if x}
    verifications = {}
    for ligne in _lire_lignes(a.verifications):
        nom, etat = ligne.split("\t")[:2]
        verifications[nom] = etat if verifications.get(nom) in (None, "ok") else verifications[nom]
    sites = releve_des_sites(releve, kua, categories, sentinelles)
    code, verdict = juger(releve, sites, sentinelles, verifications, a.requises.split(), kua, commandes, a.application)
    doutes = pertes(_lire_texte(a.journal_capture))
    if not marques:
        doutes.append("aucun programme reconnu à la variable de la séance : un orphelin passerait inaperçu")
    if not resolveurs:
        doutes.append("résolveurs de la machine inconnus")
    if doutes:
        if code == VERT:
            code = INDETERMINE
            verdict[0] = "PAS PU VÉRIFIER : ce run ne dit rien de ce que Kua joint."
        verdict[1:1] = [f"et aussi, pas pu vérifier : {d}" if code == ROUGE else d for d in doutes]

    # Colonnes lues par outils/domaines-couverts.sh : 4e = attribué à Kua, 6e = retenu ; 7e = d'où vient la demande.
    bruts = ["# domaine\tsources\tadresses\tkua\tprogrammes\tretenu\torigine"]
    for nom, s in sorted(sites.items()):
        attribution = _attribution(s)
        origine = {"oui": "kua", "inconnu": "non-rattache"}.get(attribution) or (
            "hors" if any(categories.get(p) == "hors" for p in s["pids"]) else "macos")
        bruts.append("\t".join([nom, ",".join(sorted(s["src"])), ",".join(sorted(s["ip"])) or "-", attribution,
                                ",".join(sorted(s["par"])) or "-", "non" if attribution == "non" else "oui", origine]))
    _ecrire(os.path.join(a.sortie, "domaines-seance-bruts.txt"), bruts)
    _ecrire(os.path.join(a.sortie, "domaines-kua.txt"),
            [n for n, s in sorted(sites.items()) if _attribution(s) == "oui"])
    verdict.append(f"capture : {releve.paquets} paquets ({sum(releve.ignores.values())} ignorés), {len(sites)} sites")
    return code, verdict


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--seance", nargs="+", required=True)
    p.add_argument("--voit", type=int)
    for option in ("--application", "--processus", "--vus", "--sentinelles", "--verifications", "--requises",
                   "--journal-capture", "--resolveurs", "--sortie"):
        p.add_argument(option)
    a = p.parse_args(argv)
    if a.voit is not None:
        try:
            releve = analyser_captures(a.seance)
        except (CaptureIllisible, OSError, struct.error):
            return 1
        return 0 if any(a.voit in _programmes(c["qui"]) for c in releve.connexions.values()) else 1
    os.makedirs(a.sortie, exist_ok=True)
    try:
        code, verdict = _analyse(a)
    except Exception as e:  # une panne de l'outil n'est ni un succès ni un site inattendu
        code, verdict = INDETERMINE, ["PAS PU VÉRIFIER : l'analyse a échoué.", f"{type(e).__name__} : {e}"]
    _ecrire(os.path.join(a.sortie, "verdict.txt"), verdict)
    print("\n".join(verdict))
    return code


if __name__ == "__main__":
    sys.exit(main())
