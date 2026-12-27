const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = __dirname;
const srcDir = path.join(root, 'src');

const jsOrder = [
  '00_constants.js',
  '01_textures.js',
  '01b_char_textures.js',
  '01c_weapon_textures.js',
  '02_meshes.js',
  '02b_arch_clutter.js',
  '02c_char_npc_meshes.js',
  '02d_weapons_gear.js',
  '03a_anim.js',
  '03b_anim_enemies.js',
  '03c_postfx.js',
  '03_renderer.js',
  '04_audio.js',
  '05_items.js',
  '06_world.js',
  '07_combat.js',
  '07b_bosses.js',
  '08_ui.js'
];

// Syntax check all JS modules first
for (const file of jsOrder) {
  const full = path.join(srcDir, file);
  if (!fs.existsSync(full)) {
    console.error(`Missing source file: ${file}`);
    process.exit(1);
  }
  try {
    execSync(`node --check "${full}"`, { stdio: 'pipe' });
    console.log(`[OK] Syntax verified: ${file}`);
  } catch (err) {
    console.error(`[FAIL] Syntax error in ${file}:`);
    console.error(err.stderr ? err.stderr.toString() : err.message);
    process.exit(1);
  }
}

const cssPath = path.join(srcDir, 'styles.css');
if (!fs.existsSync(cssPath)) {
  console.error('Missing src/styles.css');
  process.exit(1);
}

const css = fs.readFileSync(cssPath, 'utf8');
const scripts = jsOrder.map(file => {
  const code = fs.readFileSync(path.join(srcDir, file), 'utf8');
  return `<!-- ===== ${file} ===== -->\n<script>\n${code}\n</script>`;
}).join('\n\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sanctum of Ash — Dark Fantasy Action RPG</title>
  <style>
${css}
  </style>
</head>
<body>
  <div id="game-root">
    <canvas id="gl-canvas"></canvas>
    <canvas id="overlay-canvas"></canvas>
    <div id="ui-layer"></div>
  </div>
${scripts}
</body>
</html>
`;

const outMain = path.join(root, 'sanctum-of-ash.html');
fs.writeFileSync(outMain, html, 'utf8');
console.log(`\nBuilt standalone game: ${outMain} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
