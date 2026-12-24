import { AUTHORITIES } from 'mihrab-methods/core';
import { FALLBACK_METHODS } from '../config.js';
import { OPTIONS } from '../options.js';
import { WEBHOOK_FORMATS } from './webhook.js';

const COMMANDS = [
  'today',
  'tomorrow',
  'next',
  'week',
  'month',
  'ramadan',
  'qibla',
  'init',
  'config',
  'places',
  'authorities',
  'watch',
  'serve',
  'caldav-sync',
  'quran',
  'sync',
  'update',
  'completions',
];

/** What an option's value can be, where that is a list. */
const VALUES: Partial<Record<keyof typeof OPTIONS, readonly string[]>> = {
  authority: AUTHORITIES,
  method: FALLBACK_METHODS,
  asr: ['printed', 'shafii', 'hanafi'],
  'webhook-format': WEBHOOK_FORMATS,
};
const OPTION_LIST = (Object.keys(OPTIONS) as (keyof typeof OPTIONS)[]).map(name => ({
  name,
  takesValue: OPTIONS[name].type === 'string',
  values: VALUES[name],
}));

const FLAGS = Object.keys(OPTIONS).map(name => `--${name}`);

export function runCompletions(shell?: string): string {
  const s = (shell ?? '').toLowerCase();
  if (s === 'bash') {
    const bashCases = OPTION_LIST.filter(o => o.values)
      .map(o => `    --${o.name})\n      COMPREPLY=( $(compgen -W "${o.values!.join(' ')}" -- "$cur") )\n      return 0\n      ;;`)
      .join('\n');
    return `# bash completion for mihrab
_mihrab_completions() {
  local cur prev
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  case "$prev" in
${bashCases}
    completions)
      COMPREPLY=( $(compgen -W "bash zsh fish" -- "$cur") )
      return 0
      ;;
  esac

  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "${FLAGS.join(' ')}" -- "$cur") )
  elif [[ "$COMP_CWORD" -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "${COMMANDS.join(' ')}" -- "$cur") )
  fi
}
complete -F _mihrab_completions mihrab`;
  }

  if (s === 'zsh') {
    const zshOptions = OPTION_LIST.map(
      o => `    '--${o.name}[${o.name}]${o.takesValue ? `:${o.name}:${o.values ? `(${o.values.join(' ')})` : ''}` : ''}' \\`,
    ).join('\n');
    return `#compdef mihrab
(( $+functions[compdef] )) || { autoload -Uz compinit && compinit }
_mihrab() {
  local -a commands
  commands=(
    'today:Show prayer times for today'
    'tomorrow:Show prayer times for tomorrow'
    'next:Show next prayer and countdown (status-bar friendly)'
    'week:Show 7-day prayer timetable'
    'month:Show monthly prayer timetable'
    'ramadan:Show full Ramadan Suhoor and Iftar timetable'
    'qibla:Show Qibla direction and distance'
    'init:Configure default location'
    'config:Show active config paths and effective settings'
    'places:Search bundled places'
    'authorities:List all certified authorities'
    'watch:Live countdown with optional prayer hooks'
    'serve:Run personal homelab HTTP server (HTML, JSON API, RSS, ICS, Prometheus)'
    'caldav-sync:Push prayer times directly to a Nextcloud/CalDAV calendar'
    'quran:Manage local Quran audio cache (reciters, status, download, remove)'
    'sync:Fetch newer correction lists from mihrab-methods'
    'completions:Print shell completion script'
  )
  _arguments -C \\
${zshOptions}
    '1:command:->cmd'

  case "$state" in
    cmd) _describe 'command' commands ;;
  esac
}
compdef _mihrab mihrab`;
  }

  if (s === 'fish') {
    const lines = [
      '# fish completion for mihrab',
      ...COMMANDS.map(c => `complete -c mihrab -n "__fish_use_subcommand" -a "${c}"`),
      'complete -c mihrab -n "__fish_seen_subcommand_from completions" -xa "bash zsh fish"',
      ...OPTION_LIST.map(
        o => `complete -c mihrab -l ${o.name}${o.values ? ` -xa "${o.values.join(' ')}"` : o.takesValue ? ' -x' : ''}`,
      ),
    ];
    return lines.join('\n');
  }

  throw new Error('Specify a shell: mihrab completions bash | zsh | fish');
}
