"""Analyse des captures de kua-observer-reseau.yml (python3 standard, aucune dépendance).

Lit des captures tcpdump (pcap classique ou pcapng ; liens Ethernet, NULL/LOOP, IP brut, Linux
SLL) et en tire :
  (a) les noms des requêtes DNS (UDP ou TCP, port 53) et les adresses de leurs réponses A/AAAA ;
  (b) les noms SNI des ClientHello TLS (TCP, tout port ; flux réassemblé sur ses 64 premiers Kio) ;
  (c) les destinations des SYN TCP sortants et des flux UDP (hors 53 et multidiffusion).
Le relevé lsof (échantillonneur.py) attribue des adresses distantes aux processus de Kua.

Non lu : le SNI de QUIC (chiffré par les clés Initial : il faudrait AES, absent de la bibliothèque
standard) ; un flux QUIC apparaît dans ip-sans-nom.txt si son adresse n'a pas de nom DNS.

Usage : analyser.py --temoin <pcap>... --seance <pcap>... [--lsof <tsv>] --sortie <dossier>
"""

import argparse
import ipaddress
import os
import struct
import sys

LIMITE_FLUX = 65536
EXCLUS_SUFFIXES = (".arpa", ".local")


class CaptureIllisible(Exception):
    pass


class Releve:
    def __init__(self):
        self.questions_dns = set()
        self.noms_par_ip = {}  # ip -> {noms}
        self.sni = set()
        self.sni_par_ip = {}  # ip -> {noms}
        self.syn = set()  # (ip, port)
        self.udp = set()  # (ip, port)
        self.paquets = 0
        self.ignores = 0
        self._flux = {}  # (src, sport, dst, dport) -> {"isn": int|None, "segments": {seq: bytes}}

    def nommer(self, ip, nom):
        self.noms_par_ip.setdefault(ip, set()).add(nom)


# ---------- lecture des fichiers ----------

def lire_paquets(chemin):
    """Rend (lien, octets) pour chaque paquet d'un pcap ou d'un pcapng."""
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
        yield lien, donnees[pos:pos + longueur]
        pos += longueur


def _lire_pcapng(chemin, donnees):
    pos = 0
    o = "<"
    liens = []
    while pos + 12 <= len(donnees):
        type_bloc = struct.unpack(o + "I", donnees[pos:pos + 4])[0]
        if type_bloc == 0x0A0D0D0A:
            ordre = donnees[pos + 8:pos + 12]
            o = "<" if ordre == b"\x4d\x3c\x2b\x1a" else ">"
            liens = []
        longueur = struct.unpack(o + "I", donnees[pos + 4:pos + 8])[0]
        if longueur < 12 or pos + longueur > len(donnees):
            break
        corps = donnees[pos + 8:pos + longueur - 4]
        if type_bloc == 1 and len(corps) >= 2:
            liens.append(struct.unpack(o + "H", corps[:2])[0])
        elif type_bloc == 6 and len(corps) >= 20:
            interface, _, _, capture, _ = struct.unpack(o + "IIIII", corps[:20])
            if interface < len(liens):
                yield liens[interface], corps[20:20 + capture]
        elif type_bloc == 3 and len(corps) >= 4 and liens:
            yield liens[0], corps[4:]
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


def _dns(releve, msg):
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
        releve.questions_dns.update(n for n in questions if n)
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

def _paquet(releve, lien, d):
    couche = _ip_depuis_lien(lien, d)
    if couche is None:
        releve.ignores += 1
        return
    ip = _decoder_ip(*couche)
    if ip is None:
        releve.ignores += 1
        return
    src, dst, proto, charge = ip
    if proto == 17 and len(charge) >= 8:
        sport, dport = struct.unpack("!HH", charge[:4])
        if 53 in (sport, dport):
            _dns(releve, charge[8:])
        elif not _multidiffusion(dst) and dport != 5353:
            releve.udp.add((dst, dport))
        return
    if proto == 6 and len(charge) >= 20:
        sport, dport, seq = struct.unpack("!HHI", charge[:8])
        decalage = (charge[12] >> 4) * 4
        drapeaux = charge[13]
        donnees = charge[decalage:]
        if drapeaux & 0x02 and not drapeaux & 0x10:
            releve.syn.add((dst, dport))
        if 53 in (sport, dport) and len(donnees) > 2:
            _dns(releve, donnees[2:2 + struct.unpack("!H", donnees[:2])[0]])
            return
        cle = (src, sport, dst, dport)
        etat = releve._flux.setdefault(cle, {"isn": None, "segments": {}})
        if drapeaux & 0x02:
            etat["isn"] = (seq + 1) & 0xFFFFFFFF
        if donnees:
            base = etat["isn"] if etat["isn"] is not None else min(list(etat["segments"]) + [seq])
            if ((seq - base) & 0xFFFFFFFF) < LIMITE_FLUX:
                etat["segments"].setdefault(seq, donnees)
        return
    releve.ignores += 1


def analyser_captures(chemins):
    releve = Releve()
    for chemin in chemins:
        for lien, d in lire_paquets(chemin):
            releve.paquets += 1
            try:
                _paquet(releve, lien, d)
            except (ValueError, struct.error, IndexError):
                releve.ignores += 1
    for (_, _, dst, _), etat in releve._flux.items():
        nom = _sni(_reassembler(etat))
        if nom:
            releve.sni.add(nom)
            releve.sni_par_ip.setdefault(dst, set()).add(nom)
    releve._flux = {}
    return releve


def _ip_distante(nom):
    """« a:1->b:2 (ETAT) » ou « [x]:1->[y]:2 » -> adresse distante, ou None."""
    if "->" not in nom:
        return None
    distante = nom.split("->", 1)[1].split(" ", 1)[0]
    if distante.startswith("["):
        return distante[1:distante.find("]")]
    return distante.rsplit(":", 1)[0]


def lire_lsof(chemin):
    """Relevé de echantillonneur.py (horodatage, pid, commande, proto, nom) -> {ip: {commandes}}."""
    kua = {}
    if not chemin or not os.path.exists(chemin):
        return kua
    with open(chemin, encoding="utf-8", errors="replace") as f:
        for ligne in f:
            champs = ligne.rstrip("\n").split("\t")
            if len(champs) != 5:
                continue
            ip = _ip_distante(champs[4])
            if not ip:
                continue
            try:
                if ipaddress.ip_address(ip).is_loopback:
                    continue
            except ValueError:
                continue
            kua.setdefault(ip, set()).add(champs[2])
    return kua


def _domaines(releve):
    return releve.questions_dns | releve.sni


def _ecrire(chemin, lignes):
    with open(chemin, "w") as f:
        for ligne in lignes:
            f.write(ligne + "\n")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--temoin", nargs="+", required=True)
    p.add_argument("--seance", nargs="+", required=True)
    p.add_argument("--lsof")
    p.add_argument("--sortie", required=True)
    a = p.parse_args(argv)
    for chemin in a.temoin + a.seance:
        if not os.path.isfile(chemin):
            print(f"ECHEC : capture absente : {chemin}", file=sys.stderr)
            return 1
    try:
        temoin = analyser_captures(a.temoin)
        seance = analyser_captures(a.seance)
    except CaptureIllisible as e:
        print(f"ECHEC : {e}", file=sys.stderr)
        return 1
    kua = lire_lsof(a.lsof)
    os.makedirs(a.sortie, exist_ok=True)

    vus_temoin = _domaines(temoin)
    ips_temoin = {ip for ip, _ in temoin.syn | temoin.udp}
    _ecrire(os.path.join(a.sortie, "temoin.txt"), sorted(vus_temoin))

    ips_par_nom = {}
    for source in (seance.noms_par_ip, seance.sni_par_ip):
        for ip, noms in source.items():
            for nom in noms:
                ips_par_nom.setdefault(nom, set()).add(ip)

    retenus = []
    bruts = ["# domaine\tsources\tadresses\tkua_lsof\tdans_temoin\tretenu"]
    for nom in sorted(_domaines(seance)):
        sources = ",".join(s for s, ens in (("dns", seance.questions_dns), ("sni", seance.sni)) if nom in ens)
        ips = sorted(ips_par_nom.get(nom, ()))
        attribue = "oui" if any(ip in kua for ip in ips) else ("non" if ips else "inconnu")
        dans_temoin = nom in vus_temoin
        if dans_temoin:
            retenu = "non (temoin)"
        elif nom.endswith(EXCLUS_SUFFIXES):
            retenu = "non (resolution locale)"
        else:
            retenu = "oui"
            retenus.append(nom)
        bruts.append("\t".join([nom, sources, ",".join(ips) or "-", attribue,
                                "oui" if dans_temoin else "non", retenu]))
    _ecrire(os.path.join(a.sortie, "domaines-seance-bruts.txt"), bruts)
    _ecrire(os.path.join(a.sortie, "domaines-kua.txt"), retenus)

    nommees = set(seance.noms_par_ip) | set(seance.sni_par_ip)
    sans_nom = ["# adresse\tproto\tports\tkua_lsof\tprocessus\tvue_au_temoin"]
    destinations = {}
    for proto, ens in (("tcp", seance.syn), ("udp", seance.udp)):
        for ip, port in ens:
            if ip not in nommees:
                destinations.setdefault((ip, proto), set()).add(port)
    for (ip, proto), ports in sorted(destinations.items()):
        sans_nom.append("\t".join([ip, proto, ",".join(str(x) for x in sorted(ports)),
                                   "oui" if ip in kua else "non", ",".join(sorted(kua.get(ip, ()))) or "-",
                                   "oui" if ip in ips_temoin else "non"]))
    _ecrire(os.path.join(a.sortie, "ip-sans-nom.txt"), sans_nom)

    print(f"temoin : {temoin.paquets} paquets, {len(vus_temoin)} domaines ; "
          f"seance : {seance.paquets} paquets ({seance.ignores} ignores), {len(_domaines(seance))} domaines, "
          f"{len(retenus)} retenus pour Kua, {len(sans_nom) - 1} adresses sans nom")
    return 0


if __name__ == "__main__":
    sys.exit(main())
