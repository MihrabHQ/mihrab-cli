import { AUTHORITIES } from 'mihrab-methods/core';
import { FALLBACK_METHODS } from '../config.js';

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
  'completions',
];

const FLAGS = [
  '--city',
  '--lat',
  '--lon',
  '--authority',
  '--method',
  '--asr',
  '--12h',
  '--24h',
  '--json',
  '--plain',
  '--csv',
  '--ics',
  '--alarm',
  '--duration',
  '--busy',
  '--before',
  '--prayers',
  '--night',
  '--extra',
  '--waybar',
  '--tmux',
  '--polybar',
  '--format',
  '--on-prayer',
  '--notify',
  '--host',
  '--port',
  '--title',
  '--base-url',
  '--cors',
  '--webhook',
  '--mqtt',
  '--mqtt-user',
  '--mqtt-pass',
  '--mqtt-prefix',
  '--talk-url',
  '--talk-secret',
  '--caldav-url',
  '--caldav-user',
  '--caldav-pass',
  '--days',
  '--subsonic',
  '--subsonic-user',
  '--subsonic-pass',
  '--quran-dir',
  '--surahs',
  '--auto-sync',
  '--all',
  '--no-color',
  '--config',
  '--help',
  '--version',
];

export function runCompletions(shell?: string): string {
  const s = (shell ?? '').toLowerCase();
  if (s === 'bash') {
    return `# bash completion for mihrab
_mihrab_completions() {
  local cur prev
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  case "$prev" in
    --authority)
      COMPREPLY=( $(compgen -W "${AUTHORITIES.join(' ')}" -- "$cur") )
      return 0
      ;;
    --method)
      COMPREPLY=( $(compgen -W "${FALLBACK_METHODS.join(' ')}" -- "$cur") )
      return 0
      ;;
    --asr)
      COMPREPLY=( $(compgen -W "printed shafii hanafi" -- "$cur") )
      return 0
      ;;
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
    return `#compdef mihrab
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
    '--city[City name]:city:' \\
    '--lat[Latitude]:lat:' \\
    '--lon[Longitude]:lon:' \\
    '--authority[Authority ID]:authority:(${AUTHORITIES.join(' ')})' \\
    '--method[Fallback method]:method:(${FALLBACK_METHODS.join(' ')})' \\
    '--asr[Asr choice]:asr:(printed shafii hanafi)' \\
    '--12h[Use 12-hour clock]' \\
    '--24h[Use 24-hour clock]' \\
    '--json[JSON output]' \\
    '--plain[Tab-separated plain output]' \\
    '--no-color[Disable ANSI colors]' \\
    '--help[Show help]' \\
    '--version[Show version]' \\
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
      `complete -c mihrab -l authority -xa "${AUTHORITIES.join(' ')}"`,
      `complete -c mihrab -l method -xa "${FALLBACK_METHODS.join(' ')}"`,
      'complete -c mihrab -l asr -xa "printed shafii hanafi"',
      'complete -c mihrab -n "__fish_seen_subcommand_from completions" -xa "bash zsh fish"',
      'complete -c mihrab -l json -d "JSON output"',
      'complete -c mihrab -l plain -d "Plain output"',
      'complete -c mihrab -l waybar -d "Waybar JSON output"',
      'complete -c mihrab -l ics -d "iCalendar output"',
      'complete -c mihrab -l csv -d "CSV output"',
      'complete -c mihrab -l no-color -d "Disable ANSI colors"',
    ];
    return lines.join('\n');
  }

  throw new Error('Specify a shell: mihrab completions bash | zsh | fish');
}
