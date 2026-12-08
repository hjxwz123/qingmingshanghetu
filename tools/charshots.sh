#!/bin/bash
# renders the character test sheets
SP=$1
cd ~/qingming
node tools/shot.mjs "test/chars.html?cam=lineup&t=0.15" $SP/c_lineup.png 1100 620 150 2>&1 | grep -iE "pageerror|error" | grep -v 404
node tools/shot.mjs "test/chars.html?cam=faces&clip=idle" $SP/c_faces.png 900 600 150 2>&1 | grep -iE "pageerror" 
node tools/shot.mjs "test/chars.html?cam=poses&t=0.3" $SP/c_poses.png 1200 560 150 2>&1 | grep -iE "pageerror"
node tools/shot.mjs "test/chars.html?cam=animals&t=0.3" $SP/c_animals.png 1200 640 150 2>&1 | grep -iE "pageerror"
echo done
