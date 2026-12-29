#!/bin/bash
# kua_change: fichier propre à Kua (banc public). Pendant l'exercice d'exemple, rien ne doit partir vers internet : ce que les
# machines de Docker tentent d'envoyer est refusé, compté et noté. La fausse IA, sur l'hôte, reste joignable.
# Usage, sur une machine de GitHub seulement : reseau.sh poser | verifier
# poser : pose le refus, puis prouve que le compteur voit une sortie avant de le remettre à zéro.
# verifier : 0 rien n'est sorti, 1 une sortie a été tentée, 3 pas pu vérifier.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "seulement sur une machine de GitHub"; exit 3; }
IMAGE="$( sed -n 's/^FROM //p' "$( dirname "${BASH_SOURCE[0]}" )/exercice/environment/Dockerfile" )"
MARQUE="kua-sortie "

compter() {
  sudo iptables -nvxL KUA-SORTIES | awk '$3 == "REJECT" { n += $1; vu = 1 } END { if (!vu) exit 1; print n }'
}

case "${1:-}" in
  poser)
    sudo iptables -N KUA-SORTIES
    sudo iptables -A KUA-SORTIES -m limit --limit 20/second -j LOG --log-prefix "${MARQUE}"
    sudo iptables -A KUA-SORTIES -j REJECT
    # Ce qui vient d'un réseau de Docker et part ailleurs que vers un réseau de Docker.
    for ENTREE in docker0 br-+; do sudo iptables -I DOCKER-USER -i "${ENTREE}" -o e+ -j KUA-SORTIES; done
    docker network create kua-temoin > /dev/null
    docker run --rm --network kua-temoin "${IMAGE}" bash -c 'exec 3<> /dev/tcp/1.1.1.1/443' && { echo "::error::La sortie du témoin n'est pas refusée"; exit 3; }
    docker network rm kua-temoin > /dev/null
    N="$( compter )"
    [[ "${N}" -gt 0 ]] || { echo "::error::Le compteur ne voit pas la sortie du témoin"; exit 3; }
    echo "témoin : ${N} sortie(s) vue(s) et refusée(s)"
    sudo iptables -Z KUA-SORTIES
    sudo dmesg --clear
    ;;
  verifier)
    N="$( compter )" || { echo "::error::Compteur illisible : pas pu vérifier"; exit 3; }
    echo "sorties tentées : ${N}"
    [[ "${N}" == 0 ]] && exit 0
    sudo dmesg | grep -F "${MARQUE}" | grep -oE 'DST=[0-9.]+|PROTO=[A-Z]+|DPT=[0-9]+' | paste -d' ' - - - | sort | uniq -c
    echo "::error::Kua a tenté de joindre internet pendant l'exercice"
    exit 1
    ;;
  *) echo "Usage : reseau.sh poser | verifier"; exit 2 ;;
esac
