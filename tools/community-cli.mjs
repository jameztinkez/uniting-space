// Looks after the community folder:
//   npm run community                                                   check everything in it
//   npm run community -- approve systems/my-system --owner their-name --link my-system/way-in=first-light/spare-door
//   npm run community -- take-down systems/my-system
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

const FOLDER = 'community';
const { values, positionals: [command = 'check', path = ''] } = parseArgs({ allowPositionals: true, options: { owner: { type: 'string' }, by: { type: 'string' }, before: { type: 'string' }, link: { type: 'string', multiple: true, default: [] } } });
const load = async (file) => (await runnerImport(file)).module;

const readAll = async (kind) => {
  const names = (await readdir(`${FOLDER}/${kind}`)).filter((name) => !name.startsWith('.') && name !== 'README.md');
  const odd = names.find((name) => !/^[a-z0-9-]+\.json$/.test(name));
  if (odd) throw new Error(`${kind}/${odd}: names of files are lowercase letters, digits and hyphens, and end in .json`);
  return Object.fromEntries(await Promise.all(names.map(async (name) => {
    try {
      return [name.slice(0, -5), JSON.parse(await readFile(`${FOLDER}/${kind}/${name}`, 'utf8'))];
    } catch (e) {
      throw new Error(`${kind}/${name}: ${e.message}`);
    }
  })));
};
const save = (approved) => writeFile(`${FOLDER}/approved.json`, `${JSON.stringify(approved, null, 2)}\n`);

try {
  const [{ loadSystems }, { approve, checkFolder, takeDown, wrongChanges }] = await Promise.all([load('/src/data/systems.ts'), load('/tools/community.ts')]);
  const folder = { systems: await readAll('systems'), planets: await readAll('planets'), approved: JSON.parse(await readFile(`${FOLDER}/approved.json`, 'utf8')) };
  if (command === 'check') {
    const { problems, waiting } = await checkFolder(folder, loadSystems());
    // For changes sent in by somebody else: who they are, and the approvals as they were.
    if (values.by && values.before) problems.push(...wrongChanges(JSON.parse(await readFile(values.before, 'utf8')), folder.approved, values.by));
    if (waiting.length > 0) console.log(`Waiting for approval:\n- ${waiting.join('\n- ')}`);
    if (problems.length > 0) throw new Error(`Problems:\n- ${problems.join('\n- ')}`);
    console.log('Everything in the community folder is in order.');
  } else if (command === 'approve') {
    if (!values.owner) throw new Error('Say who sent it in, with --owner their-github-name');
    const today = new Date().toISOString().slice(0, 10);
    await save(await approve(folder, loadSystems(), path, values.owner, today, values.link.map((l) => l.split('='))));
    console.log(`Approved ${path}. From now on it cannot be changed, only taken down.`);
  } else if (command === 'take-down') {
    const { approved, file } = takeDown(folder, path);
    await save(approved);
    await rm(`${FOLDER}/${file}`);
    console.log(`Took down ${file}. It can be sent in again.`);
  } else throw new Error(`There is no command called ${command}. Use check, approve or take-down.`);
} catch (error) {
  console.error(error?.message ?? error);
  process.exit(1);
}
