# Third-party material

This is a non-commercial, open-source project. Everything bundled with it must allow redistribution.
The code and procedurally generated content are the project's own; the material below comes from others.

| What | Where it is used | Source | License |
|---|---|---|---|
| three.js r170 | `lib/three.module.js` | https://threejs.org | MIT |
| 清明上河图 (Zhang Zeduan, 12th c.), scan | `assets/scroll_*.jpg` | Wikimedia Commons, "Alongtheriver QingMing.jpg" | Public domain |
| Noto Serif SC (subset) | `fonts/notoserifsc-sub.woff2` | Google / Adobe | SIL Open Font License 1.1 |
| Ma Shan Zheng (subset) | `fonts/mashanzheng-sub.woff2` | Ma Shan Zheng | SIL Open Font License 1.1 |
| Photo-scanned PBR textures (roofs, plaster, wood, ground, bark, fabrics) | `assets/tex/*`, `assets/people/fab_*` | Poly Haven, https://polyhaven.com | CC0 1.0 |
| MakeHuman base mesh, targets, skeleton, weights, skins, eyes, eyebrows, eyelashes, proxy meshes | `assets/people/*` (baked by `tools/mh`) | MakeHuman, https://www.makehumancommunity.org | CC0 1.0 |
| Rigged people (7 avatars, re-posed and dressed in Song clothing) and animals (donkey, horse, ox, Bactrian camel, pig, dog) with their textures | `assets/people/people.bin` (templates `rb*`), `assets/people/rb_*`, `assets/animals/*` (built by `tools/rb/`) | Microsoft Rocketbox Avatar Library, https://github.com/microsoft/Microsoft-Rocketbox | MIT |
| FBX parser used offline | `tools/vendor/three/` | three.js r170 examples (FBXLoader, fflate, NURBS) | MIT |
| Motion capture: walking styles, bows, pointing the way, calling out | `assets/people/mocap.json` (clips `walk_*`, `bow_*`, `guide_*`, `call_*`, `respond_*`) | Bandai Namco Research Motion Dataset 1, https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset | CC BY-NC 4.0 (non-commercial) |
| Motion capture (walk, slow walk, conversation) | `assets/people/mocap.json` (retargeted by `tools/mh/mocap.mjs`) | CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu (BVH conversion by Bruce Hahne, via github.com/sfd158/cmu-mocap) | Free to use and include in products; not to be resold as data |

Offline build tools (not shipped with the page): meshoptimizer (MIT), sharp (Apache-2.0), Puppeteer (Apache-2.0).

Bandai Namco attribution: *Motion data: Bandai Namco Research Inc., "Bandai-Namco-Research-Motiondataset", CC BY-NC 4.0.* Because of this dataset, `assets/people/mocap.json` may only be reused non-commercially.

CMU's requested acknowledgement: *The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.*

When adding assets, prefer CC0 / CC BY / CC BY-SA. CC BY-NC is acceptable for this non-commercial project, but it makes those
files non-commercial for anyone who reuses them. Marketplace "royalty-free" models, Mixamo files and Unreal MetaHumans do not
allow redistribution and must not be committed.
