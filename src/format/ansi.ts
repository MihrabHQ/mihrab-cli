export interface Style {
  enabled: boolean;
  bold: (s: string) => string;
  dim: (s: string) => string;
  green: (s: string) => string;
  cyan: (s: string) => string;
  yellow: (s: string) => string;
  red: (s: string) => string;
}

export function shouldUseColor(noColorFlag: boolean, env: NodeJS.ProcessEnv = process.env, isTTY = Boolean(process.stdout.isTTY)): boolean {
  if (noColorFlag) return false;
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return false;
  if (env.TERM === 'dumb') return false;
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '0') return true;
  return isTTY;
}

export function createStyle(enabled: boolean): Style {
  if (!enabled) {
    const id = (s: string) => s;
    return { enabled: false, bold: id, dim: id, green: id, cyan: id, yellow: id, red: id };
  }
  const wrap = (open: string, close = '\x1b[0m') => (s: string) => `${open}${s}${close}`;
  return {
    enabled: true,
    bold: wrap('\x1b[1m'),
    dim: wrap('\x1b[2m'),
    green: wrap('\x1b[32m'),
    cyan: wrap('\x1b[36m'),
    yellow: wrap('\x1b[33m'),
    red: wrap('\x1b[31m'),
  };
}
