#!/bin/bash
# kua_change: juge de notre exercice (banc public). Sans réseau : une comparaison, puis la note.
if [ -f /app/bonjour.txt ] && [ "$(cat /app/bonjour.txt)" = "bonjour de kua" ]; then
  echo 1 > /logs/verifier/reward.txt
else
  echo 0 > /logs/verifier/reward.txt
fi
