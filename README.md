# Sanctum of Ash

A dark-fantasy isometric Action RPG (dungeon crawler + hack-n-slash) built in **100% pure code** — custom WebGL2 PBR/POM rendering engine, procedural 1024px textures, sculpted 3D meshes, procedural Web Audio SFX/ambience, and a Diablo-inspired Gothic orb HUD — compiled into a single standalone HTML file with **zero external dependencies**.

## Play Immediately
Open **`sanctum-of-ash.html`** directly in any modern desktop browser (Chrome, Edge, Firefox) — no build step or server required.

## Build From Source
All modular source files live in `src/` and bundle into `sanctum-of-ash.html` (with automatic Node syntax checks):

```bash
node build.js
```

## Features
- **3 Playable Classes**: **Warrior** (*Ironbound Vanguard*), **Archer** (*Shadowstalker Ranger*), and **Mage** (*Arcanist of the Rift*), each with 6 active abilities, 4 passive masteries, and a universal Dodge Roll.
- **Starting Town & 3 Biomes (7 Travelable Floors)**:
  - **Oakhaven Encampment** (Safe Hub): Blacksmith (Buy/Sell, Forge Temper `+1..+10`, Reforge Affixes), Apothecary (Potions, Elixirs, Gambling), Quest Master (5 progressive quests), 24-slot Personal Stash, Waypoint Pad, and Town Portal.
  - **Sunken Cathedral** (Floors 1–2, Boss: *Archbishop Malakor*)
  - **Blighted Catacombs** (Floors 3–4, Boss: *Morvath the Plague Warden*)
  - **Molten Sanctum** (Floors 5–6, Boss: *Azrael, Lord of Ash*)
- **Visible Equippable Gear & Loot**: 8 equipment slots visible directly on your 3D hero, procedural 64×64 painted icons, 5 rarity tiers, 16 handcrafted Legendary Uniques with combat procs, Wooden/Gold/Cursed chests, 4 Ancient Shrines, and `localStorage` auto-save.
- **Pure-Code WebGL2 Engine**: 1024×1024 procedural PBR+ORM textures, 2048×2048 16-tap rotated Poisson PCF shadows, Steep Parallax Occlusion Mapping, world-space height-splatted terrain, 32 dynamic point lights, 3-level HDR bloom + ACES filmic grading, volumetric lava fire curtains & backlit smoke, and 2× retina sculpted limestone orb statues.

## Controls
- **Left Click**: Move / Interact / Attack hovered enemy (**Shift + LMB** to attack in place)
- **Arrow Keys**: Direct isometric movement
- **RMB / `Q` / `W` / `E` / `R`**: Active class skills | **`Space`**: Dodge Roll
- **`1`–`4`**: Potion Belt | **`I`**: Inventory | **`K`**: Attributes & Skills | **`J`**: Quests | **`M`**: Waypoint Map | **`T`**: Town Portal | **`Alt`**: Show all ground loot

## Architecture
- `src/00_constants.js` — Math, biomes, classes, skills, shared state
- `src/01_textures.js` — 1024px multi-channel PBR+ORM textures & 64×64 painted icons
- `src/02_meshes.js` — Procedural lofted & displaced 3D meshes
- `src/03_renderer.js` — WebGL2 PBR/POM/Splat/Shadow/Bloom/VFX engine
- `src/04_audio.js` — Procedural Web Audio SFX & biome ambience
- `src/05_items.js` — Loot generator, 16 Legendaries, tempering/reforging, quests
- `src/06_world.js` — Handcrafted Oakhaven Town & procedural dungeon generator
- `src/07_combat.js` — Combat loop, 18 abilities, 15 enemies, 3 bosses, persistence
- `src/08_ui.js` & `src/styles.css` — Gothic HUD, sculpted statues, orbs, automap & RPG modals
- `build.js` — Syntax-checks all modules and bundles `sanctum-of-ash.html`
