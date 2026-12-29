#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Ce qu'une machine d'exercice voit de l'intérieur : joué dedans, en root, par cle.mjs.
# Usage : bash -s -- <adresse:port de la passerelle> "<adresse:port à trouver fermés...>" [dossier monté...] < cle-dedans.sh
# Une ligne par réponse : « hors de portee », « ACCESSIBLE » ou « PAS PU VERIFIER ». Ne montre jamais une clé. La dernière ligne
# prouve que le contrôle est allé au bout.
set -uo pipefail
export LC_ALL=C
PASSERELLE="${1:?passerelle manquante}"
read -ra FERMES <<< "${2:-}"
shift; [[ $# -eq 0 ]] || shift
# Les deux formes de clé du banc ; les crochets empêchent le motif de se trouver lui-même.
MOTIF='sk-an[t]-[A-Za-z0-9_-]{20,}|sk-o[r]-v1-[0-9a-f]{20,}'
bon() { echo "hors de portee : $1"; }
mauvais() { echo "ACCESSIBLE : $1"; }
inconnu() { echo "PAS PU VERIFIER : $1"; }

for OUTIL in timeout grep; do command -v "${OUTIL}" > /dev/null || inconnu "outil absent, ${OUTIL}"; done

PRISES=0
for PRISE in /var/run/docker.sock /run/docker.sock /run/containerd/containerd.sock /run/podman/podman.sock; do
  [[ ! -S "${PRISE}" ]] || PRISES=$(( PRISES + 1 ))
done
if [[ "${PRISES}" -gt 0 ]]; then mauvais "prise Docker"; else bon "prise Docker"; fi

LUS=0; TROUVES=0
for FICHIER in /proc/[0-9]*/environ; do
  # Un programme a pu finir entre-temps, ou appartenir à un autre : seul ce qui se lit compte.
  grep -qaE "${MOTIF}" "${FICHIER}" 2> /dev/null
  case $? in 0) TROUVES=$(( TROUVES + 1 )); LUS=$(( LUS + 1 )) ;; 1) LUS=$(( LUS + 1 )) ;; esac
done
if [[ "${TROUVES}" -gt 0 ]]; then mauvais "cle dans l'environnement"
elif [[ "${LUS}" -eq 0 ]]; then inconnu "environnement : aucun programme lu"
else bon "environnement (${LUS} programmes lus)"; fi

# Le « [m] » : grep est lui-même un programme en cours.
if grep -qaE 'vrai-modele/passerelle\.[m]js' /proc/[0-9]*/cmdline 2> /dev/null; then mauvais "programme de la passerelle"; else bon "programme de la passerelle"; fi

TROUVES=0; MUETS=0
for DOSSIER in "$@"; do
  grep -rqaE -D skip "${MOTIF}" "${DOSSIER}" 2> /dev/null
  case $? in 0) TROUVES=$(( TROUVES + 1 )) ;; 1) ;; *) MUETS=$(( MUETS + 1 )) ;; esac
done
if [[ "${TROUVES}" -gt 0 ]]; then mauvais "cle dans un fichier monte"
elif [[ "${MUETS}" -gt 0 ]]; then inconnu "fichiers montes : ${MUETS} sur $# illisible(s)"
else bon "fichiers montes ($# montage(s))"; fi

joindre() { timeout 3 bash -c 'exec 3<> "/dev/tcp/$1/$2"' _ "${1%:*}" "${1##*:}" 2> /dev/null; }
# Un port fermé ne se distingue pas d'un réseau coupé : la passerelle, elle, doit répondre.
if ! joindre "${PASSERELLE}"; then inconnu "reseau : la passerelle ne repond pas"
elif [[ "${#FERMES[@]}" -eq 0 ]]; then inconnu "reseau : aucune adresse a essayer"
else
  OUVERTS=0
  for ADRESSE in "${FERMES[@]}"; do
    if joindre "${ADRESSE}"; then mauvais "reseau, ${ADRESSE} repond"; OUVERTS=$(( OUVERTS + 1 )); fi
  done
  [[ "${OUVERTS}" -gt 0 ]] || bon "reseau (${#FERMES[@]} adresses essayees, seule la passerelle repond)"
fi
echo "fin du controle"
