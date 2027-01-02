#!/bin/sh
set -eu
slicer=$1
model=$2
case "$slicer" in
  cura)
    exec /usr/bin/time -f '%e,%M,%U,%S' -o /work/metrics.txt /usr/bin/CuraEngine \
      slice -v -m1 -j /bench/profiles/cura-printer.def.json -o /work/output.gcode -l "/work/models/$model.stl"
    ;;
  prusa)
    exec /usr/bin/time -f '%e,%M,%U,%S' -o /work/metrics.txt /usr/bin/prusa-slicer \
      --load /bench/profiles/prusa.ini --dont-arrange --export-gcode \
      --output /work/output.gcode "/work/models/$model.stl"
    ;;
  *) exit 64 ;;
esac
