"""Réponse du modèle lue dans la base du moteur (kilo.db), en lecture seule.

Séance observée en mode « vrai modèle » (kua-observer-reseau.yml, modele=anthropic) : après la
séance, les messages de l'assistant (fournisseur, modèle, fin, erreur, parties texte) sont écrits
dans reponse-modele.json de l'artefact. Jamais les parties de l'utilisateur, ni le raisonnement,
ni les sorties d'outils.

Schéma lu (Kilo 7.8.40, core/src/session/sql.ts et packages/schema/src/v1/session.ts) :
  message(id, session_id, time_created, time_updated, data)  data JSON : role, providerID,
      modelID, time.completed, finish, error {name, data.message}
  part(id, message_id, session_id, time_created, time_updated, data)  data JSON : type ("text"),
      text, synthetic, ignored
La base est en WAL : l'ouverture `mode=ro` lit aussi ce qui n'est pas encore reporté.

Usage : python3 -I extraire_reponse.py --base <kilo.db> --sortie <json> [--fournisseur <id>]
Sort 0 s'il existe un message de l'assistant terminé, au texte non vide (et du fournisseur
demandé) ; 1 sinon ; 2 si la base ou ses tables sont illisibles (la sortie est écrite dans les
trois cas, avec le champ « erreur »).
"""

import argparse
import json
import os
import sqlite3
import sys
import urllib.parse

ERREUR_MAX = 300

REQUETE_MESSAGES = """
SELECT session_id, id,
       json_extract(data, '$.providerID'), json_extract(data, '$.modelID'),
       json_extract(data, '$.time.completed'), json_extract(data, '$.finish'),
       json_extract(data, '$.error')
FROM message
WHERE json_extract(data, '$.role') = 'assistant'
ORDER BY time_created, id
"""

REQUETE_TEXTES = """
SELECT json_extract(data, '$.text')
FROM part
WHERE message_id = ?
  AND json_extract(data, '$.type') = 'text'
  AND coalesce(json_extract(data, '$.synthetic'), 0) = 0
  AND coalesce(json_extract(data, '$.ignored'), 0) = 0
ORDER BY time_created, id
"""


class BaseIllisible(Exception):
    pass


def erreur_lisible(brut):
    if not brut:
        return None
    try:
        e = json.loads(brut)
    except ValueError:
        return str(brut)[:ERREUR_MAX]
    nom = e.get("name", "erreur") if isinstance(e, dict) else "erreur"
    donnees = e.get("data") if isinstance(e, dict) else None
    message = donnees.get("message", "") if isinstance(donnees, dict) else ""
    return f"{nom}: {message}"[:ERREUR_MAX]


def lire(chemin):
    """Messages de l'assistant, du plus ancien au plus récent."""
    if not os.path.isfile(chemin):
        raise BaseIllisible(f"base absente : {chemin}")
    uri = "file:" + urllib.parse.quote(os.path.abspath(chemin)) + "?mode=ro"
    try:
        cx = sqlite3.connect(uri, uri=True)
    except sqlite3.Error as e:
        raise BaseIllisible(f"base illisible : {e}") from e
    try:
        lignes = cx.execute(REQUETE_MESSAGES).fetchall()
        messages = []
        for session, message, fournisseur, modele, termine, fin, erreur in lignes:
            textes = [t for (t,) in cx.execute(REQUETE_TEXTES, (message,)).fetchall() if t]
            messages.append({
                "session": session,
                "message": message,
                "fournisseur": fournisseur,
                "modele": modele,
                "termine": termine is not None,
                "fin": fin,
                "erreur": erreur_lisible(erreur),
                "texte": "".join(textes),
            })
        return messages
    except sqlite3.Error as e:
        raise BaseIllisible(f"tables message et part illisibles : {e}") from e
    finally:
        cx.close()


def repondu(messages, fournisseur=None):
    return any(
        m["termine"] and m["texte"].strip() and (fournisseur is None or m["fournisseur"] == fournisseur)
        for m in messages
    )


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--base", required=True)
    p.add_argument("--sortie", required=True)
    p.add_argument("--fournisseur")
    a = p.parse_args(argv)
    try:
        messages, erreur = lire(a.base), None
    except BaseIllisible as e:
        messages, erreur = [], str(e)
    with open(a.sortie, "w", encoding="utf-8") as f:
        json.dump({"erreur": erreur, "messages": messages}, f, ensure_ascii=False, indent=2)
        f.write("\n")
    if erreur:
        print(f"ECHEC : {erreur}", file=sys.stderr)
        return 2
    ok = repondu(messages, a.fournisseur)
    resume = ", ".join(f"{m['fournisseur']}/{m['modele']} termine={m['termine']}" for m in messages) or "aucun"
    print(f"messages de l'assistant : {resume}", file=sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
