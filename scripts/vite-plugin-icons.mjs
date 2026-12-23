import { readFile } from 'node:fs/promises';
import path from 'node:path';

/*
 * Every icon in the app, drawn the app's own way.
 *
 * The app imports its icons from 'lucide-react' by name, in some 170 files.
 * This plugin answers that import with one module: Lucide's own drawings, each
 * handed to components/icons/createAppIcon.tsx, which fits the lines to whole
 * pixels and draws the soft inside. A new icon needs nothing more than the
 * usual import. TypeScript still reads Lucide's own types.
 */
const ID = '\0app-icons';
const MARK = 'const __iconData = ';

export const appIconsModule = async (root) => {
  const dist = path.join(root, 'node_modules/lucide-react/dist/esm');
  const names = new Map();
  const barrel = await readFile(path.join(dist, 'lucide-react.mjs'), 'utf8');
  // Lucide's licence line goes along with its drawings.
  const licence = barrel.match(/\/\*\*[\s\S]*?@license[\s\S]*?\*\//)?.[0] ?? '';
  for (const m of barrel.matchAll(/export \{([^}]*)\} from '\.\/icons\/([\w-]+)\.mjs'/g)) {
    const list = [...m[1].matchAll(/default as (\w+)/g)].map((n) => n[1]);
    if (list.length) names.set(m[2], [...(names.get(m[2]) ?? []), ...list]);
  }
  const files = await Promise.all([...names.keys()].map(async (file) => [file, await readFile(path.join(dist, 'icons', `${file}.mjs`), 'utf8')]));
  const lines = [licence, `import { createAppIcon } from ${JSON.stringify(path.join(root, 'components/icons/createAppIcon.tsx').replaceAll('\\', '/'))};`];
  files.forEach(([file, text], i) => {
    const from = text.indexOf(MARK);
    const to = text.indexOf('\n};', from);
    if (from < 0 || to < 0) throw new Error(`No drawing found in lucide-react's ${file}.mjs: did the package change how it is built?`);
    lines.push(`const i${i} = /*#__PURE__*/ createAppIcon(${text.slice(from + MARK.length, to + 2)});`);
    lines.push(`export { ${names.get(file).map((n) => `i${i} as ${n}`).join(', ')} };`);
  });
  if (files.length < 1000) throw new Error(`Only ${files.length} icons found in lucide-react.`);
  return lines.join('\n');
};

/** @returns {import('vite').Plugin} */
export const appIcons = ({ root }) => {
  let made;
  return {
    name: 'dhvani-app-icons',
    enforce: 'pre',
    resolveId: (id) => (id === 'lucide-react' ? ID : null),
    load: (id) => (id === ID ? (made ??= appIconsModule(root)) : null),
  };
};
