// Puts everything in this folder into one self-contained page, ../index.html. Needs only Node: node source/scripts/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const at = p => new URL('../' + p, import.meta.url), read = p => readFileSync(at(p), 'utf8');
const engine = read('src/engine.js'), ai = read('src/ai.js');
writeFileSync(at('src/rules.mjs'), `// Made by scripts/build.mjs for the tests. Do not edit.\n${engine}\n${ai}\nexport { SJ, AI };\n`);
// a module as a plain script: its exports become the fields of one global
const plain = (name, file, use = '') => {
  const src = read('src/' + file).replace(/^import .*$/gm, ''), out = [...src.matchAll(/^export (?:async )?(?:const|class|function) (\w+)/gm)].map(m => m[1]);
  return `const ${name} = (() => {\n${use}\n${src.replace(/^export /gm, '')}\nreturn { ${out.join(', ')} };\n})();`;
};
const tag = (js, id = '') => { if (/<\/script/i.test(js)) throw new Error('A script contains a closing script tag'); return `<script${id && ` id="${id}"`}>\n${js}\n</script>`; };
const scripts = [tag(engine, 'engine'), tag(ai, 'ai'), tag('/* jsQR 1.4.0, Apache-2.0, github.com/cozmo/jsQR */\n' + read('vendor/jsQR.js')), tag(read('vendor/qrcode.js')),
  tag(plain('TABLE', 'table.mjs', 'const S = SJ;')), tag(plain('ROOM', 'room.mjs', 'const { Table, newTable } = TABLE;')), tag(plain('LINK', 'link.mjs')), tag(read('src/solo.js')), tag(read('src/multi.js'))].join('\n');
const html = read('src/page.html').replace('/*CSS*/', () => read('css/game.css') + read('css/multi.css')).replace('<!--SCRIPTS-->', () => '<!-- Built from the source folder. Edit the files there, not this one. -->\n' + scripts);
writeFileSync(new URL('../../index.html', import.meta.url), html);
