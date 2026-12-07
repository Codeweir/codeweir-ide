import * as fs from 'fs';
import * as path from 'path';

/**
 * Whether a command is on PATH. The same rule as the IntelliJ plugin's
 * ExecutableLookup.kt: every directory on PATH in order, and on Windows a bare
 * name is also tried with each PATHEXT extension (`claude.cmd` from npm,
 * `claude.exe` from the installer). Returns the file found, or undefined.
 */
export function findExecutable(
  name: string,
  pathVar: string | undefined,
  windows: boolean,
  pathExt?: string,
  isExecutable: (file: string) => boolean = runnable,
): string | undefined {
  if (name.trim() === '' || pathVar === undefined || pathVar.trim() === '') return undefined;
  const separator = windows ? ';' : ':';
  const join = windows ? path.win32.join : path.posix.join;
  const extensions = windows
    ? [''].concat(
        (pathExt ?? '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .filter((e) => e.trim() !== '')
          .map((e) => e.toLowerCase()),
      )
    : [''];
  for (const dir of pathVar.split(separator)) {
    if (dir.trim() === '') continue;
    const clean = dir.trim().replace(/^"+|"+$/g, '');
    for (const ext of extensions) {
      const candidate = join(clean, name + ext);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return undefined;
}

function runnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
