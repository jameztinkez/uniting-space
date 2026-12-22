import { type Repo, chooseRepos, chosenRepos, fetchRepo, repoName } from '../data/repos';
import { SystemFileError } from '../sim/system';
import { h } from './dom';

/** The panel on the title page for choosing whose systems to add to the game. */
export const setUpRepos = (repos: Repo[], added: string[], problems: string[]): void => {
  const open = document.getElementById('others') as HTMLButtonElement;
  const box = document.getElementById('repos') as HTMLDialogElement;
  const list = h('ul', {});
  const field = h('input', { type: 'text', id: 'repo', placeholder: 'owner/name', autocapitalize: 'off', spellcheck: false });
  const says = h('p', { className: 'says', role: 'status' });
  /** What is known about each, by name. */
  const about = new Map<string, string[]>(repos.map(({ name, copy, problem }) => {
    const names = (copy?.systems ?? []).flatMap(({ file }) => {
      const { id, name: title } = (file ?? {}) as { id?: unknown; name?: unknown };
      return added.includes(String(id)) ? [String(title)] : [];
    });
    return [name, [names.length > 0 ? names.join(', ') : 'None of its systems are in the game.',
      ...(problem ? [copy ? `${problem} This is the copy from last time.` : problem] : []),
      ...problems.filter((p) => p.startsWith(`${name}, `) || p.startsWith(`${name}: `)).map((p) => p.slice(name.length + 2))]];
  }));
  let changed = false;

  const draw = (): void => {
    list.replaceChildren(...chosenRepos().map((name) => h('li', {},
      h('div', {}, h('strong', { textContent: name }), ...(about.get(name) ?? []).map((textContent) => h('span', { textContent }))),
      h('button', { type: 'button', textContent: 'Remove', ariaLabel: `Remove ${name}`, onclick: () => {
        chooseRepos(chosenRepos().filter((x) => x !== name));
        changed = true;
        draw();
      } }))));
  };

  const add = async (): Promise<void> => {
    const name = repoName(field.value);
    if (!name) says.textContent = 'Type it as owner/name, or paste its address on GitHub.';
    else if (chosenRepos().some((x) => x.toLowerCase() === name.toLowerCase())) says.textContent = 'You have that one already.';
    else {
      says.textContent = 'Looking for it on GitHub';
      try {
        const { systems } = await fetchRepo(name);
        chooseRepos([...chosenRepos(), name]);
        about.set(name, [`${systems.length} ${systems.length === 1 ? 'system' : 'systems'}, ready to join when you close this.`]);
        changed = true;
        field.value = '';
        says.textContent = chosenRepos().includes(name) ? '' : 'This browser would not keep it.';
        draw();
      } catch (e) {
        says.textContent = e instanceof SystemFileError ? e.problems.slice(0, 3).join('; ') : e instanceof TypeError ? 'GitHub could not be reached.' : (e as Error).message;
      }
    }
  };

  const form = h('form', {}, h('label', { htmlFor: 'repo', textContent: 'GitHub repository' }), h('div', { className: 'row' }, field, h('button', { type: 'submit', textContent: 'Add' })));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void add();
  });
  box.replaceChildren(
    h('h2', { textContent: 'Systems from other players' }),
    h('p', { textContent: 'Players can keep solar systems of their own on GitHub. Add one and its systems appear on your galaxy map. Nobody has checked them but the people who made them.' }),
    form, says, list, h('button', { type: 'button', className: 'done', textContent: 'Done', onclick: () => box.close() }));
  // The keys that fly the ship are for typing here.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('close', () => {
    if (changed) location.reload();
  });
  open.hidden = false;
  open.addEventListener('click', () => {
    draw();
    box.showModal();
  });
};
