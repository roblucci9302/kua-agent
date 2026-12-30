#!/bin/sh
# kua_change: fichier propre à Kua (banc public). `pi --mode json` sort 0 même quand sa dernière réponse est une erreur ; Kua et OpenCode
# sortent 1. Le juge cherche une panne du fournisseur plus loin après une sortie en erreur : les trois doivent sortir pareil.
# Usage, dans la machine de l'exercice : pi-arret.sh <trace>. Sortie : 1 si la dernière réponse de l'IA est une erreur, 0 sinon.
derniere="$( grep -a '^{"type":"message_end"' "$1" | grep -a '"role":"assistant"' | tail -n 1 )"
case "${derniere}" in
  *'"stopReason":"error"'*) echo "pi : la derniere reponse est une erreur" >&2; exit 1 ;;
esac
